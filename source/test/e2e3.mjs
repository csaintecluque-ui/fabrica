import { chromium } from '../node_modules/playwright-core/index.mjs';
import fs from 'fs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
// photo synthétique
const dataUrl = await p.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
  g.fillStyle = '#ece9e2'; g.fillRect(0, 0, 800, 600);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.04})`; g.fillRect(Math.random() * 800, Math.random() * 600, 2, 2); }
  g.fillStyle = '#3a3f46'; g.beginPath(); g.roundRect(150, 150, 500, 300, 40); g.fill();
  g.fillStyle = '#ece9e2';
  for (const [x, y] of [[260, 300], [540, 300]]) { g.beginPath(); g.arc(x, y, 35, 0, 7); g.fill(); }
  return c.toDataURL('image/png');
});
fs.writeFileSync('/tmp/photo.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear());
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
const shot = (n) => p.screenshot({ path: `/tmp/${n}.png` });
await p.click('#wStart');
await p.click('#hint >> text=Plateau (dessus)');
await p.waitForTimeout(300);
await p.setInputFiles('.sk-file', '/tmp/photo.png');
await p.waitForTimeout(800);
await shot('p01-photo-loaded');
console.log('banner:', await p.textContent('.sk-banner'));
const cv = await p.locator('.sk-cv').boundingBox();
const pts = await p.evaluate(() => {
  const s = window.__fabrica.sketcher, ph = s.sk.photo, h = ph.w * ph.ar;
  const toPx = (ix, iy) => { const mx = ph.cx + (ix / 800 - 0.5) * ph.w, my = ph.cy - (iy / 600 - 0.5) * h; return [s.view.x + mx * s.view.s, s.view.y - my * s.view.s]; };
  return { a: toPx(150, 300), b: toPx(650, 300), ph };
});
console.log('photo', JSON.stringify(pts.ph), 'A', pts.a, 'B', pts.b);
await p.mouse.click(cv.x + pts.a[0], cv.y + pts.a[1]);
await p.mouse.click(cv.x + pts.b[0], cv.y + pts.b[1]);
await p.waitForTimeout(200);
await shot('p02-calib-ask');
await p.fill('[data-c="dist"]', '100');
await p.click('[data-p="calib-ok"]');
await p.waitForTimeout(300);
console.log('photo w after calib', await p.evaluate(() => window.__fabrica.sketcher.sk.photo.w));
await p.click('[data-act="fit"]');
await p.waitForTimeout(200);
await shot('p03-calibrated');
await p.click('[data-p="trace"]');
await p.waitForTimeout(800);
await shot('p04-trace');
console.log('trace note:', await p.textContent('[data-t="count"]'));
await p.click('[data-p="trace-ok"]');
await p.waitForTimeout(400);
await shot('p05-traced');
console.log('shapes:', await p.evaluate(() => JSON.stringify(window.__fabrica.sketcher.sk.shapes.map(s => ({ t: s.t, n: s.pts && s.pts.length, sub: s.sub })))));
await p.click('[data-act="done"]');
await p.waitForTimeout(500);
console.log('dlgErr:', await p.textContent('#dlgErr')); await shot('p05b-dlg'); await p.fill('#dlg input[data-k="dist"]', '5');
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(600);
console.log('stat:', await p.textContent('#stat'));
await p.click('[data-v="iso"]'); await p.waitForTimeout(300);
await shot('p06-result');
// redimensionner : la sauvegarde auto contient la photo ?
const sz = await p.evaluate(() => (localStorage.getItem('fabrica:doc') || '').length);
console.log('autosave bytes', sz);
// rouvrir l'esquisse : photo conservée ?
await p.click('.chip >> nth=0'); await p.waitForTimeout(300); await shot('p06b-pop'); await p.click('.pop >> text=Modifier');
await p.waitForTimeout(600);
console.log('photo retained', await p.evaluate(() => !!window.__fabrica.sketcher.sk.photo));
await shot('p07-reopen');
await p.click('[data-act="cancel"]');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
