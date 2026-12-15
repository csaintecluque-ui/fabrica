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
await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
await p.click('#wClose');
const shot = (n) => p.screenshot({ path: `/tmp/v3-${n}.png` });
const F = (fn, arg) => p.evaluate(fn, arg);
const bodies = () => F(() => window.__fabrica.res.bodies.map((b) => b.name + ':' + b.solid.volume().toFixed(0)).join(', '));
const st = () => F(() => JSON.stringify(window.__fabrica.res.status));
// assistants
await p.click('[data-t="gen"]'); await p.waitForTimeout(200); await shot('01-picker');
await p.click('[data-gen="box"]'); await p.waitForTimeout(500);
await p.fill('[data-gk="L"]', '100'); await p.waitForTimeout(400);
await p.selectOption('[data-gk="lid"]', 'slide'); await p.waitForTimeout(500);
await shot('02-box');
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
console.log('after box:', await bodies(), await st());
await p.click('[data-t="gen"]'); await p.click('[data-gen="screw"]'); await p.waitForTimeout(1500);
await p.selectOption('[data-gk="d"]', '6'); await p.waitForTimeout(1500);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(1500);
console.log('after screw:', await bodies(), await st());
await p.click('[data-t="gen"]'); await p.click('[data-gen="hinge"]'); await p.waitForTimeout(500); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
await p.click('[data-t="gen"]'); await p.click('[data-gen="gear"]'); await p.waitForTimeout(300); await p.fill('[data-gk="z2"]', '12'); await p.waitForTimeout(400); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
console.log('after hinge+gear:', await bodies());
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
await shot('03-gens');
// modifier l'assistant boîte depuis l'historique
await p.click('.chip >> nth=0'); await p.click('.pop >> text=Modifier'); await p.waitForTimeout(500);
await p.fill('[data-gk="H"]', '40'); await p.waitForTimeout(400); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(600);
console.log('box edited:', await F(() => { const b = window.__fabrica.res.bodies[0].solid.boundingBox(); return (b.max[2] - b.min[2]).toFixed(2); }));
// arrondir tout sur la boîte
await p.click('[data-t="smooth"]'); await p.waitForTimeout(300);
await p.selectOption('#dlg select[data-k="body"]', { index: 0 }).catch(() => {});
await p.fill('#dlg input[data-k="r"]', '1.5'); await p.waitForTimeout(800);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(800);
console.log('round all:', await st());
// import STL
await p.setInputFiles('#fileMesh', '/tmp/gen_spacer_Entretoise.stl'); await p.waitForTimeout(800);
console.log('after import:', await bodies(), await st());
// nouveau document : lissage + balayage
await F(() => window.__fabrica.setDoc({ v: 2, name: 'Organique', params: [], features: [], bodies: {}, counters: {}, plate: { w: 230, d: 230 } }));
await p.waitForTimeout(300);
// esquisse 1 : carré sur le plateau
await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(300);
let cvb = await p.locator('.sk-cv').boundingBox();
const px = (x, y) => F(([x, y]) => window.__fabrica.sketcher.toPX([x, y]), [x, y]).then(([a, c]) => [cvb.x + a, cvb.y + c]);
await p.click('[data-tool="rectc"]');
let A = await px(0, 0), B = await px(10, 10);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
await p.click('[data-act="done"]'); await p.waitForTimeout(500);
await p.click('#dlg [data-d="x"]'); await p.waitForTimeout(300);
// esquisse 2 : cercle sur un plan à 30 mm
await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Plan en hauteur…'); await p.fill('#hgt', '30'); await p.click('#hgtOk'); await p.waitForTimeout(400);
cvb = await p.locator('.sk-cv').boundingBox();
await p.click('[data-tool="circle"]');
A = await px(0, 0); B = await px(6, 0);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
await p.click('[data-act="done"]'); await p.waitForTimeout(500);
await p.click('#dlg [data-d="x"]'); await p.waitForTimeout(300);
await p.click('[data-t="loft"]'); await p.waitForTimeout(600);
await shot('04-loft');
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
console.log('after loft:', await bodies(), await st());
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
await shot('05-loft-done');
// balayage : chemin sur le plateau (ligne + arc tangent), profil sur le côté droit
await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(300);
cvb = await p.locator('.sk-cv').boundingBox();
await F(() => { const s = window.__fabrica.sketcher; s.view = { s: 5, x: s.W / 2 - 75, y: s.H / 2 + 150 }; s.redraw(); });
await p.click('[data-tool="line"]');
for (const [x, y] of [[0, 30], [30, 30], [30, 60]]) { const q = await px(x, y); await p.mouse.click(...q); await p.waitForTimeout(80); }
await p.keyboard.press('Escape');
await p.click('[data-act="done"]'); await p.waitForTimeout(500);
const dlgOpen = await F(() => window.__fabrica.mode);
if (dlgOpen === 'dialog') { await p.click('#dlg [data-d="x"]'); await p.waitForTimeout(300); }
await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Côté droit'); await p.waitForTimeout(300);
cvb = await p.locator('.sk-cv').boundingBox();
await p.click('[data-tool="circle"]');
await F(() => { const s = window.__fabrica.sketcher; s.view = { s: 8, x: s.W / 2 - 240, y: s.H / 2 }; s.redraw(); });
A = await px(30, 0); B = await px(33, 0);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
await p.click('[data-act="done"]'); await p.waitForTimeout(500);
await p.click('#dlg [data-d="x"]'); await p.waitForTimeout(300);
await p.click('[data-t="sweep"]'); await p.waitForTimeout(800);
console.log('sweep dlg err:', await p.textContent('#dlgErr'));
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(600);
console.log('after sweep:', await bodies(), await st());
console.log('sweep dbg', await F(() => { const d = window.__fabrica.doc; const sks = d.features.filter((f) => f.type === 'sketch'); return JSON.stringify(sks.map((s) => [s.name, s.plane.o, s.ents.filter((e) => e.t === 'circle').map((e) => e.r), s.ents.filter((e) => e.t === 'pt').map((e) => [+e.x.toFixed(2), +e.y.toFixed(2)])])); }));
console.log('bbox', await F(() => JSON.stringify(window.__fabrica.res.bodies[1].solid.boundingBox())));
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
await shot('06-sweep');
const [dl] = await Promise.all([p.waitForEvent('download'), F(() => document.querySelector('#exp3mf').click())]);
await dl.saveAs('/tmp/v3.3mf');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
