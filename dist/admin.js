/** Content Studio — real content management for active owners/admins.
 *  Every action is authorised by PostgreSQL (RLS + RPCs). Hiding things here is only a convenience.
 *  Failed saves never report success and never discard what was typed. No browser-storage fallback. */
(() => {
  'use strict';
  const B = window.TrotcsBackend, C = window.TrotcsContent, I = window.TrotcsImage, DD = window.TrotcsDropdown;
  if (!B || !C) return;
  const e = C.escape, $ = id => document.getElementById(id);
  const NAMES = { activities: 'กิจกรรม', news: 'ข่าวสาร', albums: 'แกลเลอรี', about: 'เกี่ยวกับเรา' };
  const KIND = { activities: 'activity', news: 'news', albums: 'album', about: 'about' };
  const PAGE = { activities: 'activities.html', news: 'news.html', albums: 'gallery.html', about: 'about.html' };
  const ROLE_TH = { owner: 'เจ้าของระบบ', admin: 'ผู้ดูแล', moderator: 'ผู้ช่วยดูแล', member: 'สมาชิก' };
  const gate = $('studioGate'), app = $('studioApp'), list = $('studioList'), editor = $('contentEditor'), form = $('editorForm');
  const search = $('studioSearch'), filter = $('studioStatus'), confirmDialog = $('confirmContentAction');
  let section = 'activities', data = { activity: [], news: [], album: [], about: [] }, resolver = null, started = false, ed = null, seq = 0, confirmAction = null, loadFailed = '';
  const notify = msg => { $('studioNotice').textContent = msg; };

  /* ---------------- gate: configured / signed in / active staff ---------------- */
  function showGate(title, text, actions = []) {
    app.hidden = true; gate.hidden = false; $('gateTitle').textContent = title; $('gateText').textContent = text;
    const box = $('gateActions'); box.replaceChildren(...actions.map(([label, href, primary]) => { const a = document.createElement(href ? 'a' : 'button'); a.className = 'cms-btn' + (primary ? ' primary' : ''); a.textContent = label; if (href) a.href = href; else a.type = 'button'; return a; }));
    return box;
  }
  function evaluate() {
    const s = B.state;
    if (!B.configured) return showGate('ยังไม่ได้ตั้งค่าระบบหลังบ้าน', 'เว็บไซต์ยังไม่ได้เชื่อมต่อ Supabase จึงยังจัดการเนื้อหาไม่ได้ ผู้ดูแลต้องตั้งค่า SUPABASE_URL และ SUPABASE_ANON_KEY ตอน build ตามคู่มือ docs/SETUP.md');
    if (!s.ready) return showGate('กำลังตรวจสอบสิทธิ์…', 'กรุณารอสักครู่');
    if (!s.session) return showGate('กรุณาเข้าสู่ระบบ', 'หน้านี้สำหรับผู้ดูแลของชุมนุม', [['เข้าสู่ระบบ', window.TrotcsAuthUI.loginUrl('admin.html'), true]]);
    if (s.memberError) { const box = showGate('โหลดข้อมูลบัญชีไม่สำเร็จ', B.errorMessage(s.memberError), [['ลองอีกครั้ง', null, true]]); box.firstChild.addEventListener('click', () => location.reload()); return; }
    if (!s.member) return showGate('ไม่พบข้อมูลสมาชิก', 'บัญชีนี้ยังไม่มีข้อมูลสมาชิกในระบบ กรุณาติดต่อผู้ดูแล');
    if (s.member.status === 'suspended') return showGate('บัญชีถูกระงับ', 'บัญชีนี้ถูกระงับการใช้งาน หากคิดว่าเกิดความผิดพลาด กรุณาติดต่อผู้ดูแลของชุมนุม', [['กลับหน้าแรก', 'index.html']]);
    if (!B.isStaff()) return showGate('บัญชีนี้ไม่มีสิทธิ์จัดการเนื้อหา', `บทบาทของคุณคือ “${ROLE_TH[s.member.role] || s.member.role}” เฉพาะเจ้าของระบบและผู้ดูแลเท่านั้นที่จัดการเนื้อหาได้`, [['กลับหน้าแรก', 'index.html']]);
    gate.hidden = true; app.hidden = false; $('studioRole').textContent = (ROLE_TH[s.member.role] || '').toUpperCase() || 'ADMIN';
    if (!started) { started = true; loadAll(); }
  }

  /* ---------------- data ---------------- */
  async function loadKind(kind) {
    data[kind] = await C.listAll(kind);
    resolver = await C.imageResolver(Object.values(data).flat().flatMap(i => C.refsOf([i])));
  }
  async function loadAll() {
    list.innerHTML = '<div class="content-empty" role="status" aria-busy="true"><p>กำลังโหลดเนื้อหา…</p></div>';
    try { await Promise.all(C.KINDS.map(async k => { data[k] = await C.listAll(k); })); resolver = await C.imageResolver(Object.values(data).flat().flatMap(i => C.refsOf([i]))); loadFailed = ''; }
    catch (err) { loadFailed = B.errorMessage(err); }
    render();
  }
  const rows = () => data[KIND[section]];

  /* ---------------- list ---------------- */
  function render() {
    $('studioSectionTitle').textContent = NAMES[section];
    const isAbout = section === 'about', hasAbout = data.about.length > 0;
    $('newContent').textContent = { activities: '+ เพิ่มกิจกรรม', news: '+ เพิ่มข่าว', albums: '+ เพิ่มอัลบั้ม', about: 'สร้างหน้าเกี่ยวกับเรา' }[section];
    $('newContent').hidden = isAbout && hasAbout;
    $('sectionPreview').href = PAGE[section];
    $('activityTotal').textContent = data.activity.length; $('newsTotal').textContent = data.news.length; $('albumTotal').textContent = data.album.length;
    $('draftTotal').textContent = Object.values(data).flat().filter(x => x.status === 'draft').length;
    document.querySelectorAll('[data-section]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.section === section)));
    if (loadFailed) { list.innerHTML = `<div class="content-empty"><h3>โหลดเนื้อหาไม่สำเร็จ</h3><p>${e(loadFailed)}</p><button class="cms-btn" type="button" id="retryLoad">ลองอีกครั้ง</button></div>`; $('studioCount').textContent = ''; $('retryLoad').addEventListener('click', loadAll); return; }
    const q = search.value.trim().toLocaleLowerCase('th');
    const items = rows().filter(a => a.title.toLocaleLowerCase('th').includes(q) && (!filter.value || a.status === filter.value));
    $('studioCount').textContent = `${items.length} รายการ`;
    list.innerHTML = items.length ? items.map(row).join('') : (rows().length ? '<div class="content-empty"><h3>ไม่พบรายการที่ตรงกัน</h3><p>ลองเปลี่ยนคำค้นหาหรือตัวกรอง</p></div>' : `<div class="content-empty"><h3>ยังไม่มี${e(NAMES[section])}</h3><p>กดปุ่มด้านบนเพื่อเพิ่มรายการแรก</p></div>`);
  }
  function row(a) {
    const b = a.body, cover = a.kind === 'album' ? b.photos?.[0] : b.cover;
    const thumb = a.kind === 'about' ? '<span class="section-glyph" aria-hidden="true">T</span>' : `<img src="${e(resolver.url(cover, true))}" alt="" width="120" height="80">`;
    const sub = a.kind === 'activity' ? C.dateLabel(b.date) : a.kind === 'album' ? `${(b.photos || []).length} ภาพ` : a.kind === 'news' ? (b.summary || '') : `${(b.sections || []).length} หัวข้อ`;
    const type = a.kind === 'activity' ? (b.category || 'กิจกรรม') : NAMES[section];
    return `<article class="studio-row">${thumb}<div class="studio-row-copy"><span class="studio-type">${e(type)}</span><h3>${e(a.title)}</h3><p>${e(sub)}</p></div><span class="status-pill ${a.status}">${a.status === 'draft' ? 'แบบร่าง' : 'เผยแพร่แล้ว'}</span><div class="row-actions"><button class="cms-btn" type="button" data-edit="${e(a.id)}" aria-label="แก้ไข ${e(a.title)}">แก้ไข</button>${a.status === 'published' ? `<a class="row-preview" href="${urlFor(a)}" aria-label="ดู ${e(a.title)} บนเว็บไซต์">ดูบนเว็บไซต์</a>` : ''}${a.kind !== 'about' ? `<button class="delete-link" type="button" data-delete="${e(a.id)}" aria-label="ลบ ${e(a.title)}">ลบ</button>` : ''}</div></article>`;
  }
  const urlFor = a => a.kind === 'activity' ? `activity.html?id=${encodeURIComponent(a.id)}` : a.kind === 'news' ? `news.html?id=${encodeURIComponent(a.id)}` : a.kind === 'album' ? `gallery.html?album=${encodeURIComponent(a.id)}` : 'about.html';

  /* ---------------- dialogs ---------------- */
  function ask(title, body, action, label = 'ยืนยัน') {
    $('confirmTitle').textContent = title; $('confirmDescription').textContent = body; $('confirmProceed').textContent = label; confirmAction = action; confirmDialog.showModal(); $('confirmCancel').focus();
  }
  $('confirmCancel').addEventListener('click', () => { confirmAction = null; confirmDialog.close(); });
  confirmDialog.addEventListener('cancel', () => { confirmAction = null; });
  $('confirmProceed').addEventListener('click', () => { const a = confirmAction; confirmAction = null; confirmDialog.close(); a?.(); });

  /* ---------------- editor ---------------- */
  const input = (name, label, value = '', max = 120, type = 'text', required = false, extra = '') => `<label class="editor-field">${label}<input name="${name}" type="${type}" value="${e(value)}" maxlength="${max}" ${required ? 'required' : ''} ${extra}></label>`;
  const area = (name, label, value = '', max = 4000, rows = 4) => `<label class="editor-field">${label}<textarea name="${name}" rows="${rows}" maxlength="${max}">${e(value)}</textarea><span class="field-hint">ไม่เกิน ${max.toLocaleString('th')} ตัวอักษร ข้อความล้วน ไม่รองรับ HTML</span></label>`;
  const select = (name, label, options, value) => `<label class="editor-field">${label}<select name="${name}" data-dropdown>${options.map(([v, t]) => `<option value="${e(v)}" ${v === value ? 'selected' : ''}>${e(t)}</option>`).join('')}</select></label>`;
  const sectionRow = (s = { title: '', body: '' }) => `<div class="about-row"><label class="editor-field">หัวข้อ<input name="s_title" maxlength="120" value="${e(s.title)}"></label><label class="editor-field">เนื้อหา<textarea name="s_body" rows="3" maxlength="4000">${e(s.body || '')}</textarea></label><button class="delete-link" type="button" data-remove-section>ลบหัวข้อนี้</button></div>`;

  function coverFieldset() {
    return `<fieldset class="cover-field"><legend>ภาพปก</legend><img class="editor-cover" id="coverPreview" alt="ตัวอย่างภาพปก" width="720" height="480"><p class="field-hint" id="coverStatus" role="status"></p><label class="editor-field">คำอธิบายภาพ (alt) สำหรับภาพที่อัปโหลดใหม่<input id="coverAlt" maxlength="200" placeholder="เช่น สมาชิกกำลังช่วยกันจัดค่าย"></label><div class="cover-actions"><button class="cms-btn" type="button" data-pick-file>อัปโหลดภาพใหม่</button><button class="cms-btn" type="button" data-pick-library>เลือกจากคลังภาพ</button><button class="cms-btn" type="button" data-clear-cover>ไม่ใช้ภาพปก</button></div><input type="file" id="coverFile" accept="image/jpeg,image/png,image/webp" hidden><p class="field-hint">JPEG, PNG หรือ WebP ไม่เกิน 10 MB ระบบจะย่อด้านยาวให้ไม่เกิน 1600 พิกเซลและแปลงเป็น JPEG ภาพแบบร่างเป็นส่วนตัว จะเปิดเผยเมื่อเผยแพร่เนื้อหาเท่านั้น</p></fieldset>`;
  }
  function photosFieldset() {
    return `<fieldset class="photo-picker"><legend>ภาพในอัลบั้ม</legend><p class="field-hint" id="coverStatus" role="status">เลือกจากคลังภาพหรืออัปโหลดใหม่ (ไม่เกิน ${C.LIMITS.photos} ภาพ) อัลบั้มที่เผยแพร่ต้องมีอย่างน้อย 1 ภาพ</p><label class="editor-field">คำอธิบายภาพ (alt) สำหรับภาพที่อัปโหลดใหม่<input id="coverAlt" maxlength="200" placeholder="เช่น บรรยากาศงานวันสุดท้าย"></label><div class="photo-options" id="albumPhotos"></div><div class="cover-actions"><button class="cms-btn" type="button" data-pick-file>อัปโหลดภาพใหม่</button><button class="cms-btn" type="button" data-pick-library>เลือกจากคลังภาพ</button></div><input type="file" id="coverFile" accept="image/jpeg,image/png,image/webp" multiple hidden></fieldset>`;
  }

  function openEditor(id, kind = section) {
    const record = id ? rows().find(a => a.id === id) : null; if (id && !record) return;
    ed = { n: ++seq, kind: KIND[kind], record, token: { cancelled: false }, busy: 0, dirty: false, uploaded: [], saving: false,
           cover: { ref: record?.body.cover || '', pending: null }, photos: (record?.body.photos || []).map(ref => ({ ref, pending: null })) };
    returnFocus = document.activeElement;
    const k = ed.kind, b = record?.body || C.emptyBody(k), titleWord = { activity: 'กิจกรรม', news: 'ข่าว', album: 'อัลบั้ม', about: 'หน้าเกี่ยวกับเรา' }[k];
    $('editorTitle').textContent = `${record ? 'แก้ไข' : 'เพิ่ม'}${titleWord}`;
    $('editorEyebrow').textContent = `${record ? 'EDIT' : 'NEW'} / ${k.toUpperCase()}`;
    $('editorNote').textContent = record ? `แก้ไขล่าสุด ${C.stampLabel(record.updated_at)} · เวอร์ชัน ${record.revision}` : 'รายการใหม่จะถูกบันทึกเป็นแบบร่างหรือเผยแพร่ตามปุ่มที่กด';
    let f = input('title', k === 'about' ? 'หัวข้อหลักของหน้าเกี่ยวกับเรา' : 'ชื่อเรื่อง', record?.title || '', 120, 'text', true);
    if (k === 'activity') {
      const cats = [...C.categories]; if (b.category && !cats.includes(b.category)) cats.push(b.category);
      f += `<div class="editor-columns">${select('category', 'หมวดหมู่', cats.map(c => [c, c]), b.category || cats[0])}${input('date', 'วันที่ (เว้นว่างถ้ายังไม่ยืนยัน)', b.date || '', 10, 'date')}</div>`;
      f += input('location', 'สถานที่ (เว้นว่างถ้ายังไม่ยืนยัน)', b.location || '', 160) + area('summary', 'คำอธิบายโดยย่อ', b.summary || '', 400, 3) + area('body', 'รายละเอียดกิจกรรม', b.body || '', 8000, 6) + coverFieldset();
      f += select('album_id', 'อัลบั้มที่เกี่ยวข้อง', [['', 'ไม่ระบุอัลบั้ม'], ...data.album.map(a => [a.id, a.title + (a.status === 'draft' ? ' (แบบร่าง)' : '')])], b.album_id || '');
    } else if (k === 'news') {
      f += input('category', 'หมวดหมู่ (ไม่บังคับ)', b.category || '', 40) + area('summary', 'คำอธิบายโดยย่อ', b.summary || '', 400, 3) + area('body', 'เนื้อข่าว', b.body || '', 8000, 8) + coverFieldset();
    } else if (k === 'album') {
      f += area('description', 'คำอธิบายอัลบั้ม', b.description || '', 800, 3) + photosFieldset();
    } else {
      f += area('intro', 'ข้อความบทนำ', b.intro || '', 2000, 4) + `<div id="aboutSections">${(b.sections || []).map(sectionRow).join('')}</div><button class="cms-btn" type="button" data-add-section>+ เพิ่มหัวข้อ</button>`;
    }
    $('editorFields').innerHTML = f; DD?.enhanceAll($('editorFields'));
    $('editorError').textContent = ''; $('conflictBox').hidden = true; setBusy(0);
    $('saveDraft').textContent = record?.status === 'published' ? 'ยกเลิกเผยแพร่ (เก็บเป็นแบบร่าง)' : 'บันทึกแบบร่าง';
    $('savePublish').textContent = record?.status === 'published' ? 'บันทึกการเปลี่ยนแปลง' : 'เผยแพร่';
    paintCover(); paintPhotos();
    editor.showModal(); form.elements.namedItem('title').focus();
  }
  let returnFocus = null;

  function setBusy(delta, message = '') {
    if (!ed) return; ed.busy = Math.max(0, ed.busy + delta);
    const on = ed.busy > 0 || ed.saving;
    [$('saveDraft'), $('savePublish')].forEach(b => { b.disabled = on; });
    form.setAttribute('aria-busy', String(on));
    const out = $('editorBusy'); out.hidden = !(on && message); out.textContent = on ? message : '';
  }
  const coverStatus = (text, bad = false) => { const n = $('coverStatus'); if (n) { n.textContent = text; n.classList.toggle('is-error', bad); } };
  const previewFor = ref => ref?.pending ? ref.pending.previewUrl : (ref?.ref ? resolver.url(ref.ref) : '');
  function paintCover() {
    const img = $('coverPreview'); if (!img) return;
    const url = ed.cover.pending ? ed.cover.pending.previewUrl : ed.cover.ref ? resolver.url(ed.cover.ref) : '';
    img.hidden = !url; if (url) img.src = url;
    form.querySelector('[data-clear-cover]')?.toggleAttribute('hidden', !url);
    if (!ed.busy) coverStatus(ed.cover.pending ? 'ภาพใหม่พร้อมแล้ว จะอัปโหลดเมื่อกดบันทึก' : ed.cover.ref ? '' : 'ยังไม่ได้เลือกภาพปก');
  }
  function paintPhotos() {
    const box = $('albumPhotos'); if (!box) return;
    box.innerHTML = ed.photos.length ? ed.photos.map((p, i) => `<figure class="album-thumb"><img src="${e(previewFor(p))}" alt="ภาพที่ ${i + 1}" width="160" height="107"><figcaption><span>ภาพ ${i + 1}${p.pending ? ' (ใหม่)' : ''}</span><button class="delete-link" type="button" data-remove-photo="${i}" aria-label="เอาภาพที่ ${i + 1} ออก">เอาออก</button></figcaption></figure>`).join('') : '<p class="field-hint">ยังไม่ได้เลือกภาพ</p>';
  }
  const dirty = () => { if (ed) ed.dirty = true; };

  async function handleFiles(files) {
    const my = ed, token = my.token; if (!files.length) return;
    const multiple = my.kind === 'album', picked = multiple ? [...files] : [files[0]];
    for (const file of picked) {
      setBusy(1, `กำลังประมวลผลภาพ ${file.name}…`); coverStatus(`กำลังประมวลผล ${file.name}…`);
      try {
        const result = await I.process(file, token);
        if (ed !== my || token.cancelled) { URL.revokeObjectURL(result.previewUrl); continue; } // stale: editor changed or closed
        if (multiple) { if (my.photos.length >= C.LIMITS.photos) { URL.revokeObjectURL(result.previewUrl); coverStatus(`ใส่ภาพได้ไม่เกิน ${C.LIMITS.photos} ภาพ`, true); continue; } my.photos.push({ ref: '', pending: result }); paintPhotos(); }
        else { if (my.cover.pending) URL.revokeObjectURL(my.cover.pending.previewUrl); my.cover = { ref: '', pending: result }; paintCover(); }
        dirty(); coverStatus(multiple ? 'เพิ่มภาพแล้ว จะอัปโหลดเมื่อกดบันทึก' : 'ภาพใหม่พร้อมแล้ว จะอัปโหลดเมื่อกดบันทึก');
      } catch (err) { if (err.name === 'AbortError' || ed !== my) continue; coverStatus(err.userMessage || 'ประมวลผลภาพไม่สำเร็จ', true); }
      finally { if (ed === my) setBusy(-1); }
    }
  }
  /** Upload pending images (once each; survives failed saves) and return the final body. */
  async function uploadPending(my, alt) {
    const up = async p => {
      const m = await C.uploadImage(p.blob, { alt, width: p.width, height: p.height }); my.uploaded.push(m); return m.id;
    };
    if (my.cover.pending) { const p = my.cover.pending; my.cover.ref = await up(p); my.cover.pending = null; URL.revokeObjectURL(p.previewUrl); }
    for (const ph of my.photos) if (ph.pending) { const p = ph.pending; ph.ref = await up(p); ph.pending = null; URL.revokeObjectURL(p.previewUrl); }
  }
  function readBody() {
    const f = new FormData(form), g = n => String(f.get(n) ?? '').trim(), k = ed.kind;
    if (k === 'activity') return { category: g('category'), date: g('date'), location: g('location'), summary: g('summary'), body: String(f.get('body') ?? '').trim(), cover: ed.cover.ref, album_id: g('album_id') };
    if (k === 'news') return { category: g('category'), summary: g('summary'), body: String(f.get('body') ?? '').trim(), cover: ed.cover.ref };
    if (k === 'album') return { description: g('description'), photos: ed.photos.map(p => p.ref).filter(Boolean) };
    const rowsEl = [...form.querySelectorAll('.about-row')];
    return { intro: String(f.get('intro') ?? '').trim(), sections: rowsEl.map(r => ({ title: r.querySelector('[name=s_title]').value.trim(), body: r.querySelector('[name=s_body]').value.trim() })).filter(s => s.title || s.body) };
  }
  const referenced = body => new Set(C.refsOf([{ kind: ed.kind, body }]));

  async function submit(status, { overwrite = false } = {}) {
    const my = ed; if (!my || my.saving || my.busy) return;
    const err = $('editorError'); err.textContent = ''; $('conflictBox').hidden = true;
    const title = form.elements.namedItem('title').value.trim();
    my.saving = true; setBusy(0, 'กำลังบันทึก…');
    try {
      const alt = ($('coverAlt')?.value || '').trim();
      // Validate the text first so a typo doesn't trigger uploads.
      const pre = C.validate(my.kind, title, status, { ...readBody() });
      const missingOnly = pre.length === 1 && /อัลบั้มที่เผยแพร่ต้องมี/.test(pre[0]) && my.photos.some(p => p.pending);
      if (pre.length && !missingOnly) { err.textContent = pre.join(' · '); return; }
      if (my.kind === 'album' && status === 'published' && !my.photos.length) { err.textContent = 'อัลบั้มที่เผยแพร่ต้องมีภาพอย่างน้อย 1 ภาพ'; return; }
      setBusy(0, 'กำลังอัปโหลดภาพ…'); await uploadPending(my, alt);
      if (ed !== my) return;
      const body = readBody(), errs = C.validate(my.kind, title, status, body);
      if (errs.length) { err.textContent = errs.join(' · '); return; }
      setBusy(0, 'กำลังบันทึก…');
      const saved = await C.save({ id: my.record?.id || null, kind: my.kind, title, status, body, revision: my.record?.revision ?? null });
      // Success is reported only after the server confirmed it.
      const keep = referenced(body); await Promise.all(my.uploaded.filter(m => !keep.has(m.id)).map(C.discardMedia)); my.uploaded = [];
      my.dirty = false; closeEditor(true);
      await loadKind(my.kind).catch(() => { loadFailed = 'บันทึกแล้ว แต่โหลดรายการใหม่ไม่สำเร็จ'; });
      render(); notify(status === 'published' ? `เผยแพร่ “${saved.title}” แล้ว` : `บันทึก “${saved.title}” เป็นแบบร่างแล้ว`);
      $('newContent').focus({ preventScroll: true });
    } catch (ex) {
      if (ed !== my) return;
      const msg = B.errorMessage(ex);
      err.textContent = msg;
      if (/revision_conflict/.test(ex.message || '')) { $('conflictText').textContent = 'มีผู้ดูแลคนอื่นบันทึกรายการนี้ไปก่อนแล้ว สิ่งที่คุณกรอกยังอยู่ครบ เลือกว่าจะทำอย่างไรต่อ'; $('conflictBox').hidden = false; my.lastStatus = status; }
      else if (my.uploaded.length) err.textContent = msg + ' (ภาพที่อัปโหลดแล้วจะถูกใช้ต่อเมื่อบันทึกอีกครั้ง)';
    } finally { if (ed === my) { my.saving = false; setBusy(0); } }
  }
  form.addEventListener('submit', ev => { ev.preventDefault(); const s = ev.submitter?.dataset.status; if (s) submit(s); });
  form.addEventListener('input', dirty);
  form.addEventListener('change', ev => { dirty(); if (ev.target.id === 'coverFile') { handleFiles(ev.target.files); ev.target.value = ''; } });
  form.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('[data-pick-file]')) $('coverFile').click();
    else if (t.closest('[data-clear-cover]')) { if (ed.cover.pending) URL.revokeObjectURL(ed.cover.pending.previewUrl); ed.cover = { ref: '', pending: null }; dirty(); paintCover(); }
    else if (t.closest('[data-pick-library]')) {
      const multiple = ed.kind === 'album', my = ed;
      const refs = await openLibrary({ multiple, selected: multiple ? my.photos.map(p => p.ref).filter(Boolean) : [my.cover.ref] });
      if (!refs || ed !== my) return; dirty();
      if (multiple) { const pend = my.photos.filter(p => p.pending); my.photos = [...refs.slice(0, C.LIMITS.photos).map(ref => ({ ref, pending: null })), ...pend].slice(0, C.LIMITS.photos); paintPhotos(); }
      else { if (my.cover.pending) URL.revokeObjectURL(my.cover.pending.previewUrl); my.cover = { ref: refs[0] || '', pending: null }; paintCover(); }
    }
    else if (t.closest('[data-remove-photo]')) { const i = Number(t.closest('[data-remove-photo]').dataset.removePhoto); const [p] = ed.photos.splice(i, 1); if (p?.pending) URL.revokeObjectURL(p.pending.previewUrl); dirty(); paintPhotos(); }
    else if (t.closest('[data-add-section]')) { if (form.querySelectorAll('.about-row').length >= C.LIMITS.sections) return; $('aboutSections').insertAdjacentHTML('beforeend', sectionRow()); dirty(); $('aboutSections').lastElementChild.querySelector('input').focus(); }
    else if (t.closest('[data-remove-section]')) { t.closest('.about-row').remove(); dirty(); }
  });
  $('conflictReload').addEventListener('click', async () => {
    const my = ed; if (!my?.record) return;
    try { const fresh = await C.getOne(my.record.id); if (ed !== my) return; if (!fresh) { $('editorError').textContent = 'รายการนี้ถูกลบไปแล้ว'; return; }
      closeEditor(true); await loadKind(my.kind); render(); openEditor(fresh.id, section); notify('โหลดเวอร์ชันล่าสุดแล้ว'); }
    catch (ex) { $('editorError').textContent = B.errorMessage(ex); }
  });
  $('conflictOverwrite').addEventListener('click', async () => {
    const my = ed; if (!my?.record) return;
    ask('บันทึกทับการแก้ไขของคนอื่น?', 'การแก้ไขที่ผู้ดูแลคนอื่นบันทึกไว้ในรายการนี้จะถูกแทนที่ด้วยสิ่งที่คุณกรอก (ประวัติยังถูกเก็บไว้ที่หน้าประวัติ แต่เนื้อหาเดิมจะไม่ถูกเก็บ)', async () => {
      try { const fresh = await C.getOne(my.record.id); if (ed !== my) return; if (!fresh) { $('editorError').textContent = 'รายการนี้ถูกลบไปแล้ว'; return; } my.record = { ...my.record, revision: fresh.revision }; submit(my.lastStatus || 'draft'); }
      catch (ex) { $('editorError').textContent = B.errorMessage(ex); }
    }, 'บันทึกทับ');
  });

  function closeEditor(saved = false) {
    const my = ed; if (!my) return;
    my.token.cancelled = true; [my.cover, ...my.photos].forEach(x => x.pending && URL.revokeObjectURL(x.pending.previewUrl));
    if (!saved && my.uploaded.length) Promise.all(my.uploaded.map(C.discardMedia)); // cancelled after upload: clean up the files
    ed = null; editor.close(); returnFocus?.isConnected && returnFocus.focus({ preventScroll: true });
  }
  const requestClose = () => ed?.dirty ? ask('ออกโดยไม่บันทึก?', 'สิ่งที่คุณกรอกและภาพที่เลือกไว้จะหายไป', () => closeEditor(false), 'ออกโดยไม่บันทึก') : closeEditor(false);
  $('editorClose').addEventListener('click', requestClose); $('editorCancel').addEventListener('click', requestClose);
  editor.addEventListener('cancel', ev => { ev.preventDefault(); requestClose(); });

  /* ---------------- image library ---------------- */
  const lib = $('libraryDialog'); let libResolve = null;
  async function openLibrary({ multiple, selected }) {
    const grid = $('libraryGrid'), status = $('libraryStatus'); grid.innerHTML = ''; status.textContent = 'กำลังโหลดคลังภาพ…'; $('libraryUse').disabled = true;
    lib.showModal();
    const result = new Promise(res => { libResolve = res; });
    try {
      const media = await C.listMedia(), refs = [...C.assets.map(a => `asset:${a}`), ...media.map(m => m.id)], img = await C.imageResolver(refs);
      const type = multiple ? 'checkbox' : 'radio';
      grid.innerHTML = refs.map((r, i) => `<label class="lib-item"><input type="${type}" name="libpick" value="${e(r)}" ${selected.includes(r) ? 'checked' : ''}><img src="${e(img.url(r, true))}" alt="${e(img.alt(r) || (r.startsWith('asset:') ? `ภาพประจำเว็บไซต์ ${i + 1}` : 'ภาพที่อัปโหลด'))}" width="160" height="107" loading="lazy"><span>${r.startsWith('asset:') ? 'ภาพประจำเว็บไซต์' : 'อัปโหลดแล้ว'}</span></label>`).join('');
      status.textContent = `${refs.length} ภาพ${multiple ? ' · เลือกได้หลายภาพ' : ''}`; $('libraryUse').disabled = false;
      grid.querySelector('input')?.focus();
    } catch (ex) { status.textContent = B.errorMessage(ex); }
    return result;
  }
  const closeLib = value => { const r = libResolve; libResolve = null; lib.close(); r?.(value); };
  $('libraryUse').addEventListener('click', () => closeLib([...lib.querySelectorAll('input[name=libpick]:checked')].map(i => i.value)));
  $('libraryCancel').addEventListener('click', () => closeLib(null)); $('libraryClose').addEventListener('click', () => closeLib(null));
  lib.addEventListener('cancel', ev => { ev.preventDefault(); closeLib(null); });

  /* ---------------- cleanup of unused files ---------------- */
  const cleanup = $('cleanupDialog'); let unused = [];
  $('openCleanup').addEventListener('click', async () => {
    $('cleanupList').innerHTML = ''; $('cleanupRun').disabled = true; $('cleanupStatus').textContent = 'กำลังตรวจสอบ…'; cleanup.showModal();
    try {
      unused = await C.listUnused();
      $('cleanupStatus').textContent = unused.length ? `พบ ${unused.length} ไฟล์ที่ไม่ได้ใช้และอัปโหลดมานานกว่า 1 วัน การลบย้อนกลับไม่ได้` : 'ไม่พบไฟล์ที่ไม่ได้ใช้';
      $('cleanupList').innerHTML = unused.map(u => `<li>${u.kind === 'row' ? 'ภาพที่ไม่มีเนื้อหาใช้' : 'ไฟล์ที่ไม่มีข้อมูลอ้างอิง'} <code>${e(u.object_path.slice(-16))}</code></li>`).join('');
      $('cleanupRun').disabled = !unused.length;
    } catch (ex) { $('cleanupStatus').textContent = B.errorMessage(ex); }
  });
  $('cleanupRun').addEventListener('click', async () => {
    $('cleanupRun').disabled = true; $('cleanupStatus').textContent = 'กำลังลบ…';
    try { await C.cleanupUnused(unused); $('cleanupStatus').textContent = `ลบแล้ว ${unused.length} รายการ`; $('cleanupList').innerHTML = ''; unused = []; }
    catch (ex) { $('cleanupStatus').textContent = 'ลบไม่สำเร็จ: ' + B.errorMessage(ex); $('cleanupRun').disabled = false; }
  });
  [$('cleanupCancel'), $('cleanupClose')].forEach(b => b.addEventListener('click', () => cleanup.close()));

  /* ---------------- list actions ---------------- */
  list.addEventListener('click', ev => {
    const edit = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-delete]');
    if (edit) openEditor(edit.dataset.edit);
    if (del) {
      const item = rows().find(a => a.id === del.dataset.delete); if (!item) return;
      ask('ลบรายการนี้?', `“${item.title}” จะถูกลบถาวรจากเว็บไซต์${item.kind === 'album' ? ' และกิจกรรมที่เชื่อมอัลบั้มนี้จะไม่มีลิงก์อัลบั้ม' : ''} (ไฟล์ภาพจะยังอยู่ในคลังจนกว่าจะล้างไฟล์ที่ไม่ได้ใช้)`, async () => {
        try { await C.remove(item.id, item.revision); await loadKind(item.kind); render(); notify(`ลบ “${item.title}” แล้ว`); $('newContent').focus(); }
        catch (ex) { notify('ลบไม่สำเร็จ: ' + B.errorMessage(ex)); if (/revision_conflict/.test(ex.message || '')) loadAll(); }
      }, 'ลบรายการ');
    }
  });
  document.querySelectorAll('[data-section]').forEach(b => b.addEventListener('click', () => { section = b.dataset.section; search.value = ''; filter.value = ''; DD?.refresh(filter); render(); }));
  $('newContent').addEventListener('click', () => openEditor());
  [search, filter].forEach(x => x.addEventListener('input', render));
  window.addEventListener('beforeunload', ev => { if (ed?.dirty) { ev.preventDefault(); ev.returnValue = ''; } });

  B.onChange((state, reason) => {
    if (reason === 'expired') { const bar = $('sessionNotice'); bar.hidden = false; bar.textContent = 'เซสชันหมดอายุหรือถูกยกเลิก สิ่งที่คุณกรอกยังอยู่ในหน้านี้ แต่จะบันทึกไม่ได้จนกว่าจะเข้าสู่ระบบอีกครั้ง (เปิดหน้าเข้าสู่ระบบในแท็บใหม่ได้)'; if (!ed) evaluate(); return; }
    if (ed) { if (!B.isStaff()) { const bar = $('sessionNotice'); bar.hidden = false; bar.textContent = 'สิทธิ์ของบัญชีนี้เปลี่ยนไป จึงบันทึกไม่ได้อีก'; } return; } // never yank an open editor away
    evaluate();
  });
  B.whenReady.then(evaluate); evaluate();
})();
