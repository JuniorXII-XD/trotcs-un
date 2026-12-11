/* TROTCS UN — "cool" layer. Progressive enhancement; no data, no storage. */
(() => {
  'use strict';
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const off = () => motion.matches || root.classList.contains('reduce-motion');

  // Ticker: duplicate the line once so translateX(-50%) loops seamlessly.
  const tick = document.querySelector('.ticker > div');
  if (tick && !tick.dataset.cloned) {
    tick.dataset.cloned = '1';
    tick.innerHTML = tick.innerHTML + tick.innerHTML;
    tick.setAttribute('aria-hidden', 'true');
  }

  // Scroll progress line.
  const line = document.createElement('div');
  line.className = 'scroll-line';
  line.setAttribute('aria-hidden', 'true');
  document.body.prepend(line);

  const film = document.querySelector('.memory-film');
  const mark = document.querySelector('.manifesto');
  const progress = el => {
    if (!el) return 0;
    const r = el.getBoundingClientRect(), vh = window.innerHeight;
    return Math.max(-1, Math.min(1, ((r.top + r.height / 2) - vh / 2) / vh)); // -1 above … 1 below
  };
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      line.style.setProperty('--scroll', max > 0 ? String(Math.min(1, window.scrollY / max)) : '0');
      if (!off()) {
        if (film) film.style.setProperty('--film', progress(film).toFixed(3));
        if (mark) mark.style.setProperty('--mark', Math.max(0, 1 - Math.abs(progress(mark))).toFixed(3));
      }
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  // Hero flashlight: eases toward the pointer, glides back to the face when it leaves.
  const hero = document.querySelector('.hero');
  const spot = document.querySelector('.hero-spot');
  const ring = document.querySelector('.hero-ring');
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (hero && spot && ring) {
    const rest = { x: 0.58, y: 0.5 };
    let tx = rest.x, ty = rest.y, cx = rest.x, cy = rest.y;
    let raf = 0, visible = false, suspended = false, elapsed = 0, previous = 0;
    const active = () => visible && !suspended && !document.hidden && !off();
    const paint = () => {
      spot.style.setProperty('--mx', (cx * 100).toFixed(2) + '%');
      spot.style.setProperty('--my', (cy * 100).toFixed(2) + '%');
      ring.style.setProperty('--rx', (cx * 100).toFixed(2) + '%');
      ring.style.setProperty('--ry', (cy * 100).toFixed(2) + '%');
    };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; previous = 0; };
    const draw = time => {
      raf = 0;
      if (!active()) { previous = 0; return; }
      if (!fine.matches) {
        if (previous) elapsed += Math.min(time - previous, 64);
        previous = time;
        const seconds = elapsed / 1000;
        cx = 0.62 + Math.sin(seconds * 0.5) * 0.22;
        cy = 0.46 + Math.sin(seconds * 0.37 + 1) * 0.12;
      } else {
        cx += (tx - cx) * 0.14;
        cy += (ty - cy) * 0.14;
      }
      paint();
      if (!fine.matches || Math.abs(tx - cx) + Math.abs(ty - cy) > 0.0008) raf = requestAnimationFrame(draw);
    };
    const sync = () => {
      if (!active()) { stop(); return; }
      if (!raf && (!fine.matches || Math.abs(tx - cx) + Math.abs(ty - cy) > 0.0008)) raf = requestAnimationFrame(draw);
    };
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !fine.matches || !active()) return;
      const b = hero.getBoundingClientRect();
      tx = (e.clientX - b.left) / b.width;
      ty = (e.clientY - b.top) / b.height;
      sync();
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { tx = rest.x; ty = rest.y; sync(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => { visible = entries[0].isIntersecting; sync(); }).observe(hero);
    } else {
      const check = () => { const b = hero.getBoundingClientRect(); visible = b.bottom > 0 && b.top < innerHeight; sync(); };
      window.addEventListener('scroll', check, { passive: true });
      window.addEventListener('resize', check);
      check();
    }
    motion.addEventListener('change', sync);
    fine.addEventListener('change', () => { stop(); tx = cx = rest.x; ty = cy = rest.y; paint(); sync(); });
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', () => { suspended = true; stop(); });
    window.addEventListener('pageshow', () => { suspended = false; sync(); });
    paint();
  }
})();
