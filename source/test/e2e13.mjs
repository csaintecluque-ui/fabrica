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
await p.waitForFunction(() => document.querySelectorAll('#dlg .gtile img').length === document.querySelectorAll('#dlg .gtile').length, null, { timeout: 180000 });
console.log('tiles', await F(() => document.querySelectorAll('#dlg .gtile').length), 'thumbs in', Date.now() - t0, 'ms');
await p.screenshot({ path: '/tmp/v7-picker.png' });
await F(() => document.querySelector('#dlg .gcat[data-gc="deco"]').scrollIntoView());
await p.screenshot({ path: '/tmp/v7-picker2.png' });
// lithophane avec photo
await p.click('[data-gen="litho"]'); await p.waitForTimeout(1200);
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-imgpick="img"]')]);
await fc.setFiles('/tmp/photo.jpg'); await p.waitForTimeout(2500);
console.log('img', await F(() => { const im = window.__fabrica.dlg.f.p.img; return im ? im.w + 'x' + im.h + ' ' + im.d.length : 'none'; }), 'canvas', await F(() => !!document.querySelector('[data-imgprev]')));
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(2000);
console.log('bodies', await F(() => window.__fabrica.res.bodies.map((x) => x.name + ':' + x.solid.volume().toFixed(0)).join(' | ')));
await p.click('[data-v="front"]'); await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/v7-litho.png' });
// tiroirs rangés
await p.click('[data-t="gen"]'); await p.waitForTimeout(300); await p.click('[data-gen="drawer"]'); await p.waitForTimeout(500);
await p.selectOption('[data-gk="layout"]', 'inside'); await p.waitForTimeout(500);
console.log('drawer fields', await F(() => [...document.querySelectorAll('#dlg [data-gf]')].filter((e) => !e.hidden).map((e) => e.dataset.gf).join(',')));
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(900);
await p.click('[data-v="iso"]'); await p.waitForTimeout(300);
await p.screenshot({ path: '/tmp/v7-drawer.png' });
// pot vissé
await p.click('[data-t="gen"]'); await p.waitForTimeout(300); await p.click('[data-gen="jar"]'); await p.waitForTimeout(1500);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(1500);
console.log('bodies', await F(() => window.__fabrica.res.bodies.map((x) => x.name).join(' | ')), 'bad', JSON.stringify(await F(() => Object.values(window.__fabrica.res.status).filter((s) => s.ok === false))));
await p.screenshot({ path: '/tmp/v7-scene.png' });
console.log('docsize', await F(() => JSON.stringify(window.__fabrica.doc).length));
const m = await page({ width: 390, height: 844 }, true);
await m.click('[data-t="gen"]');
await m.waitForFunction(() => document.querySelectorAll('#dlg .gtile img').length === document.querySelectorAll('#dlg .gtile').length, null, { timeout: 180000 });
await m.screenshot({ path: '/tmp/v7-mobile.png' });
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
