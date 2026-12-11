/** Homepage entrance only. Never blocks indefinitely; no simulated percentage. */
(() => {
  'use strict';
  const screen = document.getElementById('loadingScreen');
  if (!screen || typeof screen.showModal !== 'function') return;
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const status = document.getElementById('loadingStatus');
  const skip = screen.querySelector('[data-skip-loading]');
  const sessionKey = 'trotcs-intro-seen';
  let timer = 0, exitTimer = 0, generation = 0, active = false, returnFocus = null;
  const reduced = () => motion.matches || root.classList.contains('reduce-motion');
  const seen = () => { try { return sessionStorage.getItem(sessionKey) === '1'; } catch { return false; } };
  const remember = () => { try { sessionStorage.setItem(sessionKey, '1'); } catch { /* Storage is optional. */ } };
  function cleanup() {
    clearTimeout(timer); clearTimeout(exitTimer);
    active = false; generation++;
    root.classList.remove('loading-active');
    root.classList.remove('loading-revealing');
    screen.classList.remove('loading-leaving');
  }
  function closeNow() {
    const target = returnFocus;
    cleanup();
    if (screen.open) screen.close();
    returnFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }
  function finish(immediate = false) {
    if (!active) return;
    clearTimeout(timer);
    if (immediate || reduced()) { closeNow(); return; }
    if (screen.classList.contains('loading-leaving')) return;
    status.textContent = 'เข้าสู่ชุมชนของเรา';
    // Reveal the hero as the logo contracts, not after the overlay has gone.
    root.classList.add('loading-revealing');
    screen.classList.add('loading-leaving');
    exitTimer = setTimeout(closeNow, 900);
  }
  function start(replay = false) {
    if (active || reduced() || (!replay && (seen() || location.hash))) return;
    if (document.querySelector('dialog[open]')) return;
    returnFocus = replay ? document.querySelector('[data-replay-loading]') : null;
    status.textContent = 'กำลังเตรียมหน้าแรก';
    active = true;
    const run = ++generation;
    const started = performance.now();
    try { screen.showModal(); } catch { cleanup(); return; }
    remember();
    root.classList.add('loading-active');
    if (replay) scrollTo({ top: 0, behavior: 'instant' });
    // Hard cap includes slow/offline images, fonts and failed requests.
    timer = setTimeout(() => finish(), 3500);
    const hero = new Image();
    const picture = new Promise(resolve => { hero.onload = resolve; hero.onerror = resolve; });
    hero.src = matchMedia('(max-width: 768px)').matches ? 'assets/hero_artwork_opt-720.webp' : 'assets/hero_artwork_opt.webp';
    const dom = document.readyState === 'loading' ? new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true })) : Promise.resolve();
    const fonts = document.fonts?.ready || Promise.resolve();
    Promise.allSettled([picture, dom, fonts]).then(() => {
      if (!active || generation !== run || screen.classList.contains('loading-leaving')) return;
      status.textContent = 'พร้อมแล้ว — ยินดีต้อนรับ';
      const remaining = Math.max(0, 2000 - (performance.now() - started));
      clearTimeout(timer);
      timer = setTimeout(() => finish(), remaining);
    });
  }
  skip.addEventListener('click', () => { if (!returnFocus) returnFocus = document.getElementById('main'); finish(true); });
  screen.addEventListener('cancel', event => { event.preventDefault(); if (!returnFocus) returnFocus = document.getElementById('main'); finish(true); });
  screen.addEventListener('close', () => { if (!screen.open) cleanup(); });
  motion.addEventListener('change', () => { if (reduced()) finish(true); });
  addEventListener('pagehide', closeNow);
  addEventListener('pageshow', event => { if (event.persisted) closeNow(); });
  function setupReplay() {
    const replay = document.querySelector('[data-replay-loading]');
    if (!replay) return;
    replay.hidden = false;
    replay.addEventListener('click', () => {
      if (reduced()) {
        replay.textContent = 'ปิดโหมดลดการเคลื่อนไหวเพื่อดูฉากเปิด';
        return;
      }
      replay.textContent = 'ดูฉากเปิดอีกครั้ง';
      start(true);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupReplay, { once: true });
  else setupReplay();
  start();
})();
