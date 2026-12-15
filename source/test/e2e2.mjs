import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear());
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
const shot = (n) => p.screenshot({ path: `/tmp/${n}.png` });
const info = async (l) => console.log(l, '|', (await p.textContent('#stat').catch(() => '')) || '', '| mode', await p.evaluate(() => window.__fabrica.mode));

// 1. Esquisse sur le plateau
await p.click('#wStart');
await p.click('#hint >> text=Plateau (dessus)');
await p.waitForTimeout(300);
await shot('t01-sketch-open');
const cv = await p.locator('.sk-cv').boundingBox();
console.log('canvas', cv);
const cx = cv.x + cv.width / 2, cy = cv.y + cv.height / 2;
await p.click('[data-tool="rect"]');
await p.mouse.move(cx - 150, cy - 90); await p.mouse.down(); await p.mouse.move(cx, cy, { steps: 6 }); await p.mouse.move(cx + 150, cy + 90, { steps: 6 }); await p.mouse.up();
await p.waitForTimeout(200);
await shot('t02-rect');
console.log('props:', (await p.textContent('.sk-props')).slice(0, 300));
await p.click('[data-tool="circle"]');
await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + 20, cy, { steps: 4 }); await p.mouse.move(cx + 40, cy, { steps: 4 }); await p.mouse.up();
await p.waitForTimeout(200);
await shot('t03-circle');
console.log('shapes:', await p.evaluate(() => JSON.stringify(window.__fabrica.sketcher.sk.shapes.map(s => ({ t: s.t, w: s.w, h: s.h, d: s.d, cx: s.cx, cy: s.cy, sub: s.sub })))));
await p.click('[data-act="done"]');
await p.waitForTimeout(500);
await shot('t04-extrude-dlg');
await info('after sketch');
console.log('dlg:', (await p.textContent('#dlg')).slice(0, 200));
await p.fill('#dlg input[data-k="dist"]', '8');
await p.waitForTimeout(300);
await shot('t05-extrude-preview');
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(500);
await info('after extrude');
await shot('t06-extruded');

// 2. Trou : vue de dessus puis clic sur la face
await p.click('[data-v="top"]');
await p.waitForTimeout(300);
await p.click('[data-t="hole"]');
await p.waitForTimeout(200);
const gl = await p.locator('#gl').boundingBox();
await p.mouse.move(gl.x + gl.width / 2 - 200, gl.y + gl.height / 2 - 90);
await p.waitForTimeout(200);
await shot('t07-hole-hover');
await p.mouse.click(gl.x + gl.width / 2 - 200, gl.y + gl.height / 2 - 90);
await p.waitForTimeout(500);
await info('hole dlg');
await shot('t08-hole-dlg');
await p.fill('#dlg input[data-h="d"]', '6');
await p.waitForTimeout(300);
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(500);
await info('after hole');
await p.click('[data-v="iso"]');
await p.waitForTimeout(300);
await shot('t09-hole-done');
console.log('timeline:', await p.textContent('#timeline'));

// 3. clic sur face -> menu
await p.mouse.click(gl.x + gl.width / 2 - 100, gl.y + gl.height / 2 + 30);
await p.waitForTimeout(300);
await shot('t10-facemenu');
console.log('facemenu hidden?', await p.evaluate(() => document.querySelector('#facemenu').hidden));

// 4. Export STL
const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => document.querySelector('#expStl').click())]);
const path = '/tmp/out.stl'; await dl.saveAs(path);
console.log('download', dl.suggestedFilename());
// 5. undo/redo
const n0 = await p.evaluate(() => window.__fabrica.doc.features.length);
await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
const n1 = await p.evaluate(() => window.__fabrica.doc.features.length);
await p.keyboard.press('Control+y'); await p.waitForTimeout(300);
const n2 = await p.evaluate(() => window.__fabrica.doc.features.length);
console.log('undo/redo features', n0, n1, n2);
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
