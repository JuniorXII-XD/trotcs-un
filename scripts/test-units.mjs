import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { validateConfig, configSource, findSecrets } from './build.mjs';

const load = (names, win = {}) => {
  const ctx = { window: win, console, URL, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { href: 'https://x.test/index.html' }, setTimeout, clearTimeout };
  vm.createContext(ctx);
  for (const n of names) vm.runInContext(fs.readFileSync(new URL(`../dist/js/${n}`, import.meta.url), 'utf8'), ctx);
  return ctx.window;
};
let n = 0; const ok = m => console.log('PASS', m, `(${++n})`);

// --- backend: unconfigured state + safeNext
const w0 = load(['backend.js']);
assert.equal(w0.TrotcsBackend.configured, false);
const { safeNext } = w0.TrotcsBackend;
for (const bad of ['//evil.test', 'https://evil.test/a.html', 'javascript:alert(1)', '/\\evil.html', '..\\a.html', 'a.html\nx', '../admin.html', 'admin.html?x=<script>', 'http:evil.html', 'admin', '', null, undefined, 42])
  assert.equal(safeNext(bad), 'index.html', String(bad));
assert.equal(safeNext('admin.html'), 'admin.html');
assert.equal(safeNext('activity.html?id=3f2c-ab'), 'activity.html?id=3f2c-ab');
ok('backend: unconfigured is honest; safeNext blocks open redirects');

// --- backend: refuses secret keys / bad URLs even if config.js is edited
const sdk = { supabase: { createClient: () => ({ auth: { onAuthStateChange() { return { data: { subscription: {} } }; }, getSession: async () => ({ data: {} }) } }) } };
assert.equal(load(['backend.js'], { ...sdk, TROTCS_CONFIG: { supabaseUrl: 'https://evil.example.com', supabaseAnonKey: 'x'.repeat(40) } }).TrotcsBackend.configured, false);
assert.equal(load(['backend.js'], { ...sdk, TROTCS_CONFIG: { supabaseUrl: 'https://abcdefghij.supabase.co', supabaseAnonKey: 'sb_secret_' + 'x'.repeat(30) } }).TrotcsBackend.configured, false);
ok('backend: rejects foreign URL and sb_secret key');

// --- image tools
const I = load(['image-tools.js']).TrotcsImage;
const png = new Uint8Array(32); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); new DataView(png.buffer).setUint32(16, 3000); new DataView(png.buffer).setUint32(20, 2000);
assert.equal(I.sniffType(png), 'image/png'); assert.deepEqual({ ...I.readDimensions(png) }, { width: 3000, height: 2000 });
assert.equal(I.sniffType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
assert.equal(I.sniffType(new TextEncoder().encode('<html><script>alert(1)</script>')), null);
const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x03, 0xe8, 0x07, 0xd0, 1, 1, 0x11, 0]);
assert.deepEqual({ ...I.readDimensions(jpg) }, { width: 2000, height: 1000 });
const webpX = new Uint8Array(32); webpX.set([...'RIFF'].map(c => c.charCodeAt(0)), 0); webpX.set([...'WEBP'].map(c => c.charCodeAt(0)), 8); webpX.set([...'VP8X'].map(c => c.charCodeAt(0)), 12); webpX.set([0xff, 0x07, 0], 24); webpX.set([0xff, 0x03, 0], 27);
assert.equal(I.sniffType(webpX), 'image/webp'); assert.deepEqual({ ...I.readDimensions(webpX) }, { width: 2048, height: 1024 });
assert.equal(I.readDimensions(new Uint8Array(4), 'image/png') === null || I.readDimensions(new Uint8Array(4), 'image/png').width === 0, true);
ok('image-tools: magic-byte sniffing rejects SVG/HTML; PNG/JPEG/WebP header dimensions');
assert.equal(I.checkFile({ type: 'image/svg+xml', size: 10 }) !== '', true);
assert.equal(I.checkFile({ type: 'image/gif', size: 10 }) !== '', true);
assert.equal(I.checkFile({ type: 'image/png', size: 10 * 1024 * 1024 + 1 }) !== '', true);
assert.equal(I.checkFile({ type: 'image/png', size: 10 * 1024 * 1024 }), '');
assert.equal(I.checkFile({ type: 'image/webp', size: 0 }) !== '', true);
assert.notEqual(I.checkDimensions(7000, 6000), '');   // 42 MP
assert.equal(I.checkDimensions(8000, 5000), '');      // 40 MP exactly
assert.notEqual(I.checkDimensions(30, 4000), '');
ok('image-tools: type/size/megapixel limits');
const f = I.fitSize(4000, 3000); assert.equal(Math.max(f.width, f.height), 1600); assert.ok(Math.abs(f.width / f.height - 4 / 3) < 0.01);
const t = I.fitSize(1000, 5000); assert.equal(t.height, 1600); assert.equal(t.width, 320);
assert.deepEqual({ ...I.fitSize(800, 600) }, { width: 800, height: 600 });
ok('image-tools: resize keeps aspect ratio, never upscales');

