import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
async function page(vp, mobile) {
  const p = await (await b.newContext({ viewport: vp, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: mobile ? 2 : 1 })).newPage();
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto('file:///home/claude/fabrica/dist/fabrica.html'); await p.waitForSelector('body[data-ready="1"]');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
  await p.click('#wClose');
  return p;
}
const p = await page({ width: 1280, height: 800 });
const F = (fn, a) => p.evaluate(fn, a);
await p.click('[data-t="gen"]');
const t0 = Date.now();
await p.waitForFunction(() => document.querySelectorAll('#dlg .gtile img').length === 19, null, { timeout: 120000 });
console.log('thumbs in', Date.now() - t0, 'ms; stored', await F(() => (localStorage.getItem('fabrica-thumbs-1') || '').length));
await p.screenshot({ path: '/tmp/v5-picker.png' });
// recherche
await p.fill('[data-gs]', 'ressort');
console.log('search visible', await F(() => [...document.querySelectorAll('.gtile')].filter((t) => !t.hidden).map((t) => t.dataset.gen).join(',')));
await p.fill('[data-gs]', '');
// plaque avec texte
await p.click('[data-gen="sign"]'); await p.waitForTimeout(600);
const vis = () => F(() => [...document.querySelectorAll('#dlg [data-gf]')].filter((e) => !e.hidden).map((e) => e.dataset.gf).join(','));
console.log('sign fields', await vis());
await p.fill('[data-gk="text"]', 'Cyril|Atelier'); await p.waitForTimeout(800);
await p.selectOption('[data-gk="style"]', 'cut'); await p.waitForTimeout(500);
console.log('sign fields (cut)', await vis());
await p.selectOption('[data-gk="style"]', 'raised'); await p.selectOption('[data-gk="font"]', 'serif'); await p.waitForTimeout(800);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(800);
console.log('bodies', await F(() => window.__fabrica.res.bodies.map((x) => x.name + ':' + x.solid.volume().toFixed(0)).join(' | ')));
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
await p.screenshot({ path: '/tmp/v5-sign.png' });
// raccord : le diamètre 2 n'apparaît que pour la réduction
await p.click('[data-t="gen"]'); await p.waitForTimeout(300);
await p.click('[data-gen="pipe"]'); await p.waitForTimeout(600);
console.log('pipe fields', await vis());
await p.selectOption('[data-gk="type"]', 'reduc'); await p.waitForTimeout(600);
console.log('pipe fields (reduc)', await vis());
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(800);
// vase
await p.click('[data-t="gen"]'); await p.waitForTimeout(300);
await p.click('[data-gen="vase"]'); await p.waitForTimeout(800);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(900);
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
console.log('bodies', await F(() => window.__fabrica.res.bodies.map((x) => x.name).join(' | ')), 'status', JSON.stringify(await F(() => Object.values(window.__fabrica.res.status).filter((s) => s.ok === false))));
await p.screenshot({ path: '/tmp/v5-scene.png' });
// mobile : sélecteur
const m = await page({ width: 390, height: 844 }, true);
await m.click('[data-t="gen"]');
await m.waitForFunction(() => document.querySelectorAll('#dlg .gtile img').length === 19, null, { timeout: 120000 });
await m.screenshot({ path: '/tmp/v5-mobile-picker.png' });
await m.click('[data-gen="knob"]'); await m.waitForTimeout(800);
await m.screenshot({ path: '/tmp/v5-mobile-knob.png' });
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
