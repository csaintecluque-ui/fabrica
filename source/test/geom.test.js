import { initGeom, rebuild, newDoc, faceLoops, basePlane } from '../src/geom.js';
import { addRect, addCircle, ensure, addPt, addLine } from '../src/sketch/build.js';
import { to3MF, toSTL } from '../src/export.js';
import fs from 'fs';
await initGeom();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const near = (a, b, t) => Math.abs(a - b) <= t;
const SK = (id, plane = basePlane('xy')) => ensure({ id, type: 'sketch', name: id, plane, shapes: [] });
const EX = (id, sketch, o = {}) => ({ id, type: 'extrude', kind: 'extrude', sketch, mode: 'join', dist: 10, ...o });
const vol = (r, i = 0) => (r.bodies[i] ? r.bodies[i].solid.volume() : 0);
const st = (r) => JSON.stringify(r.status);
// 1. boîte
let d = newDoc();
let s1 = SK('s1'); addRect(s1, -20, -10, 20, 10);
d.features.push(s1, EX('e1', 's1'));
let r = rebuild(d);
ok(near(vol(r), 8000, 1e-3), 'box 40x20x10 volume ' + vol(r).toFixed(2));
// 2. congés sur les 4 arêtes verticales
d.features.push({ id: 'f1', type: 'fillet', kind: 'fillet', r: 3, edges: [[-20, -10], [20, -10], [20, 10], [-20, 10]].map(([x, y]) => ({ p: [x, y, 5], d: [0, 0, 1] })) });
let t0 = performance.now(); r = rebuild(d);
ok(near(vol(r), 8000 - 4 * (9 - Math.PI * 9 / 4) * 10, 1.5), 'vertical fillets r=3 volume ' + vol(r).toFixed(2) + ' (expected 7922.7) ' + (performance.now() - t0).toFixed(0) + 'ms ' + st(r));
// 3. puis congé du bord supérieur (chaîne tangente : rectangle arrondi)
d.features.push({ id: 'f2', type: 'fillet', kind: 'fillet', r: 2, edges: [{ p: [0, -10, 10], d: [1, 0, 0] }] });
t0 = performance.now(); r = rebuild(d);
ok(r.bodies.length === 1 && vol(r) < 7922.7 - 20 && vol(r) > 7922.7 - 120, 'top edge chain fillet volume ' + vol(r).toFixed(2) + ' ' + (performance.now() - t0).toFixed(0) + 'ms ' + st(r));
fs.writeFileSync('/tmp/fillet_box.stl', Buffer.from(toSTL([r.bodies[0].solid])));
// 4. cylindre, congé du bord supérieur
d = newDoc(); s1 = SK('s1'); addCircle(s1, 0, 0, 10);
d.features.push(s1, EX('e1', 's1'), { id: 'f1', type: 'fillet', kind: 'fillet', r: 2, edges: [{ p: [10, 0, 10], d: [0, 1, 0] }] });
r = rebuild(d);
ok(near(vol(r), Math.PI * 1000 - 51.53, 6), 'cylinder top fillet volume ' + vol(r).toFixed(2) + ' (≈3090) ' + st(r));
d.features[2].kind = 'chamfer'; d.features[2].r = 1.5;
r = rebuild(d);
ok(near(vol(r), Math.PI * 1000 - 2 * Math.PI * (10 - 0.5) * 1.125, 6), 'cylinder top chamfer volume ' + vol(r).toFixed(2) + ' ' + st(r));
fs.writeFileSync('/tmp/fillet_cyl.stl', Buffer.from(toSTL([r.bodies[0].solid])));
// 5. congé concave (forme en L)
d = newDoc(); s1 = SK('s1'); addRect(s1, 0, 0, 30, 10); addRect(s1, 0, 0, 10, 30);
d.features.push(s1, EX('e1', 's1'));
r = rebuild(d); const v0 = vol(r);
d.features.push({ id: 'f1', type: 'fillet', kind: 'fillet', r: 4, edges: [{ p: [10, 10, 5], d: [0, 0, 1] }] });
r = rebuild(d);
ok(near(vol(r) - v0, (16 - Math.PI * 4) * 10, 1), 'concave fillet adds ' + (vol(r) - v0).toFixed(2) + ' (expected 34.3) ' + st(r));
// 6. coque ouverte en haut
d = newDoc(); s1 = SK('s1'); addRect(s1, -20, -10, 20, 10);
d.features.push(s1, EX('e1', 's1'), { id: 'sh', type: 'shell', t: 2, faces: [{ p: [0, 0, 10], n: [0, 0, 1] }] });
t0 = performance.now(); r = rebuild(d);
ok(near(vol(r), 8000 - 36 * 16 * 8, 2), 'shell open top volume ' + vol(r).toFixed(2) + ' (3392) ' + (performance.now() - t0).toFixed(0) + 'ms ' + st(r));
// coque d'un corps avec congés
d.features.splice(2, 0, { id: 'f1', type: 'fillet', kind: 'fillet', r: 4, edges: [[-20, -10], [20, -10], [20, 10], [-20, 10]].map(([x, y]) => ({ p: [x, y, 5], d: [0, 0, 1] })) });
t0 = performance.now(); r = rebuild(d);
ok(r.bodies.length === 1 && vol(r) > 1500 && vol(r) < 3392, 'shell of filleted box ' + vol(r).toFixed(1) + ' ' + (performance.now() - t0).toFixed(0) + 'ms ' + st(r));
// 7. miroir / réseau / nouveaux corps / déplacement
d = newDoc(); s1 = SK('s1'); addRect(s1, 10, 0, 20, 10);
d.features.push(s1, EX('e1', 's1'));
d.features.push({ id: 'm1', type: 'mirror', src: { body: 'e1' }, plane: { o: [0, 0, 0], n: [1, 0, 0] }, mode: 'join' });
r = rebuild(d);
let bb = r.bodies[0].solid.boundingBox();
ok(near(vol(r), 2000, 1e-3) && near(bb.min[0], -20, 1e-6), 'mirror join -> 2000, xmin -20');
d.features.push({ id: 'p1', type: 'pattern', kind: 'lin', src: { body: 'e1' }, n: 3, d: 50, dir: 'y', mode: 'new' });
r = rebuild(d);
ok(r.bodies.length === 3 && r.bodies.every((b) => near(b.solid.volume(), 2000, 1e-3)), 'linear pattern as new bodies: ' + r.bodies.length + ' bodies');
// réseau circulaire d'une fonction (trou)
d = newDoc(); s1 = SK('s1'); addCircle(s1, 0, 0, 30);
const s2 = SK('s2'); addCircle(s2, 22, 0, 3);
d.features.push(s1, EX('e1', 's1', { dist: 5 }), s2, EX('e2', 's2', { mode: 'cut', through: true }), { id: 'p1', type: 'pattern', kind: 'circ', src: { feat: 'e2' }, n: 6, angle: 360, axis: 'z' });
r = rebuild(d);
ok(near(vol(r), Math.PI * 900 * 5 - 6 * Math.PI * 9 * 5, 15), 'circular pattern of hole: 6 holes volume ' + vol(r).toFixed(1) + ' ' + st(r));
// déplacement : poser à plat (face latérale vers le bas) + copie
d = newDoc(); s1 = SK('s1'); addRect(s1, 0, 0, 40, 20);
d.features.push(s1, EX('e1', 's1', { dist: 5 }), { id: 'mv', type: 'move', body: 'e1', face: { p: [0, 10, 2.5], n: [-1, 0, 0] }, drop: true, copy: true, tx: 60 });
r = rebuild(d);
bb = r.bodies[1] && r.bodies[1].solid.boundingBox();
ok(r.bodies.length === 2 && bb && near(bb.min[2], 0, 1e-6) && near(bb.max[2] - bb.min[2], 40, 1e-4), 'move: lay flat on side face + copy, height ' + (bb && (bb.max[2] - bb.min[2]).toFixed(3)));
// 8. révolution autour d'une ligne de l'esquisse
d = newDoc(); s1 = SK('s1', basePlane('xz')); ensure(s1);
addRect(s1, 10, 0, 14, 20);
const a = addPt(s1, 0, -5), b = addPt(s1, 0, 30); const ax = addLine(s1, a, b, { cons: true });
d.features.push(s1, { id: 'r1', type: 'extrude', kind: 'revolve', sketch: 's1', mode: 'join', angle: 360, axis: ax });
r = rebuild(d);
ok(near(vol(r), Math.PI * (196 - 100) * 20, 40), 'revolve around sketch line: tube volume ' + vol(r).toFixed(1) + ' ' + st(r));
// 9. tirer une face : esquisse sur la face du dessus puis enfoncer de 3 mm
d = newDoc(); s1 = SK('s1'); addRect(s1, -20, -10, 20, 10);
d.features.push(s1, EX('e1', 's1'));
r = rebuild(d);
const fl = faceLoops(r.bodies[0].solid, { p: [0, 0, 10], n: [0, 0, 1] });
const s3 = SK('s3', fl.pl); s3.ents.push(...fl.loops.map((l, i) => ({ id: 'cv' + i, t: 'curve', pts: l, closed: true })));
d.features.push(s3, { id: 'pp', type: 'extrude', kind: 'extrude', sketch: 's3', mode: 'auto', dist: -3 });
r = rebuild(d);
ok(near(vol(r), 8000 - 2400, 1e-3), 'press-pull -3 on top face -> ' + vol(r).toFixed(1));
d.features[3].dist = 4; r = rebuild(d);
ok(near(vol(r), 8000 + 3200, 1e-3), 'press-pull +4 on top face -> ' + vol(r).toFixed(1));
// 10. 3MF
d = newDoc(); s1 = SK('s1'); addRect(s1, 0, 0, 30, 20); const s4 = SK('s4'); addCircle(s4, 15, 10, 6);
d.features.push(s1, EX('e1', 's1'), s4, EX('e2', 's4', { mode: 'new', dist: 25 }));
d.bodies = { e2: { name: 'Pion & co' } };
r = rebuild(d);
const z = to3MF(r.bodies.map((b) => ({ name: b.name, solid: b.solid, color: b.color })), { arrange: true });
fs.writeFileSync('/tmp/test.3mf', Buffer.from(z));
ok(r.bodies.length === 2 && z.length > 500, '3MF with 2 objects, ' + z.length + ' bytes');
// 11. cache : ajouter une fonction après une coque coûteuse
{
  const { clearCache } = await import('../src/geom.js');
  clearCache();
  const d = newDoc(); const s1 = SK('s1'); addRect(s1, -20, -10, 20, 10);
  d.features.push(s1, EX('e1', 's1'), { id: 'f1', type: 'fillet', kind: 'fillet', r: 4, edges: [[-20, -10], [20, -10], [20, 10], [-20, 10]].map(([x, y]) => ({ p: [x, y, 5], d: [0, 0, 1] })) }, { id: 'sh', type: 'shell', t: 2, faces: [{ p: [0, 0, 10], n: [0, 0, 1] }] });
  let t0 = performance.now(); let r = rebuild(d); const t1 = performance.now() - t0; const v1 = vol(r); r.dispose();
  const s5 = SK('s5'); addCircle(s5, 0, 0, 3);
  d.features.push(s5, EX('e5', 's5', { mode: 'cut', through: true }));
  t0 = performance.now(); r = rebuild(d); const t2 = performance.now() - t0;
  ok(t2 < t1 / 5 && vol(r) < v1, 'cache: first ' + t1.toFixed(0) + 'ms, after adding a cut ' + t2.toFixed(0) + 'ms');
  r.dispose();
  t0 = performance.now(); r = rebuild(d, { stopBefore: 's5' }); ok(performance.now() - t0 < 30 && near(vol(r), v1, 1e-6), 'cache: stopBefore reuse ' + (performance.now() - t0).toFixed(0) + 'ms');
}
// 12. exemple
{
  const { exampleDoc } = await import('../src/example.js');
  const { solveSketch } = await import('../src/sketch/solver.js');
  const d = exampleDoc();
  const s = solveSketch(d.features[0], { largeur: 60, profondeur: 40, epaisseur: 5, trou: 4.2, marge: 6 }, { dof: true });
  const r = rebuild(d);
  const bb = r.bodies[0] && r.bodies[0].solid.boundingBox();
  ok(s.ok && s.free.size === 0 && bb && Math.abs(bb.max[0] - bb.min[0] - 60) < 1e-6, 'example: fully constrained, 60 wide, vol ' + vol(r).toFixed(1) + ' free=' + s.free.size);
  d.params[0].value = '80';
  const r2 = rebuild(d); const bb2 = r2.bodies[0].solid.boundingBox();
  ok(Math.abs(bb2.max[0] - bb2.min[0] - 80) < 1e-6, 'example: largeur=80 -> width ' + (bb2.max[0] - bb2.min[0]).toFixed(3));
}
