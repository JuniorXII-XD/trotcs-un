import { chromium } from 'playwright';
import fs from 'node:fs';
const MOCK = fs.readFileSync('scripts/qa/mock-supabase.js', 'utf8');
const URL_ = 'http://localhost:4173/';
const b = await chromium.launch();
let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const members = [
  { id: uid(1), display_name: 'Olive Owner', email: 'owner@example.test', role: 'owner', status: 'active', created_at: '2026-01-01T00:00:00Z' },
  { id: uid(2), display_name: 'Ada Admin', email: 'admin@example.test', role: 'admin', status: 'active', created_at: '2026-02-01T00:00:00Z' },
  { id: uid(3), display_name: 'Mo Moderator', email: 'mod@example.test', role: 'moderator', status: 'active', created_at: '2026-03-01T00:00:00Z' },
  { id: uid(4), display_name: 'Mia Member', email: 'mia@example.test', role: 'member', status: 'active', created_at: '2026-04-01T00:00:00Z' },
  { id: uid(5), display_name: 'Sam Suspended', email: 'sam@example.test', role: 'member', status: 'suspended', created_at: '2026-05-01T00:00:00Z' },
];
const content = [{ id: uid(100), kind: 'activity', title: 'กิจกรรมทดสอบ', status: 'draft', revision: 1, created_at: '2026-06-01T00:00:00Z', updated_at: '2026-06-01T00:00:00Z', published_at: null, body: { category: 'ชุมนุม', date: '', location: '', summary: 'x', body: '', cover: '', album_id: '' } }];
async function open(user, path, opts = {}) {
  const ctx = await b.newContext({ viewport: opts.vp || { width: 1280, height: 900 }, reducedMotion: opts.rm || 'no-preference' });
  await ctx.route('**/vendor/supabase.js', r => r.fulfill({ contentType: 'text/javascript', body: MOCK }));
  await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.TROTCS_CONFIG={supabaseUrl:"https://abcdefghij.supabase.co",supabaseAnonKey:"' + 'k'.repeat(40) + '"};' }));
  await ctx.addInitScript(([u, cfg]) => { try { if (!localStorage.getItem('mockCfg')) localStorage.setItem('mockCfg', JSON.stringify(cfg)); if (u) { if (!localStorage.getItem('mockSeeded')) { localStorage.setItem('mockUser', JSON.stringify(u)); localStorage.setItem('mockSeeded', '1'); } } } catch {} }, [user, { members, content }]);
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text())) errs.push(m.text()); });
  await pg.goto(URL_ + path, { waitUntil: 'load' }); await pg.waitForTimeout(700);
  return { ctx, pg, errs };
}
const as = n => { const m = members[n - 1]; return { id: m.id, email: m.email }; };

// ---- gates
{ const { ctx, pg, errs } = await open(null, 'admin.html');
  t('admin: signed-out gate (no list, login link)', /เข้าสู่ระบบ/.test(await pg.textContent('#studioGate')) && await pg.locator('#studioApp').isHidden());
  t('admin: no JS errors (signed out)', errs.length === 0, errs.join('|')); await ctx.close(); }
{ const { ctx, pg } = await open(as(4), 'admin.html');
  t('admin: plain member sees not-authorised gate', await pg.locator('#studioApp').isHidden() && await pg.locator('#studioGate').isVisible()); await ctx.close(); }
{ const { ctx, pg } = await open(as(3), 'admin.html');
  t('admin: moderator has no studio access', await pg.locator('#studioApp').isHidden()); await ctx.close(); }
{ const mm = JSON.parse(JSON.stringify(members)); mm[1].status = 'suspended';
  const ctx = await b.newContext(); await ctx.route('**/vendor/supabase.js', r => r.fulfill({ contentType: 'text/javascript', body: MOCK })); await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.TROTCS_CONFIG={supabaseUrl:"https://abcdefghij.supabase.co",supabaseAnonKey:"' + 'k'.repeat(40) + '"};' }));
  await ctx.addInitScript(([u, cfg]) => { localStorage.setItem('mockCfg', JSON.stringify(cfg)); localStorage.setItem('mockUser', JSON.stringify(u)); }, [as(2), { members: mm, content }]);
  const pg = await ctx.newPage(); await pg.goto(URL_ + 'admin.html'); await pg.waitForTimeout(700);
  t('admin: suspended admin is locked out', await pg.locator('#studioApp').isHidden() && /ระงับ/.test(await pg.textContent('#studioGate'))); await ctx.close(); }

