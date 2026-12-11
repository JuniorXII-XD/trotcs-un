/** Content model, validation (mirrors the database CHECKs for early feedback), API calls and image URLs.
 *  The database is the authority: RLS decides who can read, RPCs decide who can write.
 *  Nothing here falls back to browser storage. When Supabase is not configured the public pages show
 *  clearly labelled, read-only SAMPLE content and the admin pages show a setup-required state. */
(() => {
  'use strict';
  const B = window.TrotcsBackend;
  const KINDS = ['activity', 'news', 'album', 'about'];
  const categories = ['ชุมนุม', 'การเรียนรู้', 'ส่วนรวม'];
  const assets = ['activity_1_opt', 'activity_2_opt', 'activity_3_opt', 'activity_4_opt', 'activity_5_opt', 'activity_community', 'hero_artwork_opt'];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const CONTENT_COLUMNS = 'id,kind,title,status,body,revision,created_at,updated_at,published_at';
  const LIMITS = { title: 120, category: 40, location: 160, summary: 400, body: 8000, description: 800, intro: 2000, section: 4000, photos: 60, sections: 30 };
  const placeholder = 'assets/activity_community';

  const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const validDate = v => v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v);
  const dateLabel = v => (v && validDate(v)) ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(v + 'T12:00:00')) : 'รอยืนยันวันจัดกิจกรรม';
  const stampLabel = iso => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(+d) ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d) : '—'; };
  const dayLabel = iso => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(+d) ? new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }).format(d) : 'ยังไม่เผยแพร่'; };
  const refOk = v => v === '' || (typeof v === 'string' && (UUID.test(v) || (v.startsWith('asset:') && assets.includes(v.slice(6)))));

  const emptyBody = kind => ({
    activity: { category: categories[0], date: '', location: '', summary: '', body: '', cover: '', album_id: '' },
    news: { category: '', summary: '', body: '', cover: '' },
    album: { description: '', photos: [] },
    about: { intro: '', sections: [] },
  }[kind]);

  /** Same rules as public.content_body_valid + table checks. Returns a list of Thai messages (empty = valid). */
  function validate(kind, title, status, body) {
    const errs = [], t = String(title ?? '').trim();
    if (!KINDS.includes(kind)) return ['ชนิดเนื้อหาไม่ถูกต้อง'];
    if (!t) errs.push('กรุณาระบุชื่อเรื่อง'); else if (t.length > LIMITS.title) errs.push(`ชื่อเรื่องยาวเกิน ${LIMITS.title} ตัวอักษร`);
    if (!['draft', 'published'].includes(status)) errs.push('สถานะไม่ถูกต้อง');
    if (!body || typeof body !== 'object' || Array.isArray(body)) return [...errs, 'โครงสร้างข้อมูลไม่ถูกต้อง'];
    const allowed = { activity: ['category', 'date', 'location', 'summary', 'body', 'cover', 'album_id'], news: ['category', 'summary', 'body', 'cover'], album: ['description', 'photos'], about: ['intro', 'sections'] }[kind];
    if (Object.keys(body).some(k => !allowed.includes(k))) errs.push('มีข้อมูลที่ระบบไม่รองรับ');
    const text = (k, max, label) => { if (body[k] !== undefined && (typeof body[k] !== 'string' || body[k].length > max)) errs.push(`${label}ยาวเกิน ${max} ตัวอักษร`); };
    if (kind === 'activity' || kind === 'news') {
      text('category', LIMITS.category, 'หมวดหมู่'); text('summary', LIMITS.summary, 'คำอธิบายโดยย่อ'); text('body', LIMITS.body, 'รายละเอียด');
      if (!refOk(body.cover ?? '')) errs.push('ภาพปกไม่ถูกต้อง');
    }
    if (kind === 'activity') {
      text('location', LIMITS.location, 'สถานที่');
      if (!validDate(body.date ?? '')) errs.push('วันที่ไม่ถูกต้อง');
      if ((body.album_id ?? '') !== '' && !UUID.test(body.album_id)) errs.push('อัลบั้มที่เชื่อมไม่ถูกต้อง');
    }
    if (kind === 'album') {
      text('description', LIMITS.description, 'คำอธิบายอัลบั้ม');
      const p = body.photos ?? [];
      if (!Array.isArray(p) || p.length > LIMITS.photos || p.some(x => typeof x !== 'string' || x === '' || !refOk(x))) errs.push(`รายการภาพไม่ถูกต้อง (ไม่เกิน ${LIMITS.photos} ภาพ)`);
      else if (status === 'published' && p.length < 1) errs.push('อัลบั้มที่เผยแพร่ต้องมีภาพอย่างน้อย 1 ภาพ');
    }
    if (kind === 'about') {
      text('intro', LIMITS.intro, 'บทนำ');
      const s = body.sections ?? [];
      if (!Array.isArray(s) || s.length > LIMITS.sections) errs.push(`หัวข้อมากเกินไป (ไม่เกิน ${LIMITS.sections})`);
      else s.forEach((x, i) => {
        if (!x || typeof x !== 'object' || Object.keys(x).some(k => !['title', 'body'].includes(k))) errs.push(`หัวข้อที่ ${i + 1} ไม่ถูกต้อง`);
        else {
          if (typeof x.title !== 'string' || !x.title.trim() || x.title.length > LIMITS.title) errs.push(`หัวข้อที่ ${i + 1} ต้องมีชื่อไม่เกิน ${LIMITS.title} ตัวอักษร`);
          if (x.body !== undefined && (typeof x.body !== 'string' || x.body.length > LIMITS.section)) errs.push(`เนื้อหาหัวข้อที่ ${i + 1} ยาวเกิน ${LIMITS.section} ตัวอักษร`);
        }
      });
    }
    return errs;
  }

  /* ---------- read-only sample content (shown ONLY when the backend is not configured) ---------- */
  const sampleBody = (i) => ({ category: categories[i], date: '', location: '', summary: 'จะแจ้งรายละเอียด วันเวลา และสถานที่เมื่อชุมนุมยืนยันข้อมูลแล้ว', body: 'รายการนี้ใช้แสดงตัวอย่างหน้ากิจกรรม รายละเอียดจริงยังรอการยืนยันจากชุมนุม', cover: `asset:${assets[[0, 1, 5][i]]}`, album_id: 'sample-album' });
  const sample = {
    activities: ['กิจกรรมของชุมนุม', 'เรียนรู้ไปด้วยกัน', 'พื้นที่เพื่อส่วนรวม'].map((title, i) => ({ id: `sample-${i + 1}`, kind: 'activity', title, status: 'published', revision: 0, published_at: null, body: sampleBody(i) })),
    albums: [{ id: 'sample-album', kind: 'album', title: 'ช่วงเวลาของเรา', status: 'published', revision: 0, published_at: null, body: { description: 'รวมภาพที่มีอยู่ในเว็บไซต์เป็นอัลบั้มตัวอย่าง ชื่อกิจกรรมและวันที่ยังรอการยืนยัน', photos: ['hero_artwork_opt', 'activity_1_opt', 'activity_2_opt', 'activity_3_opt', 'activity_community', 'activity_4_opt'].map(a => `asset:${a}`) } }],
  };

  /* ---------- queries ---------- */
  const db = () => { if (!B?.client) throw new Error('not_configured'); return B.client; };
  async function unwrap(p) { const { data, error } = await p; if (error) throw error; return data; }
  const listPublished = (kind, limit = 200) => unwrap(db().from('content').select(CONTENT_COLUMNS).eq('kind', kind).eq('status', 'published').order('published_at', { ascending: false, nullsFirst: false }).limit(limit));
  const listAll = (kind, limit = 500) => unwrap(db().from('content').select(CONTENT_COLUMNS).eq('kind', kind).order('updated_at', { ascending: false }).limit(limit));
  const getOne = id => UUID.test(id) ? unwrap(db().from('content').select(CONTENT_COLUMNS).eq('id', id).maybeSingle()) : Promise.resolve(null);
  const save = ({ id = null, kind, title, status, body, revision = null }) => unwrap(db().rpc('save_content', { p_id: id, p_kind: kind, p_title: title, p_status: status, p_body: body, p_expected_revision: revision }));
  const remove = (id, revision) => unwrap(db().rpc('delete_content', { p_id: id, p_expected_revision: revision }));

  /* ---------- images (private bucket → short-lived signed URLs) ---------- */
  const SIGN_SECONDS = 3600, cache = new Map();
  async function signed(paths) {
    const now = Date.now(), need = [...new Set(paths)].filter(p => !(cache.get(p)?.exp > now + 60000));
    if (need.length) {
      const { data, error } = await db().storage.from('media').createSignedUrls(need, SIGN_SECONDS);
      if (error) throw error;
      data.forEach(r => { if (r.signedUrl) cache.set(r.path, { url: r.signedUrl, exp: now + SIGN_SECONDS * 1000 }); });
    }
    return p => cache.get(p)?.url || '';
  }
  const assetUrl = (name, small = false) => `assets/${assets.includes(name) ? name : 'activity_community'}${small ? '-720' : ''}.webp`;
  /** Resolve every reference ('asset:x' or media uuid) to URLs. Unknown/unavailable images fall back to a neutral photo. */
  async function imageResolver(refs) {
    const ids = [...new Set(refs.filter(r => UUID.test(r)))], byId = new Map();
    if (ids.length && B?.client) {
      try {
        const rows = await unwrap(db().from('media').select('id,object_path,alt').in('id', ids));
        const get = await signed(rows.map(r => r.object_path));
        rows.forEach(r => byId.set(r.id, { url: get(r.object_path), alt: r.alt }));
      } catch (e) { console.warn('image URLs unavailable', e); }
    }
    return {
      url: (ref, small = false) => ref?.startsWith('asset:') ? assetUrl(ref.slice(6), small) : (byId.get(ref)?.url || assetUrl(placeholder.slice(7), small)),
      alt: ref => byId.get(ref)?.alt || '',
      has: ref => ref?.startsWith('asset:') || !!byId.get(ref)?.url,
    };
  }
  const refsOf = items => items.flatMap(i => i.kind === 'album' ? (i.body.photos || []) : [i.body.cover || '']).filter(Boolean);

  /* ---------- media library (staff) ---------- */
  const listMedia = () => unwrap(db().from('media').select('id,object_path,alt,mime_type,width,height,created_at').order('created_at', { ascending: false }).limit(300));
  async function uploadImage(blob, { alt = '', width, height } = {}) {
    const uid = B.state.session?.user?.id; if (!uid) throw new Error('forbidden');
    const path = `${uid}/${crypto.randomUUID()}.jpg`, storage = db().storage.from('media');
    const { error } = await storage.upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
    if (error) throw error;
    try { return await unwrap(db().rpc('register_media', { p_object_path: path, p_alt: alt, p_width: width, p_height: height })); }
    catch (e) { await storage.remove([path]).catch(() => {}); throw e; } // don't leave an orphan behind
  }
  async function discardMedia(media) { // best effort: used when an editor is cancelled after uploading
    try { await db().storage.from('media').remove([media.object_path]); await unwrap(db().rpc('forget_media', { p_ids: [media.id] })); return true; } catch { return false; }
  }
  const listUnused = () => unwrap(db().rpc('list_unused_media'));
  async function cleanupUnused(entries) {
    const files = entries.map(e => e.object_path), rows = entries.filter(e => e.kind === 'row').map(e => e.id);
    if (files.length) { const { error } = await db().storage.from('media').remove(files); if (error) throw error; }
    return rows.length ? unwrap(db().rpc('forget_media', { p_ids: rows })) : 0;
  }

  window.TrotcsContent = { KINDS, categories, assets, LIMITS, UUID, escape, validDate, dateLabel, dayLabel, stampLabel, emptyBody, validate, refOk, sample,
    listPublished, listAll, getOne, save, remove, imageResolver, refsOf, assetUrl, listMedia, uploadImage, discardMedia, listUnused, cleanupUnused };
})();
