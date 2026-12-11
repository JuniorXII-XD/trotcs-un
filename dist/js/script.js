/** TROTCS UN Phase 1. Progressive enhancement; no accounts or server-side writes. */
(() => {
  'use strict';
  document.documentElement.classList.add('js');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let manualReduction = false;
  const reduceMotion = () => motion.matches || manualReduction;
  let closeLogin = null;
  const menuButton = document.getElementById('menuToggle');
  const nav = document.getElementById('mainNav');
  function setMenu(open, restoreFocus = false) {
    if (!nav || !menuButton) return;
    nav.classList.toggle('open', open);
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'ปิดเมนู' : 'เปิดเมนู');
    if (restoreFocus) menuButton.focus();
  }
  menuButton?.addEventListener('click', () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true'));
  nav?.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('click', event => { if (!event.target.closest('.site-header')) setMenu(false); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav?.classList.contains('open')) setMenu(false, true);
  });
  document.addEventListener('focusin', event => { if (!event.target.closest('.site-header')) setMenu(false); });
  window.matchMedia('(max-width: 1040px)').addEventListener('change', () => setMenu(false));
  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = String(new Date().getFullYear()); });
  // Native dialogs handle focus containment, Escape and focus restoration.
  document.querySelectorAll('dialog:not([data-loading-screen]):not([data-content-dialog])').forEach(dialog => {
    const dismiss = () => dialog.id === 'loginDialog' && closeLogin ? closeLogin() : dialog.close();
    dialog.querySelector('[data-close-dialog]')?.addEventListener('click', dismiss);
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const b = dialog.getBoundingClientRect();
      if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) dismiss();
    });
  });
  const search = document.getElementById('searchDialog');
  // Keep the visitor on the current page; the link remains a no-JS fallback.
  const loginDialog = document.getElementById('loginDialog');
  const loginTrigger = document.querySelector('[data-open-login]');
  let loginAnimation = null;
  if (loginDialog && loginTrigger && typeof loginDialog.showModal === 'function') {
    closeLogin = (immediate = false) => {
      if (!loginDialog.open) return;
      if (immediate || reduceMotion() || !loginDialog.animate) { loginDialog.close(); return; }
      if (loginDialog.classList.contains('is-closing')) return;
      const current = getComputedStyle(loginDialog);
      const from = { transform: current.transform, opacity: current.opacity };
      loginAnimation?.cancel();
      loginDialog.classList.add('is-closing');
      const animation = loginDialog.animate([from, { transform: 'translateY(10px) scale(.975)', opacity: 0 }],
        { duration: 180, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
      loginAnimation = animation;
      animation.finished.then(() => { if (loginAnimation === animation) loginDialog.close(); }).catch(() => {});
    };
    loginDialog.addEventListener('cancel', event => { event.preventDefault(); closeLogin(); });
    loginTrigger.setAttribute('aria-haspopup', 'dialog');
    loginTrigger.setAttribute('aria-controls', 'loginDialog');
    loginTrigger.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setMenu(false);
      loginDialog.showModal();
      document.documentElement.classList.add('login-popup-open');
      if (!reduceMotion() && loginDialog.animate) {
        loginAnimation = loginDialog.animate([
          { transform: 'translateY(16px) scale(.97)', opacity: 0 },
          { transform: 'none', opacity: 1 }
        ], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
    });
    loginDialog.addEventListener('close', () => {
      loginAnimation?.cancel();
      loginAnimation = null;
      loginDialog.classList.remove('is-closing');
      document.documentElement.classList.remove('login-popup-open');
      loginTrigger.focus({ preventScroll: true });
    });
    loginDialog.querySelector('form').addEventListener('submit', event => event.preventDefault());
  }
  const input = document.getElementById('searchInput');
  const searchButton = document.querySelector('[data-open-search]');
  const results = [...document.querySelectorAll('[data-search]')];
  function filterPages() {
    const query = input.value.trim().toLocaleLowerCase('th');
    results.forEach(item => { item.hidden = !item.dataset.search.toLocaleLowerCase('th').includes(query); });
    const count = results.filter(item => !item.hidden).length;
    search.querySelector('[role="status"]').textContent = count ? `พบ ${count} หน้า` : 'ไม่พบหน้าที่ตรงกับคำค้นหา ลองใช้คำอื่น';
  }
  function openSearch() {
    setMenu(false);
    input.value = '';
    filterPages();
    search.showModal();
    input.focus();
  }
  if (search && input && searchButton && typeof search.showModal === 'function') {
    searchButton.hidden = false;
    searchButton.addEventListener('click', openSearch);
    input.addEventListener('input', filterPages);
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!document.querySelector('dialog[open]')) openSearch();
      }
    });
  }
  const lightbox = document.getElementById('lightbox');
  const galleryItems = () => [...document.querySelectorAll('.gallery-item')];
  let activePhoto = 0;
  function showPhoto(index) {
    const items = galleryItems();
    if (!lightbox || !items.length) return;
    activePhoto = (index + items.length) % items.length;
    const item = items[activePhoto];
    const image = document.getElementById('lightboxImage');
    image.src = item.href;
    image.alt = item.querySelector('img').alt;
    document.getElementById('lightboxCaption').textContent = image.alt;
    document.getElementById('galleryPosition').textContent = `${activePhoto + 1} / ${items.length}`;
  }
  document.addEventListener('click', event => {
    const item = event.target.closest('.gallery-item');
    if (!item || !lightbox || typeof lightbox.showModal !== 'function') return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showPhoto(galleryItems().indexOf(item));
    lightbox.showModal();
  });
  lightbox?.querySelector('[data-gallery-prev]')?.addEventListener('click', () => showPhoto(activePhoto - 1));
  lightbox?.querySelector('[data-gallery-next]')?.addEventListener('click', () => showPhoto(activePhoto + 1));
  lightbox?.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showPhoto(activePhoto + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  // Content remains visible when JS, IntersectionObserver or motion is unavailable.
  const reveals = [...document.querySelectorAll('[data-animate]')];
  let observer;
  if (!motion.matches && 'IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.remove('reveal-pending');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    reveals.forEach(el => {
      const delay = Math.min(240, Math.max(0, Number(el.dataset.delay) || 0));
      el.style.setProperty('--reveal-delay', `${delay}ms`);
      if (el.getBoundingClientRect().top > window.innerHeight) el.classList.add('reveal-pending');
      observer.observe(el);
      // Keyboard navigation must never land on an invisible link.
      el.addEventListener('focusin', () => { el.classList.remove('reveal-pending'); observer?.unobserve(el); });
    });
  }
  // Subtle tilt only on image covers with a mouse. No touch tracking or idle loop.
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const cardResets = [];
  document.querySelectorAll('.feature-card').forEach(card => {
    const cover = card.querySelector('.feature-image');
    if (!cover) return;
    let frame = 0, point = null;
    const reset = () => {
      cancelAnimationFrame(frame); frame = 0; point = null;
      card.classList.remove('card-tracking');
      ['--card-rx', '--card-ry', '--shine-x', '--shine-y'].forEach(key => cover.style.removeProperty(key));
    };
    cardResets.push(reset);
    card.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || !finePointer.matches || reduceMotion()) return;
      point = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = card.getBoundingClientRect();
        const x = Math.max(-1, Math.min(1, (point.x - rect.left) / rect.width * 2 - 1));
        const y = Math.max(-1, Math.min(1, (point.y - rect.top) / cover.offsetHeight * 2 - 1));
        card.classList.add('card-tracking');
        cover.style.setProperty('--card-rx', `${-y * 2.5}deg`);
        cover.style.setProperty('--card-ry', `${x * 3.5}deg`);
        cover.style.setProperty('--shine-x', `${50 + x * 45}%`);
        cover.style.setProperty('--shine-y', `${50 + y * 45}%`);
      });
    }, { passive: true });
    card.addEventListener('pointerleave', reset);
    card.addEventListener('pointercancel', reset);
    card.addEventListener('blur', reset);
  });
  const resetCards = () => cardResets.forEach(reset => reset());
  finePointer.addEventListener('change', resetCards);
  window.addEventListener('blur', resetCards);
  window.addEventListener('scroll', resetCards, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetCards(); });
  // Visitors may reduce motion in this page even if the device preference is off.
  const motionButton = document.querySelector('[data-motion-toggle]');
  function syncMotionPreference() {
    const reduce = motion.matches || manualReduction;
    document.documentElement.classList.toggle('reduce-motion', reduce);
    if (motionButton) {
      motionButton.hidden = false;
      motionButton.disabled = motion.matches;
      motionButton.setAttribute('aria-pressed', String(reduce));
      motionButton.textContent = motion.matches ? 'ลดการเคลื่อนไหวตามอุปกรณ์' : 'ลดการเคลื่อนไหว';
    }
    if (reduce) {
      resetCards();
      if (loginDialog?.classList.contains('is-closing')) closeLogin(true);
      else loginAnimation?.cancel();
      observer?.disconnect();
      reveals.forEach(el => el.classList.remove('reveal-pending'));
    }
  }
  motionButton?.addEventListener('click', () => {
    manualReduction = !manualReduction;
    syncMotionPreference();
  });
  syncMotionPreference();
  motion.addEventListener('change', () => syncMotionPreference());
})();