// --- content validation parity with DB rules
const C = load(['backend.js', 'content-api.js']).TrotcsContent;
const U = '3f2c1a40-1b2c-4d3e-8f90-123456789abc';
assert.equal(C.validate('activity', 'ชื่อ', 'draft', C.emptyBody('activity')).length, 0);
assert.ok(C.validate('activity', '', 'draft', C.emptyBody('activity')).length);
assert.ok(C.validate('activity', 'x'.repeat(121), 'draft', C.emptyBody('activity')).length);
assert.ok(C.validate('activity', 'a', 'draft', { ...C.emptyBody('activity'), date: '2026-02-30' }).length);
assert.ok(C.validate('activity', 'a', 'draft', { ...C.emptyBody('activity'), cover: '../../secret' }).length);
assert.ok(C.validate('activity', 'a', 'draft', { ...C.emptyBody('activity'), cover: 'https://evil.test/x.png' }).length);
assert.ok(C.validate('activity', 'a', 'draft', { ...C.emptyBody('activity'), role: 'owner' }).length);
assert.equal(C.validate('activity', 'a', 'draft', { ...C.emptyBody('activity'), cover: U }).length, 0);
assert.equal(C.validate('activity', 'a', 'published', { ...C.emptyBody('activity'), cover: 'asset:activity_1_opt' }).length, 0);
assert.ok(C.validate('album', 'a', 'published', { description: '', photos: [] }).length);
assert.equal(C.validate('album', 'a', 'draft', { description: '', photos: [] }).length, 0);
assert.ok(C.validate('album', 'a', 'draft', { description: '', photos: Array(61).fill(U) }).length);
assert.ok(C.validate('about', 'a', 'draft', { intro: '', sections: [{ title: '' }] }).length);
assert.ok(C.validate('news', 'a', 'live', C.emptyBody('news')).length);
assert.ok(C.validate('weird', 'a', 'draft', {}).length);
ok('content: validation mirrors database rules (dates, refs, unknown keys, publish-needs-photo)');
assert.equal(C.escape('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
assert.equal(C.dateLabel('2026-99-99'), 'รอยืนยันวันจัดกิจกรรม');
ok('content: output escaping and invalid-date label');

// --- build config guard
assert.deepEqual(validateConfig('', ''), []);
assert.deepEqual(validateConfig('https://abcdefghij.supabase.co', 'sb_publishable_' + 'a'.repeat(30)), []);
assert.ok(validateConfig('https://abcdefghij.supabase.co', 'sb_secret_' + 'a'.repeat(30)).length);
const svc = 'h.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.' + 'a'.repeat(20);
assert.ok(validateConfig('https://abcdefghij.supabase.co', svc).length);
assert.ok(validateConfig('https://evil.example.com', 'a'.repeat(30)).length);
assert.ok(validateConfig('https://abcdefghij.supabase.co', '').length);
assert.ok(!configSource('https://abcdefghij.supabase.co/', 'k'.repeat(30)).includes('co/"'));
const jwt = role => 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ iss: 'supabase', role })).toString('base64url') + '.abcdefghijklmnopqrstuvwxyz';
assert.equal(findSecrets(configSource('https://abcdefghij.supabase.co', jwt('anon'))), false); // legacy anon key is public: must not fail the build
assert.equal(findSecrets(configSource('https://abcdefghij.supabase.co', jwt('service_role'))), true);
assert.equal(findSecrets('x sb_secret_' + 'a'.repeat(20)), true);
assert.equal(findSecrets(configSource('https://abcdefghij.supabase.co', 'sb_publishable_' + 'a'.repeat(30))), false);
ok('build: refuses service_role/sb_secret keys, partial and foreign config; accepts legacy anon JWT');

// --- no secrets in source
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (['node_modules', 'public', '.git'].includes(e.name) ? [] : walk(`${d}/${e.name}`)) : [`${d}/${e.name}`]);
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, ''); // not .pathname: that breaks on spaces / non-ASCII / Windows paths
const leaks = walk(root).filter(p => /\.(js|mjs|html|css|json|sql|md|example)$/.test(p) && !p.endsWith('package-lock.json')).filter(p => /sb_secret_[A-Za-z0-9_-]{16,}|GOCSPX-[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\./.test(fs.readFileSync(p, 'utf8')));
assert.deepEqual(leaks, []);
ok('source tree contains no secret-looking keys');

// --- auth CSS: cursor:not-allowed only on disabled states, never on enabled inputs/submit buttons
for (const file of ['dist/css/member.css', 'dist/css/theme.css', 'dist/css/app.css']) {
  const css = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/cursor\s*:\s*not-allowed/i.test(body)) {
      assert.match(sel, /:disabled|\[aria-disabled\s*=\s*['"]?true['"]?\]/i, `${file}: not-allowed cursor outside disabled selector: ${sel.trim()}`);
    }
  }
}
ok('auth CSS: not-allowed cursor is scoped strictly to disabled controls');
console.log(`\n${n} unit groups passed`);