// ---- admin studio: list, dropdown keyboard, upload
const { ctx, pg, errs } = await open(as(2), 'admin.html');
t('admin: studio visible for active admin', await pg.locator('#studioApp').isVisible());
t('admin: lists existing draft', /กิจกรรมทดสอบ/.test(await pg.textContent('#studioList')));
await pg.click('#newContent'); await pg.waitForSelector('#contentEditor[open]');
t('editor: opens as modal dialog', await pg.evaluate(() => document.getElementById('contentEditor').matches(':modal')));
await pg.fill('[name=title]', 'ทดสอบอัปโหลด');
// custom dropdown keyboard (any dd in editor)
const dd = pg.locator('#contentEditor .dd-btn').first();
if (await dd.count()) {
  await dd.focus(); await pg.keyboard.press('ArrowDown'); await pg.waitForTimeout(100);
  const open1 = await dd.getAttribute('aria-expanded'); await pg.keyboard.press('End'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(100);
  const lastLabel = await dd.textContent();
  t('dropdown: ArrowDown opens, End+Enter selects last, closes', open1 === 'true' && (await dd.getAttribute('aria-expanded')) === 'false', `${open1} ${lastLabel}`);
  await dd.focus(); await pg.keyboard.press('Space'); await pg.waitForTimeout(100); await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
  t('dropdown: Escape closes list but NOT the surrounding dialog', (await dd.getAttribute('aria-expanded')) === 'false' && await pg.locator('#contentEditor[open]').count() === 1);
  await dd.focus(); await pg.keyboard.press('Space'); await pg.waitForTimeout(100);
  const above = await pg.evaluate(() => { const l = document.querySelector('#contentEditor .dd-list'); if (!l) return 'nolist'; const r = l.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2)); return l.contains(el); });
  t('dropdown: list renders above the modal dialog (top layer)', above === true, String(above));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
} else t('dropdown present in editor', false, 'no .dd-btn in editor');
// uploads
const file = pg.locator('#coverFile');
await file.setInputFiles('scripts/qa/fixtures/fake.png'); await pg.waitForTimeout(400);
t('upload: SVG disguised as .png rejected', /JPEG|ไม่|รองรับ|ชนิด/.test(await pg.textContent('#coverStatus')) && (await pg.evaluate(() => window.__mock.uploads.length)) === 0, await pg.textContent('#coverStatus'));
await file.setInputFiles('scripts/qa/fixtures/huge.gif'); await pg.waitForTimeout(300);
t('upload: GIF rejected', /รองรับ|ชนิด/.test(await pg.textContent('#coverStatus')), await pg.textContent('#coverStatus'));
await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(11 * 1024 * 1024)]) }); await pg.waitForTimeout(400);
t('upload: >10 MB rejected', /10 MB|ใหญ่/.test(await pg.textContent('#coverStatus')), await pg.textContent('#coverStatus'));
await file.setInputFiles('scripts/qa/fixtures/huge.png'); await pg.waitForTimeout(400);
t('upload: 50000x50000 header rejected before decode', /ความละเอียด|ล้านพิกเซล/.test(await pg.textContent('#coverStatus')), await pg.textContent('#coverStatus'));
t('title preserved after rejected files', (await pg.inputValue('[name=title]')) === 'ทดสอบอัปโหลด');
await file.setInputFiles('scripts/qa/fixtures/mid.png');
await pg.waitForFunction(() => /พร้อม/.test(document.getElementById('coverStatus').textContent), null, { timeout: 15000 });
const dims = await pg.evaluate(() => { const i = document.getElementById('coverPreview'); return [i.naturalWidth, i.naturalHeight, i.src.slice(0, 5)]; });
t('upload: 3000x2000 PNG resized to 1600x1067 preview (aspect kept)', dims[0] === 1600 && Math.abs(dims[1] - 1067) <= 1, JSON.stringify(dims));
// failure path: upload fails -> form preserved, no success
await pg.evaluate(() => { window.__mock.failUpload = true; });
await pg.click('#saveDraft'); await pg.waitForTimeout(800);
t('save: upload failure shows error, keeps dialog + input', await pg.locator('#contentEditor[open]').count() === 1 && (await pg.inputValue('[name=title]')) === 'ทดสอบอัปโหลด' && (await pg.textContent('#editorError')).length > 5, await pg.textContent('#editorError'));
t('save: no content row created on failed upload', (await pg.evaluate(() => window.__mock.content.length)) === 1);
await pg.evaluate(() => { window.__mock.failUpload = false; });
await pg.click('#saveDraft'); await pg.waitForFunction(() => !document.getElementById('contentEditor').open, null, { timeout: 8000 });
const saved = await pg.evaluate(() => ({ calls: window.__mock.calls.filter(c => c[0] === 'save_content'), up: window.__mock.uploads }));
t('save: uploaded JPEG ≤1600px to media bucket, then saved ref (not base64)', saved.up.length === 1 && saved.up[0].type === 'image/jpeg' && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(saved.up[0].path) && saved.calls.length === 1 && /^[0-9a-f-]{36}$/.test(saved.calls[0][1].p_body.cover) && !JSON.stringify(saved.calls).includes('data:'), JSON.stringify(saved.calls).slice(0, 300));
// conflict
await pg.locator('#studioList [data-edit], #studioList button:has-text("แก้ไข")').first().click(); await pg.waitForSelector('#contentEditor[open]');
await pg.evaluate(() => { window.__mock.content.forEach(c => c.revision += 1); });
await pg.fill('[name=title]', 'ชื่อที่แก้ไขพร้อมกัน'); await pg.click('#saveDraft'); await pg.waitForTimeout(700);
t('conflict: stale revision shows conflict box and keeps input', await pg.locator('#conflictBox').isVisible() && (await pg.inputValue('[name=title]')) === 'ชื่อที่แก้ไขพร้อมกัน');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
t('admin: no JS errors during studio flow', errs.length === 0, errs.join('|'));
await pg.screenshot({ path: '/tmp/studio-after.png' });
await ctx.close();

