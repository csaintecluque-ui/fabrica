import { chromium, devices } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
function hook(p) {
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('dialog', (d) => d.accept());
}
// ---- Bureau : paramètres + thème sombre + révolution
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage(); hook(p);
  await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
  await p.waitForSelector('body[data-ready="1"]');
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await p.waitForSelector('body[data-ready="1"]');
  await p.click('#wEx'); await p.waitForTimeout(400);
  await p.fill('[data-pv="0"]', 'profondeur*2'); await p.press('[data-pv="0"]', 'Enter'); await p.waitForTimeout(400);
  console.log('param largeur=profondeur*2 ->', await p.textContent('#stat'));
  await p.fill('[data-pv="0"]', 'abc'); await p.press('[data-pv="0"]', 'Enter'); await p.waitForTimeout(400);
  console.log('param invalide ->', await p.evaluate(() => JSON.stringify(window.__fabrica.res.paramErrors)), '|', await p.textContent('#timeline'));
  await p.screenshot({ path: '/tmp/d01-param-error.png' });
  await p.fill('[data-pv="0"]', '60'); await p.press('[data-pv="0"]', 'Enter'); await p.waitForTimeout(300);
  // thème : clair -> sombre
  await p.click('#bTheme'); await p.waitForTimeout(400);
  console.log('theme', await p.evaluate(() => document.documentElement.dataset.theme));
  await p.screenshot({ path: '/tmp/d02-dark.png' });
  // esquisse en thème sombre
  await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Face avant'); await p.waitForTimeout(500);
  await p.screenshot({ path: '/tmp/d03-sketch-dark.png' });
  // révolution : rectangle sur la face avant à droite de l'axe vertical
  const cv = await p.locator('.sk-cv').boundingBox(); const cx = cv.x + cv.width / 2, cy = cv.y + cv.height / 2;
  await p.click('[data-tool="rect"]');
  await p.mouse.move(cx + 60, cy + 80); await p.mouse.down(); await p.mouse.move(cx + 100, cy, { steps: 5 }); await p.mouse.move(cx + 140, cy - 80, { steps: 5 }); await p.mouse.up();
  await p.click('[data-act="done"]'); await p.waitForTimeout(400);
  await p.click('#dlg [data-seg] >> text=Intersection'); await p.click('#dlg [data-seg] >> text=Ajouter');
  await p.evaluate(() => document.querySelector('#dlg').scrollTop = 0);
  // passer en révolution via la liste (menu chip)
  await p.click('#dlg [data-d="x"]'); await p.waitForTimeout(300);
  await p.click('.chip >> nth=-1'); await p.click('.pop >> text=Révolution'); await p.waitForTimeout(500);
  console.log('revolve dlg:', (await p.textContent('#dlg')).replace(/\s+/g, ' ').slice(0, 160));
  await p.screenshot({ path: '/tmp/d04-revolve.png' });
  await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
  console.log('after revolve', await p.textContent('#stat'));
  await p.click('[data-v="iso"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: '/tmp/d05-after-revolve.png' });
  await ctx.close();
}
// ---- Téléphone : tactile
{
  const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true });
  const p = await ctx.newPage(); hook(p);
  await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
  await p.waitForSelector('body[data-ready="1"]');
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await p.waitForSelector('body[data-ready="1"]');
  await p.screenshot({ path: '/tmp/m01-welcome.png' });
  await p.tap('#wEx'); await p.waitForTimeout(500);
  await p.screenshot({ path: '/tmp/m02-example.png' });
  await p.tap('#bSide'); await p.waitForTimeout(400);
  await p.screenshot({ path: '/tmp/m03-side.png' });
  await p.tap('#bSide'); await p.waitForTimeout(300);
  await p.tap('[data-t="sketch"]'); await p.waitForTimeout(200);
  await p.screenshot({ path: '/tmp/m04-pick.png' });
  await p.tap('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(500);
  await p.screenshot({ path: '/tmp/m05-sketch.png' });
  // dessin tactile d'un cercle
  const cv = await p.locator('.sk-cv').boundingBox(); const cx = cv.x + cv.width / 2, cy = cv.y + cv.height / 2;
  await p.tap('[data-tool="circle"]');
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', cx, cy); for (let i = 1; i <= 6; i++) await touch('touchMove', cx + i * 10, cy); await touch('touchEnd');
  await p.waitForTimeout(300);
  console.log('touch circle shapes', await p.evaluate(() => JSON.stringify(window.__fabrica.sketcher.sk.shapes.map(s => ({ t: s.t, d: s.d })))));
  await p.screenshot({ path: '/tmp/m06-circle.png' });
  await p.tap('[data-act="done"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: '/tmp/m07-extrude.png' });
  await ctx.close();
}
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
