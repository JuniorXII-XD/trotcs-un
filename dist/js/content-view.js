/** Public pages: activities, activity detail, gallery, news, about. Reads PUBLISHED rows only (RLS enforces this).
 *  Not configured → read-only sample content with a visible label. Request failed → an error with retry, never stale data. */
(() => {
  'use strict';
  const B = window.TrotcsBackend, C = window.TrotcsContent; if (!B || !C) return;
  const e = C.escape, $ = id => document.getElementById(id);
  const notice = $('contentPreviewNotice');
  const showNotice = (text, kind = 'info') => { if (!notice) return; notice.hidden = !text; notice.textContent = text || ''; notice.dataset.kind = kind; };
  const SAMPLE_NOTE = 'กำลังแสดงข้อมูลตัวอย่างแบบอ่านอย่างเดียว เพราะเว็บไซต์ยังไม่ได้เชื่อมต่อฐานข้อมูล ข้อมูลนี้ไม่ใช่ประกาศของชุมนุม';
  const stateBox = (title, text, retry) => `<div class="content-empty" role="status"><h2>${e(title)}</h2><p>${e(text)}</p>${retry ? '<button class="cms-btn" type="button" data-retry>ลองอีกครั้ง</button>' : ''}</div>`;
  const loading = target => { if (target) target.innerHTML = '<div class="content-empty" role="status" aria-busy="true"><p>กำลังโหลดเนื้อหา…</p></div>'; };

  /** → { sample, items: { activity, news, album, about } } */
  async function load(kinds) {
    if (!B.configured) {
      showNotice(SAMPLE_NOTE, 'sample');
      return { sample: true, items: { activity: C.sample.activities, news: [], album: C.sample.albums, about: [] } };
    }
    const items = { activity: [], news: [], album: [], about: [] };
    await Promise.all(kinds.map(async k => { items[k] = await C.listPublished(k); }));
    showNotice('');
    return { sample: false, items };
  }
  function run(target, kinds, render) {
    const go = async () => {
      loading(target);
      try { const data = await load(kinds); await render(data); }
      catch (err) { console.warn(err); if (target) { target.innerHTML = stateBox('โหลดเนื้อหาไม่สำเร็จ', B.errorMessage(err), true); target.querySelector('[data-retry]')?.addEventListener('click', go); } }
    };
    return go();
  }
  const addOptions = (select, pairs) => { [...select.options].slice(1).forEach(o => o.remove()); pairs.forEach(([v, t]) => select.add(new Option(t, v))); window.TrotcsDropdown?.refresh(select); };

  /* ---------- activities ---------- */
  const grid = $('activityListing');
  if (grid) {
    const search = $('activitySearch'), category = $('activityCategory'), year = $('activityYear');
    run(grid, ['activity'], async ({ sample, items }) => {
      const list = items.activity, img = await C.imageResolver(C.refsOf(list));
      const cats = [...new Set([...C.categories, ...list.map(a => a.body.category).filter(Boolean)])];
      addOptions(category, cats.filter(c => list.some(a => a.body.category === c)).map(c => [c, c]));
      addOptions(year, [...new Set(list.map(a => (a.body.date || '').slice(0, 4)).filter(Boolean))].sort().reverse().map(y => [y, String(Number(y) + 543)]));
      const draw = () => {
        const q = search.value.trim().toLocaleLowerCase('th');
        const shown = list.filter(a => (!category.value || a.body.category === category.value) && (!year.value || (a.body.date || '').startsWith(year.value)) && `${a.title} ${a.body.summary || ''}`.toLocaleLowerCase('th').includes(q));
        $('activityCount').textContent = `${shown.length} รายการ${sample ? 'ตัวอย่าง' : ''}`;
        if (!list.length) { grid.innerHTML = stateBox('ยังไม่มีกิจกรรมที่เผยแพร่', 'เมื่อชุมนุมประกาศกิจกรรม รายการจะแสดงที่นี่'); return; }
        grid.innerHTML = shown.length ? shown.map(a => `<article class="event-card"><a class="event-cover" href="activity.html?id=${e(a.id)}"><img src="${e(img.url(a.body.cover, true))}" alt="${e(img.alt(a.body.cover) || a.title)}" width="720" height="480" loading="lazy">${a.body.category ? `<span class="event-tag">${e(a.body.category)}</span>` : ''}</a><div class="event-card-body"><p class="event-date">${e(C.dateLabel(a.body.date))}</p><h2><a href="activity.html?id=${e(a.id)}">${e(a.title)}</a></h2><p>${e(a.body.summary || '')}</p><a class="text-link" href="activity.html?id=${e(a.id)}">ดูรายละเอียดกิจกรรม</a></div></article>`).join('')
          : '<div class="content-empty"><h2>ไม่พบกิจกรรมที่ตรงกัน</h2><p>ลองเปลี่ยนคำค้นหาหรือตัวกรอง</p><button class="cms-btn" id="clearActivityFilters" type="button">ล้างตัวกรอง</button></div>';
        $('clearActivityFilters')?.addEventListener('click', () => { search.value = category.value = year.value = ''; window.TrotcsDropdown?.refresh(category); window.TrotcsDropdown?.refresh(year); draw(); search.focus(); });
      };
      [search, category, year].forEach(x => { x.oninput = draw; x.onchange = draw; });
      draw();
    });
  }

  /* ---------- activity detail ---------- */
  const detail = $('activityDetail');
  if (detail) {
    const id = new URLSearchParams(location.search).get('id') || '', heading = $('activityTitle');
    run(detail, ['activity', 'album'], async ({ sample, items }) => {
      const a = items.activity.find(x => x.id === id);
      if (!a) { heading.textContent = 'ไม่พบกิจกรรมนี้'; detail.innerHTML = '<div class="content-empty"><p>กิจกรรมนี้อาจถูกลบหรือยังไม่เผยแพร่</p><a class="cms-btn primary" href="activities.html">กลับไปดูกิจกรรม</a></div>'; return; }
      heading.textContent = a.title; document.title = `${a.title} | TROTCS UN`;
      const img = await C.imageResolver([a.body.cover].filter(Boolean)), album = items.album.find(x => x.id === a.body.album_id);
      detail.innerHTML = `<img class="detail-cover" src="${e(img.url(a.body.cover))}" alt="${e(img.alt(a.body.cover) || a.title)}" width="1600" height="1067"><div class="detail-layout"><article class="detail-copy"><span class="content-eyebrow">ABOUT THIS ACTIVITY</span><h2>รายละเอียดกิจกรรม</h2><p class="lead">${e(a.body.summary || '')}</p><p class="preserve-lines">${e(a.body.body || '')}</p>${album ? `<a class="cms-btn primary" href="gallery.html?album=${e(album.id)}">ดูอัลบั้ม ${e(album.title)}</a>` : ''}</article><aside class="detail-meta"><h2>ข้อมูลกิจกรรม</h2><dl><dt>หมวดหมู่</dt><dd>${e(a.body.category || '—')}</dd><dt>วันที่</dt><dd>${e(C.dateLabel(a.body.date))}</dd><dt>สถานที่</dt><dd>${e(a.body.location || 'รอยืนยันสถานที่')}</dd></dl>${sample ? '<p>ข้อมูลนี้เป็นตัวอย่าง ยังไม่ใช่ประกาศกิจกรรมอย่างเป็นทางการ</p>' : ''}</aside></div>`;
    });
  }

  /* ---------- gallery ---------- */
  const picker = $('albumPicker');
  if (picker) {
    const gallery = document.querySelector('.gallery-grid'); let selected = new URLSearchParams(location.search).get('album') || '';
    run(gallery, ['album'], async ({ items }) => {
      const albums = items.album, img = await C.imageResolver(albums.flatMap(a => a.body.photos || []));
      const draw = () => {
        picker.innerHTML = `<button class="album-choice ${selected === '' ? 'selected' : ''}" data-album="" aria-pressed="${selected === ''}" type="button">ทุกอัลบั้ม <span>${albums.length}</span></button>` + albums.map(a => `<button class="album-choice ${selected === a.id ? 'selected' : ''}" data-album="${e(a.id)}" aria-pressed="${selected === a.id}" type="button">${e(a.title)} <span>${(a.body.photos || []).length} ภาพ</span></button>`).join('');
        const shown = selected ? albums.filter(a => a.id === selected) : albums;
        $('albumDescription').textContent = selected ? (shown[0]?.body.description || 'ไม่พบอัลบั้มนี้ อาจถูกลบหรือยังไม่เผยแพร่') : 'เลือกอัลบั้มที่อยากดู แล้วกดที่ภาพเพื่อดูขนาดใหญ่';
        const photos = shown.flatMap(a => (a.body.photos || []).map((p, i) => ({ a, p, i })));
        gallery.innerHTML = photos.length ? photos.map(({ a, p, i }) => `<a class="gallery-item" href="${e(img.url(p))}" aria-label="เปิดภาพ ${i + 1} จาก ${e(a.title)}" aria-haspopup="dialog"><img src="${e(img.url(p, true))}" alt="${e(img.alt(p) || `${a.title} · ภาพ ${i + 1}`)}" width="720" height="480" loading="lazy"><div class="gallery-overlay"><span class="gallery-tag">${e(a.title)}</span><h3>ภาพ ${i + 1}</h3></div></a>`).join('')
          : stateBox(albums.length ? 'ยังไม่มีภาพในอัลบั้มที่เลือก' : 'ยังไม่มีอัลบั้มที่เผยแพร่', albums.length ? 'เลือก “ทุกอัลบั้ม” เพื่อดูภาพที่มีอยู่' : 'เมื่อชุมนุมเผยแพร่อัลบั้ม ภาพจะแสดงที่นี่');
      };
      picker.onclick = ev => { const b = ev.target.closest('[data-album]'); if (!b) return; selected = b.dataset.album; draw(); [...picker.querySelectorAll('button')].find(x => x.dataset.album === selected)?.focus(); };
      draw();
    });
  }

  /* ---------- news ---------- */
  const newsGrid = document.querySelector('.news-grid');
  if (newsGrid && B.configured) {
    const staticHtml = newsGrid.innerHTML, id = new URLSearchParams(location.search).get('id') || '';
    const go = async () => {
      try {
        const [list] = await Promise.all([C.listPublished('news')]);
        const img = await C.imageResolver(C.refsOf(list));
        if (id) {
          const n = list.find(x => x.id === id); const h1 = document.querySelector('.section-title');
          if (!n) { newsGrid.innerHTML = '<div class="content-empty"><h2>ไม่พบข่าวนี้</h2><p>ข่าวอาจถูกลบหรือยังไม่เผยแพร่</p><a class="cms-btn primary" href="news.html">กลับไปหน้าข่าวสาร</a></div>'; return; }
          h1.textContent = n.title; document.title = `${n.title} | TROTCS UN`;
          newsGrid.className = 'news-article'; newsGrid.innerHTML = `<a class="text-link" href="news.html">กลับไปหน้าข่าวสาร</a><p class="news-date">${e(C.dayLabel(n.published_at))}${n.body.category ? ` · ${e(n.body.category)}` : ''}</p><img class="detail-cover" src="${e(img.url(n.body.cover))}" alt="${e(img.alt(n.body.cover) || n.title)}" width="1600" height="1067"><p class="lead">${e(n.body.summary || '')}</p><p class="preserve-lines">${e(n.body.body || '')}</p>`; return;
        }
        if (!list.length) { newsGrid.innerHTML = staticHtml; return; } // honest placeholder: nothing published yet
        const [first, ...rest] = list, card = (n, small) => `<${small ? 'div class="news-small"' : 'div class="news-featured"'}><div class="${small ? 'news-small-image' : 'news-image'}"><img src="${e(img.url(n.body.cover, true))}" alt="${e(img.alt(n.body.cover) || n.title)}" width="720" height="480" loading="lazy"></div><div class="${small ? 'news-small-content' : 'news-content'}"><div class="news-meta">${n.body.category ? `<span class="news-category">${e(n.body.category)}</span>` : ''}<span class="news-date">${e(C.dayLabel(n.published_at))}</span></div><h3><a href="news.html?id=${e(n.id)}">${e(n.title)}</a></h3><p>${e(n.body.summary || '')}</p>${small ? '' : `<a href="news.html?id=${e(n.id)}" class="card-link">อ่านต่อ</a>`}</div></div>`;
        newsGrid.innerHTML = card(first, false) + (rest.length ? `<div class="news-sidebar">${rest.slice(0, 6).map(n => card(n, true)).join('')}</div>` : '');
      } catch (err) { console.warn(err); newsGrid.innerHTML = stateBox('โหลดข่าวสารไม่สำเร็จ', B.errorMessage(err), true); newsGrid.querySelector('[data-retry]')?.addEventListener('click', go); }
    };
    go();
  }

  /* ---------- about ---------- */
  const aboutTitle = document.querySelector('[data-about-title]');
  if (aboutTitle && B.configured) {
    C.listPublished('about', 1).then(([a]) => {
      if (!a) return; // nothing published: keep the page's built-in copy
      aboutTitle.textContent = a.title; document.querySelector('[data-about-intro]').textContent = a.body.intro || '';
      document.querySelector('[data-about-sections]').innerHTML = (a.body.sections || []).map(s => `<div class="mv-card"><h3>${e(s.title)}</h3><p class="preserve-lines">${e(s.body || '')}</p></div>`).join('');
    }).catch(err => { console.warn(err); showNotice('โหลดข้อมูลล่าสุดของหน้านี้ไม่สำเร็จ จึงแสดงข้อความเดิมที่มากับเว็บไซต์', 'warn'); });
  } else if (aboutTitle) showNotice(SAMPLE_NOTE, 'sample');
})();
