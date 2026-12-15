import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear());
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
const shot = (n) => p.screenshot({ path: `/tmp/s2-${n}.png` });
const F = (fn, arg) => p.evaluate(fn, arg);
await p.click('#wStart'); await p.click('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(400);
const cvb = await p.locator('.sk-cv').boundingBox();
const px = (x, y) => F(([x, y]) => window.__fabrica.sketcher.toPX([x, y]), [x, y]).then(([a, c]) => [cvb.x + a, cvb.y + c]);
const click = async (x, y) => { const q = await px(x, y); await p.mouse.click(q[0], q[1]); await p.waitForTimeout(80); };
const info = () => F(() => { const s = window.__fabrica.sketcher; return { ents: s.sk.ents.map((e) => e.t).join(','), cons: s.sk.cons.map((c) => c.t + (c.k ? ':' + c.k : '')).join(','), free: s.free.size }; });
console.log('scale', await F(() => window.__fabrica.sketcher.view.s));
// 1. ligne : polygone fermé en L (auto H/V)
await p.click('[data-tool="line"]');
for (const [x, y] of [[-30, -20], [10, -20], [10, 0], [-10, 0], [-10, 15], [-30, 15], [-30, -20]]) await click(x, y);
let i = await info();
console.log('L shape:', i.ents.split(',').filter((t) => t === 'line').length, 'lines; H/V:', i.cons.split(',').filter((c) => c === 'h' || c === 'v').length, 'regions', await F(() => window.__fabrica.sketcher.ev.regions.length));
await shot('01-lshape');
// 2. congé sur le coin intérieur (−10,0) : onglet Modifier
await p.click('[data-tab="modify"]'); await p.click('[data-tool="fillet"]');
await click(-10, 0);
i = await info(); console.log('after fillet: arcs', i.ents.split(',').filter((t) => t === 'arc').length, 'tan', i.cons.split(',').filter((c) => c === 'tan').length);
// 3. cotes : longueur du bas (ligne y=-20), et diamètre d'un cercle
await p.click('[data-tab="constrain"]'); await p.click('[data-tool="dim"]');
await click(-5, -20);
let dv = await p.$('[data-dv]');
console.log('dim input focused', !!dv, dv && await dv.inputValue());
if (dv) { await dv.fill('45'); await dv.press('Enter'); await p.waitForTimeout(200); }
console.log('bottom line length', await F(() => { const s = window.__fabrica.sketcher, l = s.sk.ents.find((e) => e.t === 'line' && Math.abs(s.P(e.a)[1] + 20) < 1e-6 && Math.abs(s.P(e.b)[1] + 20) < 1e-6); return l ? Math.hypot(s.P(l.b)[0] - s.P(l.a)[0], 0).toFixed(3) : 'n/a'; }));
// 4. coïncident origine : point (−30,−20) sur l'origine -> clic point puis origine
await p.click('[data-tool="coin"]');
await click(-30, -20); await click(0, 0);
i = await info(); console.log('after coin: free', i.free, 'cons', i.cons);
await shot('02-constrained');
// 5. cercle + glisser un point libre
await p.click('[data-tab="draw"]'); await p.click('[data-tool="circle"]');
let A = await px(-20, 5), B = await px(-16, 5);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
await p.click('[data-tool="select"]');
const before = await F(() => window.__fabrica.sketcher.sk.ents.filter((e) => e.t === 'circle').map((e) => e.r));
// glisser le centre du cercle
A = await px(-20, 5); B = await px(-22, 7);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
console.log('circle r kept while dragging', before, await F(() => window.__fabrica.sketcher.sk.ents.filter((e) => e.t === 'circle').map((e) => +e.r.toFixed(3))));
// 6. texte
await p.click('[data-tool="text"]');
await click(-28, 10);
const ta = await p.$('.sk-props textarea');
if (ta) { await ta.fill('ABC'); await p.waitForTimeout(300); }
i = await info(); console.log('text ent', i.ents.includes('text'), 'regions', await F(() => window.__fabrica.sketcher.ev.regions.length));
await shot('03-text');
// 7. ajuster : ligne qui traverse, puis couper le bout
await p.click('[data-tool="line"]');
await click(0, -30); await click(0, 10); await p.keyboard.press('Escape');
await p.click('[data-tab="modify"]'); await p.click('[data-tool="trim"]');
await click(0, -27);
i = await info(); console.log('after trim lines', i.ents.split(',').filter((t) => t === 'line').length);
// 8. décalage du contour en L
await p.click('[data-tool="offset"]');
await click(-30, -10);
i = await info(); console.log('offset ent', i.ents.includes('offset'), 'regions', await F(() => window.__fabrica.sketcher.ev.regions.length));
await shot('04-offset');
// 9. annuler / rétablir
const n0 = (await info()).ents.length;
await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
const n1 = (await info()).ents.length;
await p.keyboard.press('Control+y'); await p.waitForTimeout(100);
console.log('undo/redo ents', n0, n1, (await info()).ents.length);
// 10. saisie clavier : rectangle 20 x 10
await p.click('[data-tab="draw"]'); await p.click('[data-tool="rect"]');
await click(20, 10); await p.mouse.move(...(await px(30, 18)));
await p.keyboard.type('20'); await p.keyboard.press('Tab'); await p.keyboard.type('10'); await p.keyboard.press('Enter');
await p.waitForTimeout(300);
console.log('hud rect dims', await F(() => window.__fabrica.sketcher.sk.cons.filter((c) => c.t === 'dim' && c.k === 'len').slice(-2).map((c) => c.val)));
await shot('05-final-sketch');
// terminer et extruder
await p.click('[data-act="done"]'); await p.waitForTimeout(800);
console.log('zones', await p.textContent('#zcount'));
await shot('06-regions');
// cliquer une zone pour la retirer : centre du rectangle 20x10 en (30,15)
const z = await F(() => { const v = window.__fabrica.viewer; const r = v.canvas.getBoundingClientRect(); const vv = new (v.camera.position.constructor)(30, 15, 0).project(v.camera); return [r.left + (vv.x + 1) / 2 * r.width, r.top + (1 - vv.y) / 2 * r.height]; });
await p.mouse.click(...z); await p.waitForTimeout(400);
console.log('zones after click', await p.textContent('#zcount'));
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(600);
console.log('status', JSON.stringify(await F(() => window.__fabrica.res.status)), await p.textContent('#stat'));
await shot('07-3d');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
