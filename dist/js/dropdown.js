/** Branded dropdown (select-only combobox). The native <select> stays in the DOM as the source of truth and fallback.
 *  - Call TrotcsDropdown.enhanceAll(container) after rendering dynamic forms (no MutationObserver is used).
 *  - Call TrotcsDropdown.refresh(select) after changing options or .value from code.
 *  - Lists render in the browser top layer (Popover API) so they are never clipped by dialogs and always sit above them. */
(() => {
  'use strict';
  const MAX_H = 288;
  let uid = 0, openDd = null, lastEscape = 0;
  const hasPopover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
  const registry = new WeakMap();

  const labelText = select => {
    const label = select.labels && select.labels[0];
    if (!label) return select.getAttribute('aria-label') || '';
    const clone = label.cloneNode(true);
    clone.querySelectorAll('select, .dd, input, textarea, button').forEach(n => n.remove());
    return clone.textContent.replace(/\s+/g, ' ').trim();
  };

  class Dropdown {
    constructor(select) {
      this.select = select; this.id = ++uid; this.active = -1; this.typed = ''; this.typedAt = 0;
      this.root = document.createElement('div'); this.root.className = 'dd';
      this.button = document.createElement('button');
      this.button.type = 'button'; this.button.className = 'dd-btn'; this.button.id = `dd-btn-${this.id}`;
      this.button.setAttribute('role', 'combobox'); this.button.setAttribute('aria-haspopup', 'listbox');
      this.button.setAttribute('aria-expanded', 'false'); this.button.setAttribute('aria-controls', `dd-list-${this.id}`);
      this.value = document.createElement('span'); this.value.className = 'dd-value';
      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 12 8'); chevron.setAttribute('width', '12'); chevron.setAttribute('height', '8'); chevron.setAttribute('aria-hidden', 'true'); chevron.classList.add('dd-chevron');
      chevron.innerHTML = '<path d="M1 1.5 6 6.5l5-5" fill="none" stroke="currentColor" stroke-width="1.8"/>';
      this.button.append(this.value, chevron);
      this.list = document.createElement('ul'); this.list.className = 'dd-list'; this.list.id = `dd-list-${this.id}`;
      this.list.setAttribute('role', 'listbox'); this.list.tabIndex = -1;
      if (hasPopover) this.list.setAttribute('popover', 'manual'); else this.list.hidden = true;
      this.root.append(this.button, this.list);
      select.classList.add('dd-native'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
      select.after(this.root);
      this.bind(); this.refresh();
    }
    get options() { return [...this.select.options]; }
    bind() {
      const { button, list, select } = this;
      button.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
      button.addEventListener('keydown', e => this.onKey(e));
      button.addEventListener('blur', () => { if (this.isOpen && !list.matches(':hover')) this.close(false); });
      list.addEventListener('pointerdown', e => e.preventDefault()); // keep focus on the button
      list.addEventListener('click', e => {
        const li = e.target.closest('[role=option]'); if (!li || li.getAttribute('aria-disabled') === 'true') return;
        this.choose(Number(li.dataset.index)); this.close(); button.focus({ preventScroll: true });
      });
      list.addEventListener('pointermove', e => { const li = e.target.closest('[role=option]'); if (li && li.getAttribute('aria-disabled') !== 'true') this.setActive(Number(li.dataset.index), false); });
      select.addEventListener('change', () => this.sync());
      select.addEventListener('focus', () => button.focus());
      select.form?.addEventListener('reset', () => setTimeout(() => this.refresh(), 0));
    }
    refresh() {
      const { select, list, button } = this;
      const label = labelText(select); if (label) button.setAttribute('aria-label', label);
      list.replaceChildren(...this.options.map((o, i) => {
        const li = document.createElement('li'); li.setAttribute('role', 'option'); li.id = `dd-opt-${this.id}-${i}`; li.dataset.index = String(i);
        li.textContent = o.textContent; li.setAttribute('aria-selected', String(o.selected));
        if (o.disabled) li.setAttribute('aria-disabled', 'true'); return li;
      }));
      button.disabled = select.disabled; this.sync();
    }
    sync() {
      const o = this.select.selectedOptions[0];
      this.value.textContent = o ? o.textContent : '';
      this.value.classList.toggle('dd-placeholder', !o || o.value === '');
      [...this.list.children].forEach((li, i) => li.setAttribute('aria-selected', String(this.options[i]?.selected)));
      this.button.disabled = this.select.disabled;
    }
    get isOpen() { return this.button.getAttribute('aria-expanded') === 'true'; }
    open() {
      if (this.select.disabled || this.isOpen) return;
      if (openDd && openDd !== this) openDd.close(false);
      openDd = this; this.button.setAttribute('aria-expanded', 'true');
      if (hasPopover) this.list.showPopover(); else this.list.hidden = false;
      this.position();
      const sel = this.select.selectedIndex;
      this.setActive(sel >= 0 && !this.options[sel].disabled ? sel : this.next(-1, 1), true);
      this.root.classList.add('dd-open');
    }
    close() {
      if (!this.isOpen) return;
      this.button.setAttribute('aria-expanded', 'false'); this.button.removeAttribute('aria-activedescendant');
      if (hasPopover) { try { this.list.hidePopover(); } catch { /* already hidden */ } } else this.list.hidden = true;
      this.root.classList.remove('dd-open'); if (openDd === this) openDd = null;
    }
    position() {
      const r = this.button.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth;
      const room = { below: vh - r.bottom - 8, above: r.top - 8 };
      const up = room.below < Math.min(MAX_H, this.list.scrollHeight || MAX_H) && room.above > room.below;
      const maxH = Math.max(120, Math.min(MAX_H, up ? room.above : room.below));
      const width = Math.min(Math.max(r.width, 160), vw - 16), left = Math.max(8, Math.min(r.left, vw - width - 8));
      Object.assign(this.list.style, { position: 'fixed', left: `${left}px`, width: `${width}px`, maxHeight: `${maxH}px`, margin: '0', inset: 'auto auto auto auto' });
      if (up) { this.list.style.top = 'auto'; this.list.style.bottom = `${vh - r.top + 4}px`; } else { this.list.style.bottom = 'auto'; this.list.style.top = `${r.bottom + 4}px`; }
      this.list.style.left = `${left}px`; this.list.classList.toggle('dd-up', up);
    }
    next(from, dir) {
      const n = this.options.length;
      for (let i = from + dir; i >= 0 && i < n; i += dir) if (!this.options[i].disabled) return i;
      return from;
    }
    setActive(index, scroll = true) {
      this.active = index;
      [...this.list.children].forEach((li, i) => li.classList.toggle('dd-active', i === index));
      const li = this.list.children[index];
      if (li) { this.button.setAttribute('aria-activedescendant', li.id); if (scroll) li.scrollIntoView({ block: 'nearest' }); }
    }
    choose(index) {
      const o = this.options[index]; if (!o || o.disabled) return;
      const changed = this.select.selectedIndex !== index; this.select.selectedIndex = index; this.sync();
      if (changed) ['input', 'change'].forEach(t => this.select.dispatchEvent(new Event(t, { bubbles: true })));
    }
    onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key, open = this.isOpen, last = this.options.length - 1;
      const go = i => { e.preventDefault(); if (!open) this.open(); this.setActive(i, true); };
      if (k === 'ArrowDown') { if (!open) { e.preventDefault(); this.open(); } else go(this.next(this.active, 1)); }
      else if (k === 'ArrowUp') { if (!open) { e.preventDefault(); this.open(); } else go(this.next(this.active, -1)); }
      else if (k === 'Home') go(this.next(-1, 1));
      else if (k === 'End') go(this.next(last + 1, -1));
      else if (k === 'Enter' || k === ' ') {
        e.preventDefault();
        if (!open) this.open(); else { this.choose(this.active); this.close(); }
      } else if (k === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); lastEscape = performance.now(); this.close(); } }
      else if (k === 'Tab') { if (open) { this.choose(this.active); this.close(); } }
      else if (k.length === 1 && /\S/.test(k)) {
        const now = performance.now(); this.typed = (now - this.typedAt > 700 ? '' : this.typed) + k.toLocaleLowerCase(); this.typedAt = now;
        const start = this.typed.length > 1 ? Math.max(this.active, 0) : this.active + 1, n = this.options.length;
        for (let j = 0; j < n; j++) {
          const i = (start + j) % n, o = this.options[i];
          if (!o.disabled && o.textContent.trim().toLocaleLowerCase().startsWith(this.typed)) { e.preventDefault(); if (!open) this.open(); this.setActive(i, true); break; }
        }
      }
    }
  }

  function enhance(select) {
    if (!(select instanceof HTMLSelectElement) || select.multiple || select.size > 1) return null;
    if (registry.has(select)) return registry.get(select);
    const dd = new Dropdown(select); registry.set(select, dd); return dd;
  }
  const enhanceAll = (root = document) => root.querySelectorAll('select[data-dropdown]').forEach(enhance);
  const refresh = select => registry.get(select)?.refresh();

  document.addEventListener('pointerdown', e => {
    if (!openDd) return;
    if (openDd.root.contains(e.target) || openDd.list.contains(e.target)) return;
    openDd.close();
  }, true);
  // Escape closes only the open list, never the dialog behind it.
  document.addEventListener('cancel', e => { if (performance.now() - lastEscape < 150) { e.preventDefault(); e.stopPropagation(); } }, true);
  const reposition = () => { if (openDd) openDd.position(); };
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);

  window.TrotcsDropdown = { enhance, enhanceAll, refresh, get openCount() { return openDd ? 1 : 0; } };
  const start = () => enhanceAll(document);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
