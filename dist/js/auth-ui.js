/** Header account menu, login modal, and the standalone login / register / forgot / reset / callback pages.
 *  HTML ships with <fieldset disabled>; fields are enabled here only when Supabase is configured. */
(() => {
  'use strict';
  const B = window.TrotcsBackend; if (!B) return;
  const $ = (s, r = document) => r.querySelector(s);
  const ROLE_TH = { owner: 'เจ้าของระบบ', admin: 'ผู้ดูแล', moderator: 'ผู้ช่วยดูแล', member: 'สมาชิก' };
  const SETUP_MSG = 'ระบบสมาชิกยังไม่ได้ตั้งค่า ผู้ดูแลเว็บไซต์ต้องเชื่อมต่อ Supabase ก่อน จึงจะเข้าสู่ระบบหรือสมัครสมาชิกได้';
  const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else n.setAttribute(k, v); } n.append(...kids); return n; };
  const loginUrl = next => `login.html?next=${encodeURIComponent(B.safeNext(next, 'index.html'))}`;
  const currentPage = () => B.safeNext(location.pathname.split('/').pop() + location.search, 'index.html');

  /* ---------- header ---------- */
  function renderHeader() {
    const tools = $('.header-tools'), trigger = $('[data-open-login]'); if (!tools) return;
    $('[data-account-menu]')?.remove();
    const { session, member, memberError } = B.state;
    if (!session) { if (trigger) trigger.hidden = false; return; }
    if (trigger) trigger.hidden = true;
    const name = (member?.display_name || session.user.email || 'สมาชิก').trim();
    const suspended = member?.status === 'suspended';
    const menu = el('details', { class: 'account-menu', 'data-account-menu': '' });
    menu.append(el('summary', { class: 'account-trigger' }, el('span', { class: 'account-initial', 'aria-hidden': 'true' }, [...name][0]?.toUpperCase() || '?'), el('span', { class: 'account-name' }, name)));
    const panel = el('div', { class: 'account-panel', role: 'group', 'aria-label': 'บัญชีของฉัน' });
    panel.append(el('p', { class: 'account-id' }, el('b', {}, name), el('span', {}, suspended ? 'บัญชีถูกระงับ' : memberError ? 'โหลดข้อมูลบัญชีไม่สำเร็จ' : ROLE_TH[member?.role] || 'สมาชิก')));
    if (B.isStaff()) panel.append(el('a', { href: 'admin.html' }, 'จัดการเนื้อหา'), el('a', { href: 'members.html' }, 'จัดการสมาชิก'));
    const out = el('button', { type: 'button' }, 'ออกจากระบบ');
    out.addEventListener('click', async () => {
      out.disabled = true;
      try { await B.signOut(); location.href = 'index.html'; } catch (e) { out.disabled = false; out.textContent = 'ออกจากระบบไม่สำเร็จ ลองอีกครั้ง'; }
    });
    panel.append(out); menu.append(panel); tools.insertBefore(menu, $('.menu-toggle', tools));
    menu.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; $('summary', menu).focus(); } });
  }
  document.addEventListener('pointerdown', e => { const m = $('[data-account-menu][open]'); if (m && !m.contains(e.target)) m.open = false; });

  /* ---------- forms ---------- */
  const status = (form, text, kind = 'info') => { const n = $('[data-auth-status]', form.closest('[data-auth-scope]') || document); if (n) { n.textContent = text; n.dataset.kind = kind; n.hidden = !text; } };
  const fail = (form, text) => { const n = $('[data-auth-error]', form); if (n) { n.textContent = text; n.hidden = !text; } if (text) $('[aria-invalid=true]', form)?.focus(); };
  const mark = (input, bad) => { if (bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); };
  const busy = (form, on) => {
    form.dataset.busy = on ? '1' : ''; form.setAttribute('aria-busy', String(on));
    form.querySelectorAll('button, input').forEach(n => { if (on) { n.dataset.wasDisabled = n.disabled ? '1' : ''; n.disabled = true; } else { n.disabled = n.dataset.wasDisabled === '1'; } });
  };
  function wire(form, handler) {
    form.noValidate = true;
    form.addEventListener('submit', async e => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (form.dataset.busy) return; // duplicate-submit guard
      fail(form, ''); form.querySelectorAll('[aria-invalid]').forEach(i => mark(i, false));
      const data = new FormData(form); // read BEFORE disabling inputs (disabled fields are omitted from FormData)
      busy(form, true);
      try { await handler(data, form); }
      catch (err) { fail(form, err.userMessage || B.errorMessage(err)); }
      finally { if (form.isConnected) busy(form, false); }
    }, true);
    $('[data-auth-google]', form)?.addEventListener('click', async () => {
      if (form.dataset.busy) return; fail(form, ''); busy(form, true);
      try { B.rememberNext(new URLSearchParams(location.search).get('next') || currentPage()); await B.signInGoogle(); }
      catch (err) { busy(form, false); fail(form, B.errorMessage(err)); }
    });
  }
  const invalid = (form, name, msg) => { const i = form.elements[name]; if (i) mark(i, true); const e = new Error(msg); e.userMessage = msg; throw e; };
  const val = (f, k) => String(f.get(k) || '').trim();

  const handlers = {
    async login(f, form) {
      const email = val(f, 'email'), password = String(f.get('password') || '');
      if (!emailOk(email)) invalid(form, 'email', 'กรุณากรอกอีเมลให้ถูกต้อง');
      if (!password) invalid(form, 'password', 'กรุณากรอกรหัสผ่าน');
      await B.signIn(email, password);
      form.reset();
      const dialog = form.closest('dialog');
      if (dialog) { dialog.querySelector('[data-close-dialog]')?.click(); return; }
      location.href = B.safeNext(new URLSearchParams(location.search).get('next') || B.takeNext());
    },
    async register(f, form) {
      const first = val(f, 'firstName'), last = val(f, 'lastName'), email = val(f, 'email'), pw = String(f.get('password') || ''), pw2 = String(f.get('confirmPassword') || '');
      if (!first) invalid(form, 'firstName', 'กรุณากรอกชื่อ');
      if (!emailOk(email)) invalid(form, 'email', 'กรุณากรอกอีเมลให้ถูกต้อง');
      if (pw.length < 8) invalid(form, 'password', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      if (pw !== pw2) invalid(form, 'confirmPassword', 'รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      const { needsConfirmation } = await B.signUp(email, pw, `${first} ${last}`.trim().slice(0, 60));
      if (!needsConfirmation) { location.href = 'index.html'; return; }
      // Same message whether or not the address already existed (no account enumeration).
      form.hidden = true;
      status(form, 'ส่งอีเมลยืนยันแล้ว หากอีเมลนี้ยังไม่เคยสมัคร กรุณาเปิดลิงก์ในอีเมลเพื่อยืนยันบัญชี จากนั้นกลับมาเข้าสู่ระบบ (ตรวจกล่องจดหมายขยะด้วย)', 'ok');
    },
    async forgot(f, form) {
      const email = val(f, 'email'); if (!emailOk(email)) invalid(form, 'email', 'กรุณากรอกอีเมลให้ถูกต้อง');
      await B.requestReset(email); form.hidden = true;
      status(form, 'หากอีเมลนี้มีบัญชีอยู่ เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่ไปให้แล้ว ลิงก์ใช้ได้ครั้งเดียวและหมดอายุเร็ว', 'ok');
    },
    async reset(f, form) {
      const pw = String(f.get('password') || ''), pw2 = String(f.get('confirmPassword') || '');
      if (pw.length < 8) invalid(form, 'password', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      if (pw !== pw2) invalid(form, 'confirmPassword', 'รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      await B.updatePassword(pw); form.hidden = true;
      status(form, 'ตั้งรหัสผ่านใหม่แล้ว คุณเข้าสู่ระบบอยู่ และสามารถใช้รหัสผ่านใหม่ในครั้งต่อไป', 'ok');
      const back = $('[data-after-reset]'); if (back) back.hidden = false;
    },
  };

  function initForms() {
    document.querySelectorAll('form[data-auth-form]').forEach(form => {
      const fs = form.querySelector('fieldset'), scope = form.closest('[data-auth-scope]');
      if (!B.configured) { status(form, SETUP_MSG, 'warn'); return; }
      if (fs) fs.disabled = false;
      scope?.classList.add('auth-ready');
      if (form.dataset.authForm !== 'reset') status(form, '', 'info');
      wire(form, handlers[form.dataset.authForm]);
    });
  }

  /* ---------- special pages ---------- */
  async function callbackPage() {
    const box = $('[data-callback]'); if (!box) return;
    const out = $('[data-callback-status]'), links = $('[data-callback-links]');
    const params = new URLSearchParams(location.search.slice(1) + '&' + location.hash.slice(1));
    const showFail = msg => { out.textContent = msg; out.dataset.kind = 'warn'; if (links) links.hidden = false; $('[data-callback-spinner]')?.remove(); };
    if (!B.configured) return showFail(SETUP_MSG);
    const err = params.get('error_code') || params.get('error');
    if (err) {
      history.replaceState(null, '', location.pathname);
      return showFail(/expired|otp/i.test(err + (params.get('error_description') || '')) ? 'ลิงก์หมดอายุหรือถูกใช้ไปแล้ว กรุณาขอลิงก์ใหม่หรือเข้าสู่ระบบ' : 'ไม่สามารถยืนยันตัวตนได้ กรุณาลองเข้าสู่ระบบอีกครั้ง');
    }
    const state = await B.whenReady; history.replaceState(null, '', location.pathname);
    if (state.session) { out.textContent = 'ยืนยันตัวตนสำเร็จ กำลังพาคุณไปต่อ…'; out.dataset.kind = 'ok'; setTimeout(() => { location.replace(B.takeNext()); }, 400); }
    else showFail('ยืนยันไม่สำเร็จ ลิงก์อาจถูกเปิดคนละเบราว์เซอร์หรือหมดอายุแล้ว หากกดยืนยันอีเมลไปแล้ว ลองเข้าสู่ระบบได้เลย');
  }
  async function resetPage() {
    const form = $('form[data-auth-form=reset]'); if (!form || !B.configured) return;
    const fs = form.querySelector('fieldset'); if (fs) fs.disabled = true;
    const state = await B.whenReady;
    history.replaceState(null, '', location.pathname);
    if (state.session) { if (fs) fs.disabled = false; status(form, 'ตั้งรหัสผ่านใหม่ให้บัญชีของคุณ', 'info'); }
    else { form.hidden = true; status(form, 'ลิงก์ตั้งรหัสผ่านหมดอายุหรือไม่ถูกต้อง กรุณาขอลิงก์ใหม่', 'warn'); const a = $('[data-request-new]'); if (a) a.hidden = false; }
  }
  function loginPageRedirect() {
    if (!document.body.matches('[data-redirect-if-signed-in]')) return;
    B.whenReady.then(s => { if (s.session && s.member) location.replace(B.safeNext(new URLSearchParams(location.search).get('next') || B.takeNext())); });
  }
  function rememberQueryNext() {
    const n = new URLSearchParams(location.search).get('next'); if (n) B.rememberNext(n);
  }

  initForms(); rememberQueryNext(); callbackPage(); resetPage(); loginPageRedirect();
  B.onChange((state, reason) => {
    renderHeader();
    if (reason === 'expired') {
      const bar = $('#sessionNotice'); if (bar) { bar.hidden = false; bar.textContent = 'เซสชันหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบอีกครั้ง'; }
    }
  });
  B.whenReady.then(renderHeader);
  window.TrotcsAuthUI = { loginUrl, currentPage, ROLE_TH };
})();
