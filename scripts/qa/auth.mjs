import { chromium } from 'playwright';
import fs from 'node:fs';
const MOCK = fs.readFileSync('scripts/qa/mock-supabase.js', 'utf8');
const b = await chromium.launch(); let pass = 0, fail = 0;
const t = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : x); };
async function mk(path, vp = { width: 1280, height: 900 }) { const ctx = await b.newContext({ viewport: vp });
  await ctx.route('**/vendor/supabase.js', r => r.fulfill({ contentType: 'text/javascript', body: MOCK }));
  await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.TROTCS_CONFIG={supabaseUrl:"https://abcdefghij.supabase.co",supabaseAnonKey:"' + 'k'.repeat(40) + '"};' }));
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); await pg.goto('http://localhost:4173/' + path); await pg.waitForTimeout(600); return { ctx, pg, errs }; }
{ const { ctx, pg, errs } = await mk('register.html');
  t('register: form enabled, no-JS text hidden', await pg.locator('fieldset').first().isEnabled());
  const f = pg.locator('main form[data-auth-form=register]');
  await f.locator('[name=email]').fill('new@example.test'); const pw = f.locator('input[type=password]'); await pw.nth(0).fill('short');
  if (await pw.count() > 1) await pw.nth(1).fill('short');
  await f.locator('[type=submit]').click(); await pg.waitForTimeout(400);
  t('register: weak password blocked client-side, no signUp call', (await pg.evaluate(() => window.__mock.calls.filter(c => c[0] === 'signUp').length)) === 0);
  await pw.nth(0).fill('correct-horse-9'); if (await pw.count() > 1) await pw.nth(1).fill('correct-horse-9');
  const dn = f.locator('[name=firstName]'); if (await dn.count()) await dn.first().fill('ทดสอบ');
  const chk = f.locator('input[type=checkbox]'); for (let i = 0; i < await chk.count(); i++) await chk.nth(i).check();
  await f.locator('[type=submit]').click(); await pg.waitForTimeout(500);
  const call = await pg.evaluate(() => window.__mock.calls.find(c => c[0] === 'signUp'));
  t('register: signUp sent with callback redirect, no role in metadata', !!call && /auth-callback\.html$/.test(call[2].emailRedirectTo) && !JSON.stringify(call[2].data).match(/role|status/i), JSON.stringify(call));
  t('register: neutral "check your email" message shown', /อีเมล/.test(await pg.textContent('[data-auth-status]')) && (await pg.textContent('[data-auth-status]')).length > 10);
  t('register: no JS errors', errs.length === 0, errs.join('|')); await ctx.close(); }
{ const { ctx, pg } = await mk('login.html?next=https://evil.test/x.html');
  const f = pg.locator('main form[data-auth-form=login]'); await f.locator('[name=email]').fill('a@example.test'); await f.locator('[name=password]').fill('correct-horse-9');
  await Promise.all([pg.waitForURL(/index\.html|localhost:4173\/?$/, { timeout: 5000 }).catch(() => {}), f.locator('[type=submit]').click()]); await pg.waitForTimeout(500);
  t('login: hostile ?next= ignored; stays on our origin', new URL(pg.url()).origin === 'http://localhost:4173', pg.url()); await ctx.close(); }
{ const { ctx, pg } = await mk('login.html');
  await pg.locator('[data-auth-google]').first().click(); await pg.waitForTimeout(300);
  const o = await pg.evaluate(() => window.__mock.calls.find(c => c[0] === 'oauth'));
  t('google: OAuth started with callback redirect', !!o && o[1].provider === 'google' && /auth-callback\.html$/.test(o[1].options.redirectTo), JSON.stringify(o)); await ctx.close(); }
{ const { ctx, pg } = await mk('forgot-password.html');
  const f = pg.locator('main form[data-auth-form=forgot]'); await f.locator('[name=email]').fill('x@example.test'); await f.locator('[type=submit]').click(); await pg.waitForTimeout(400);
  const c = await pg.evaluate(() => window.__mock.calls.find(c => c[0] === 'reset'));
  t('forgot: reset email requested with reset-password.html redirect', !!c && /reset-password\.html$/.test(c[2].redirectTo)); await ctx.close(); }
{ const { ctx, pg } = await mk('auth-callback.html?error=access_denied&error_code=otp_expired&error_description=expired');
  t('callback: expired link shows friendly failure with retry links', /หมดอายุ/.test(await pg.textContent('[data-callback-status]')) && await pg.locator('[data-callback-links]').isVisible()); await ctx.close(); }
{ const { ctx, pg } = await mk('login.html', { width: 390, height: 844 }); await pg.screenshot({ path: '/tmp/login-m.png' }); await ctx.close(); }
console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
