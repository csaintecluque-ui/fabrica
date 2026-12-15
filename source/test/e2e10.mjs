import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
await p.goto('file:///home/claude/fabrica/dist/fabrica.html'); await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
await p.click('#wClose');
const shot = (n) => p.screenshot({ path: `/tmp/v4-${n}.png` });
const F = (fn, a) => p.evaluate(fn, a);
const bodies = () => F(() => window.__fabrica.res.bodies.map((b) => { const bb = b.solid.boundingBox(); return b.name + ' z[' + bb.min[2].toFixed(1) + ',' + bb.max[2].toFixed(1) + '] c(' + ((bb.min[0] + bb.max[0]) / 2).toFixed(1) + ',' + ((bb.min[1] + bb.max[1]) / 2).toFixed(1) + ')'; }).join(' | '));
const scr = (x, y, z) => F(([x, y, z]) => { const v = window.__fabrica.viewer; const r = v.canvas.getBoundingClientRect(); const q = new (v.camera.position.constructor)(x, y, z).project(v.camera); return [r.left + (q.x + 1) / 2 * r.width, r.top + (1 - q.y) / 2 * r.height]; }, [x, y, z]);
async function circleSketch(r, cx = 0) {
  await p.click('[data-t="sketch"]'); await p.click('#hint >> text=Plateau (dessus)'); await p.waitForTimeout(300);
  await F(() => { const s = window.__fabrica.sketcher; s.view = { s: 6, x: s.W / 2, y: s.H / 2 }; s.redraw(); });
  const cvb = await p.locator('.sk-cv').boundingBox();
  const px = (x, y) => F(([x, y]) => window.__fabrica.sketcher.toPX([x, y]), [x, y]).then(([a, c]) => [cvb.x + a, cvb.y + c]);
  await p.click('[data-tool="circle"]');
  const A = await px(cx, 0), B = await px(cx + r, 0);
  await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
  return px;
}
// 1. premier cylindre
await circleSketch(15); await p.click('[data-act="done"]'); await p.waitForTimeout(500);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
// 2. deuxième cylindre, nouvelle pièce, au même endroit
await circleSketch(8); await p.click('[data-act="done"]'); await p.waitForTimeout(500);
await p.click('#dlg [data-seg="mode"] >> text=Nouvelle pièce'); await p.fill('#dlg input[data-k="dist"]', '15'); await p.waitForTimeout(300);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
await p.click('[data-v="iso"]'); await p.waitForTimeout(300);
console.log('start:', await bodies());
// sélectionner la petite pièce (au-dessus de la grande : sommet z=15)
let q = await scr(0, 0, 15); await p.mouse.click(...q); await p.waitForTimeout(300);
console.log('selected:', await F(() => window.__fabrica.viewer.selBody), 'bodybar visible:', await p.isVisible('#bodybar'));
await shot('01-selected');
// la glisser à côté (XY)
q = await scr(0, 0, 15); const q2 = await scr(26, 0, 15);
await p.mouse.move(...q); await p.mouse.down(); await p.mouse.move(q[0] + 10, q[1], { steps: 3 }); await p.mouse.move(...q2, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(500);
console.log('after XY drag:', await bodies());
// la ramener presque au centre : l'aimant doit l'aligner
q = await scr(26, 0, 15); const q3 = await scr(1, 0.8, 15);
await p.mouse.move(...q); await p.mouse.down(); await p.mouse.move(q[0] - 10, q[1], { steps: 3 }); await p.mouse.move(...q3, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(500);
console.log('feats', await F(() => JSON.stringify(window.__fabrica.doc.features.filter((f) => f.type === 'move'))));
console.log('after snap back:', await bodies());
// flèche Z : monter de ~10 -> aimant sur le dessus du grand cylindre (z=10)
const arrowTip = await F(() => { const v = window.__fabrica.viewer, a = v.arrow; return a ? [a.origin[0], a.origin[1], a.origin[2]] : null; });
const t0 = await scr(arrowTip[0], arrowTip[1], arrowTip[2] + 3), t1 = await scr(arrowTip[0], arrowTip[1], arrowTip[2] + 3 + 9.3);
await p.mouse.move(...t0); await p.mouse.down(); await p.mouse.move(...t1, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(500);
console.log('after Z arrow:', await bodies());
await shot('02-stacked');
// fusionner
await p.click('#bodybar [data-b="join"]'); await p.waitForTimeout(200);
q = await scr(14, 0, 5); await p.mouse.click(...q); await p.waitForTimeout(500);
console.log('after merge:', await bodies(), JSON.stringify(await F(() => window.__fabrica.res.status)));
// copier / coller
q = await scr(0, 0, 25); await p.mouse.click(...q); await p.waitForTimeout(300);
await p.keyboard.press('Control+c'); await p.keyboard.press('Control+v'); await p.waitForTimeout(600);
console.log('after paste:', await bodies());
await p.click('[data-v="fit"]'); await p.waitForTimeout(300);
await shot('03-pasted');
console.log('timeline:', await p.textContent('#timeline'));
// cercles concentriques : extrusion de l'anneau puis « Extruder le reste »
await F(() => window.__fabrica.setDoc({ v: 2, name: 'T', params: [], features: [], bodies: {}, counters: {}, plate: { w: 230, d: 230 } }));
const px = await circleSketch(15);
await p.click('[data-tool="circle"]');
const A = await px(0, 0), B = await px(7, 0);
await p.mouse.move(...A); await p.mouse.down(); await p.mouse.move(...B, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
// copier-coller dans l'esquisse
await p.click('[data-tool="select"]');
const C = await px(7, 0); await p.mouse.click(...C); await p.waitForTimeout(100);
const n0 = await F(() => window.__fabrica.sketcher.sk.ents.length);
await p.keyboard.press('Control+c'); await p.keyboard.press('Control+v'); await p.waitForTimeout(200);
console.log('sketch paste ents', n0, '->', await F(() => window.__fabrica.sketcher.sk.ents.length));
await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
await p.click('[data-act="done"]'); await p.waitForTimeout(500);
console.log('zones first extrude:', await p.textContent('#zcount'));
await p.fill('#dlg input[data-k="dist"]', '5'); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
console.log('hint:', await p.textContent('#hint'));
await p.click('#hint >> text=Extruder le reste'); await p.waitForTimeout(500);
console.log('zones second extrude:', await p.textContent('#zcount'));
await p.fill('#dlg input[data-k="dist"]', '12'); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(500);
console.log('stepped:', await bodies(), (await F(() => window.__fabrica.res.bodies[0].solid.volume())).toFixed(0), 'expected', (Math.PI * (225 - 49) * 5 + Math.PI * 49 * 12).toFixed(0));
await shot('04-stepped');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