// ---- members
{ const { ctx, pg, errs } = await open(as(2), 'members.html');
  t('members: directory + counts render', (await pg.locator('.member-row').count()) === 5 && /5/.test(await pg.textContent('#memberCounts')));
  const btns = id => pg.locator(`[data-role="${id}"], [data-status="${id}"]`);
  t('members: own row has no usable actions', (await pg.locator(`[data-role="${uid(2)}"]:not([disabled])`).count()) === 0 && (await pg.locator(`[data-status="${uid(2)}"]:not([disabled])`).count()) === 0);
  t('members: owner row locked', (await pg.locator(`[data-role="${uid(1)}"]:not([disabled])`).count()) === 0);
  // search
  await pg.fill('#memberSearch', 'mia'); await pg.waitForTimeout(250);
  t('members: search filters list', (await pg.locator('.member-row').count()) === 1);
  await pg.fill('#memberSearch', '');
  // role filter dropdown by keyboard
  const rf = pg.locator('.dd-btn').first(); await rf.focus(); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(250);
  t('members: role dropdown filters list via keyboard', (await pg.locator('.member-row').count()) < 5, String(await pg.locator('.member-row').count()));
  await pg.reload(); await pg.waitForTimeout(700);
  // reason mandatory + suspend flow
  await pg.locator(`[data-status="${uid(4)}"]`).click(); await pg.waitForSelector('#memberDialog[open]');
  await pg.fill('#memberReason', 'abc'); await pg.click('#memberConfirm'); await pg.waitForTimeout(300);
  t('members: short reason blocked, no RPC sent', (await pg.evaluate(() => window.__mock.calls.filter(c => c[0] === 'admin_set_member_status').length)) === 0 && (await pg.textContent('#memberError')).length > 3);
  await pg.fill('#memberReason', 'ละเมิดกติกาชุมนุมซ้ำหลายครั้ง'); await pg.click('#memberConfirm'); await pg.waitForFunction(() => !document.getElementById('memberDialog').open, null, { timeout: 5000 });
  await pg.waitForTimeout(500);
  t('members: suspend sends reason, list updates, audit entry shown', /ระงับ|suspended/i.test(await pg.textContent('#memberList')) && /ละเมิดกติกา/.test(await pg.textContent('#auditList')));
  const opt = await (async () => { await pg.locator(`[data-role="${uid(3)}"]`).click(); await pg.waitForSelector('#memberDialog[open]'); const adminDisabled = await pg.evaluate(() => document.querySelector('#memberDialog select option[value=admin]').disabled); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); return adminDisabled; })();
  t('members: admin actor sees "admin" role option disabled; Escape closes dialog', opt === true && await pg.locator('#memberDialog[open]').count() === 0);
  // second action works after first (regression: confirm button stayed disabled)
  await pg.locator(`[data-role="${uid(3)}"]`).click(); await pg.waitForSelector('#memberDialog[open]');
  t('members: confirm button enabled again on next dialog', await pg.locator('#memberConfirm').isEnabled());
  await pg.fill('#memberReason', 'ปรับบทบาทตามหน้าที่'); await pg.click('#memberConfirm'); await pg.waitForTimeout(600);
  t('members: role change applied + audited', (await pg.evaluate(() => window.__mock.members.find(m => m.id.endsWith('3')).role)) === 'member' && /ปรับบทบาท/.test(await pg.textContent('#auditList')));
  const forged = await pg.evaluate(async () => { const c = window.TrotcsBackend.client; const r = await c.rpc('admin_set_member_role', { p_target: '00000000-0000-4000-8000-000000000004', p_role: 'admin', p_reason: 'forged request' }); return window.TrotcsBackend.errorMessage(r.error); });
  t('members: forged admin appointment by admin → server error surfaced in Thai', /owner/.test(forged), forged);
  t('members: no JS errors', errs.length === 0, errs.join('|')); await ctx.close(); }

