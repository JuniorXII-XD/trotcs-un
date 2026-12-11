import { chromium } from 'playwright';
const b = await chromium.launch();
const pages = ['index','about','activities','activity','news','gallery','login','register','forgot-password','reset-password','auth-callback','admin','members'];
let bad = 0;
for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 800 }]) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1 });
  for (const p of pages) {
    const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push('pageerror ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
    pg.on('requestfailed', r => errs.push('reqfail ' + r.url()));
    pg.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
    await pg.goto(`http://localhost:4173/${p}.html`, { waitUntil: 'networkidle' }).catch(e => errs.push(e.message));
    await pg.waitForTimeout(600);
    const over = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    const real = errs.filter(e => !/fonts\.g|ERR_TUNNEL/.test(e));
    if (real.length || over) { bad++; console.log(vp.width, p, over ? 'H-OVERFLOW' : '', real.join(' | ')); }
    if (['admin','members','login','activities'].includes(p)) await pg.screenshot({ path: `/tmp/${p}-${vp.width}.png` });
    await pg.close();
  }
}
console.log('problems:', bad);
await b.close();
