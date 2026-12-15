import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear());
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
const shot = (n) => p.screenshot({ path: `/tmp/v2-${n}.png` });
const F = (fn, arg) => p.evaluate(fn, arg);
const stat = () => p.textContent('#stat');
const st = async () => JSON.stringify(await F(() => window.__fabrica.res.status));
// exemple
await p.click('#wEx'); await p.waitForTimeout(500);
console.log('example', await stat(), await st());
await shot('01-example');
// nouvelle esquisse sur le plateau, à côté
await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(400);
const cvb = await p.locator('.sk-cv').boundingBox();
const px = (x, y) => F(([x, y]) => window.__fabrica.sketcher.toPX([x, y]), [x, y]).then(([a, c]) => [cvb.x + a, cvb.y + c]);
// rectangle de (40,-10) à (70,10)
await p.click('[data-tool="rect"]');
let A = await px(40, -10), B = await px(70, 10);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(A[0] + 20, A[1] - 10, { steps: 4 }); await p.mouse.move(...B, { steps: 6 }); await p.mouse.up();
await p.waitForTimeout(300);
console.log('ents after rect', await F(() => window.__fabrica.sketcher.sk.ents.length), 'cons', await F(() => window.__fabrica.sketcher.sk.cons.length));
await shot('02-rect');
// cercle à l'intérieur
await p.click('[data-tool="circle"]');
A = await px(55, 0); B = await px(59, 0);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up();
await p.waitForTimeout(200);
// modifier une cote : clic sur l'étiquette de la largeur
const labels = await F(() => window.__fabrica.sketcher.labels.map((l) => ({ id: l.id, x: l.x, y: l.y })));
console.log('labels', labels.length);
await p.click('[data-tool="select"]');
const first = labels[0];
await p.mouse.click(cvb.x + first.x, cvb.y + first.y);
await p.waitForTimeout(200);
const dv = await p.$('[data-dv]');
console.log('dim editor open', !!dv);
if (dv) { await dv.fill('32'); await dv.press('Enter'); await p.waitForTimeout(300); }
console.log('rect dims', await F(() => { const s = window.__fabrica.sketcher.sk; return s.cons.filter((c) => c.t === 'dim').map((c) => c.k + '=' + c.val).join(' '); }));
await shot('03-dims');
// onglet contraintes : affiche les symboles
await p.click('[data-tab="constrain"]'); await p.waitForTimeout(200);
await shot('04-constrain-tab');
await p.click('[data-act="done"]'); await p.waitForTimeout(600);
console.log('mode after sketch', await F(() => window.__fabrica.mode), 'zones', await p.textContent('#zcount'));
await shot('05-extrude-dlg');
// tirer la flèche de 10 à ~15 : simple via champ
await p.fill('#dlg input[data-k="dist"]', '8'); await p.waitForTimeout(300);
await p.click('#dlg [data-seg="mode"] >> text=Nouvelle pièce'); await p.waitForTimeout(300);
await shot('06-extrude-new');
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(600);
console.log('bodies', await F(() => window.__fabrica.res.bodies.map((b) => b.name + ':' + b.solid.volume().toFixed(0)).join(', ')), await st());
// congé : clic sur une arête verticale du support (coin arrondi) -> plutôt arête du dessus du support
await p.click('[data-v="iso"]'); await p.waitForTimeout(300);
const edgePt = await F(() => { const v = window.__fabrica.viewer; const THREE = null; const r = v.canvas.getBoundingClientRect(); const P = (x, y, z) => { const q = { x, y, z }; const vv = new (v.camera.position.constructor)(x, y, z).project(v.camera); return [r.left + (vv.x + 1) / 2 * r.width, r.top + (1 - vv.y) / 2 * r.height]; }; return P(0, -20, 5); });
await p.mouse.click(...edgePt); await p.waitForTimeout(400);
await shot('07-edge-menu');
const hasFillet = await p.$('#facemenu >> text=Congé');
console.log('edge menu', !!hasFillet);
if (hasFillet) { await hasFillet.click(); await p.waitForTimeout(800); await p.fill('#dlg input[data-k="r"]', '1.5'); await p.waitForTimeout(800); await shot('08-fillet-dlg'); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(800); }
console.log('after fillet', await st());
// tirer une face : dessus de la nouvelle pièce
const facePt = await F(() => { const v = window.__fabrica.viewer; const r = v.canvas.getBoundingClientRect(); const vv = new (v.camera.position.constructor)(62, 6, 8).project(v.camera); return [r.left + (vv.x + 1) / 2 * r.width, r.top + (1 - vv.y) / 2 * r.height]; });
await p.mouse.click(...facePt); await p.waitForTimeout(400);
const pull = await p.$('#facemenu >> text=Tirer');
console.log('face menu', !!pull);
if (pull) { await pull.click(); await p.waitForTimeout(500); await p.fill('#dlg input[data-k="dist"]', '4'); await p.waitForTimeout(400); await shot('09-pull'); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(600); }
console.log('after pull', await F(() => window.__fabrica.res.bodies.map((b) => b.name + ':' + b.solid.volume().toFixed(0)).join(', ')), await st());
// réseau circulaire du trou ? -> miroir de la 2e pièce, nouvelle pièce
await p.click('[data-t="mirror"]'); await p.waitForTimeout(400);
await shot('10-mirror');
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
// déplacer
await p.click('[data-t="move"]'); await p.waitForTimeout(300);
await p.fill('#dlg input[data-k="tz"]', '0'); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(400);
// coque sur la 1re pièce via le menu face
await p.click('[data-t="shell"]'); await p.waitForTimeout(200);
const top1 = await F(() => { const v = window.__fabrica.viewer; const r = v.canvas.getBoundingClientRect(); const vv = new (v.camera.position.constructor)(-20, 0, 5).project(v.camera); return [r.left + (vv.x + 1) / 2 * r.width, r.top + (1 - vv.y) / 2 * r.height]; });
await p.mouse.click(...top1); await p.waitForTimeout(1500);
await p.fill('#dlg input[data-k="t"]', '1.2'); await p.waitForTimeout(2500);
await shot('11-shell');
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(2500);
console.log('after shell', await st());
await shot('12-final');
console.log('timeline', await p.textContent('#timeline'));
// export 3MF
const [dl] = await Promise.all([p.waitForEvent('download'), F(() => document.querySelector('#exp3mf').click())]);
await dl.saveAs('/tmp/v2.3mf'); console.log('3mf', dl.suggestedFilename());
// thème sombre + esquisse
await p.click('#bTheme'); await p.waitForTimeout(300);
await shot('13-dark');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