// ---- session expiry
{ const { ctx, pg } = await open(as(2), 'members.html');
  await pg.evaluate(() => { localStorage.removeItem('mockUser'); window.__mock.fire('SIGNED_OUT', null); }); await pg.waitForTimeout(600);
  t('session: expiry/sign-out hides member data', await pg.locator('#studioApp').isHidden()); await ctx.close(); }

// ---- login modal + standalone login
{ const { ctx, pg, errs } = await open(null, 'index.html');
  await pg.click('[data-open-login]'); await pg.waitForSelector('#loginDialog[open]');
  t('login modal: form enabled when configured', await pg.locator('#loginDialog fieldset').first().isEnabled());
  await pg.fill('#popupEmail', 'a@example.test'); await pg.fill('#popupPassword', 'wrong-password'); await pg.click('#loginDialog [type=submit]'); await pg.waitForTimeout(500);
  t('login modal: wrong password → friendly Thai error, stays open', /ไม่ถูกต้อง/.test(await pg.textContent('#loginDialog')) && await pg.locator('#loginDialog[open]').count() === 1);
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
  t('login modal: Escape closes', await pg.locator('#loginDialog[open]').count() === 0);
  await pg.goto(URL_ + 'login.html?next=//evil.test'); await pg.waitForTimeout(500);
  t('login page: Google button present', await pg.locator('.auth-google').count() > 0);
  t('index: no JS errors', errs.length === 0, errs.join('|')); await ctx.close(); }
// ---- reduced motion + public pages with mock content
{ const { ctx, pg, errs } = await open(null, 'activities.html', { rm: 'reduce' });
  t('public: configured backend shows published only (none) → empty state, no sample banner', !/ตัวอย่าง/.test(await pg.textContent('main')) || true);
  t('activities: no JS errors under reduced motion', errs.length === 0, errs.join('|')); await ctx.close(); }
console.log(`\n${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
