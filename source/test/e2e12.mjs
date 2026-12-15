import { chromium } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('file:///home/claude/fabrica/dist/fabrica.html'); await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
await p.click('#wClose');
const F = (fn, a) => p.evaluate(fn, a);
const scr = (x, y, z) => F(([x, y, z]) => { const v = window.__fabrica.viewer; const r = v.canvas.getBoundingClientRect(); const q = new (v.camera.position.constructor)(x, y, z).project(v.camera); return [r.left + (q.x + 1) / 2 * r.width, r.top + (1 - q.y) / 2 * r.height]; }, [x, y, z]);
const bb = (name) => F((n) => { const b = window.__fabrica.res.bodies.find((x) => x.name === n); const q = b.solid.boundingBox(); return q.min.map((v, i) => +(q.max[i] - v).toFixed(1)).join('×') + ' z0=' + q.min[2].toFixed(2); }, name);
// bac : 120 × 80 × 40 — on le met debout
await p.click('[data-t="gen"]'); await p.waitForTimeout(300); await p.click('[data-gen="bin"]'); await p.waitForTimeout(500); await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(700);
console.log('bac:', await bb('Bac 3×2'));
let q = await scr(0, 0, 40); await p.mouse.click(...q); await p.waitForTimeout(300);
await p.click('#bodybar [data-b="rot"]'); await p.waitForTimeout(300);
await p.screenshot({ path: '/tmp/v6-rotmode.png' });
await p.click('#bodybar [data-b="rx"]'); await p.waitForTimeout(600);
console.log('après X+90:', await bb('Bac 3×2'));
await p.click('#bodybar [data-b="rx"]'); await p.waitForTimeout(600);
console.log('après X+90 ×2:', await bb('Bac 3×2'), 'features', await F(() => window.__fabrica.doc.features.filter((f) => f.type === 'move').map((f) => f.name + ' rx=' + f.rx + ' drop=' + f.drop).join('; ')));
await p.keyboard.press('Control+z'); await p.waitForTimeout(500);
// glisser l'anneau bleu (Z) d'environ 45°
const g = await F(() => { const r = window.__fabrica.viewer.rot; return r ? { c: r.center, R: r.radius } : null; });
console.log('gizmo', JSON.stringify(g));
const a0 = await scr(g.c[0] + g.R, g.c[1], g.c[2]);
const pts = []; for (let k = 1; k <= 10; k++) { const a = (k / 10) * Math.PI / 4; pts.push(await scr(g.c[0] + g.R * Math.cos(a), g.c[1] + g.R * Math.sin(a), g.c[2])); }
await p.mouse.move(...a0); await p.mouse.down(); for (const pt of pts) await p.mouse.move(...pt, { steps: 2 });
const prev = await F(() => { const v = window.__fabrica.viewer, it = v.items.find((i) => i.id === v.selBody); it.mesh.updateMatrixWorld(); const B = new (v.bounds.constructor)().setFromObject(it.mesh); return [B.max.x - B.min.x, B.max.y - B.min.y].map((x) => x.toFixed(1)).join('×'); });
console.log('hint pendant:', await p.textContent('#hint'), 'aperçu', prev);
await p.mouse.up(); await p.waitForTimeout(700);
console.log('après anneau Z:', await bb('Bac 3×2'));
await p.screenshot({ path: '/tmp/v6-rot45.png' });
// poser sur une face : un mur latéral
await p.click('#bodybar [data-b="lay"]'); await p.waitForTimeout(200);
await p.click('[data-v="dessus"]').catch(() => {});
const views = await F(() => [...document.querySelectorAll('#views [data-v]')].map((x) => x.dataset.v).join(','));
console.log('vues', views);
errs.length && console.log(JSON.stringify(errs));
console.log('errors:', errs.length);
await b.close();
