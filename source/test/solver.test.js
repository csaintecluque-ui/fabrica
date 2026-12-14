import { solveSketch, measureDim } from '../src/sketch/solver.js';
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
// rectangle de travers + H/V + cotes
const sk = { ents: [
  { id: 'p1', t: 'pt', x: 0.3, y: -0.2 }, { id: 'p2', t: 'pt', x: 41, y: 2 }, { id: 'p3', t: 'pt', x: 38, y: 21 }, { id: 'p4', t: 'pt', x: -1, y: 19 },
  { id: 'l1', t: 'line', a: 'p1', b: 'p2' }, { id: 'l2', t: 'line', a: 'p2', b: 'p3' }, { id: 'l3', t: 'line', a: 'p3', b: 'p4' }, { id: 'l4', t: 'line', a: 'p4', b: 'p1' },
], cons: [
  { id: 'c1', t: 'h', l: 'l1' }, { id: 'c2', t: 'h', l: 'l3' }, { id: 'c3', t: 'v', l: 'l2' }, { id: 'c4', t: 'v', l: 'l4' },
  { id: 'd1', t: 'dim', k: 'len', l: 'l1', val: 'largeur' }, { id: 'd2', t: 'dim', k: 'len', l: 'l2', val: '20' },
  { id: 'c5', t: 'coin', a: 'p1', b: 'O' },
] };
let t0 = performance.now();
let s = solveSketch(sk, { largeur: 50 }, { dof: true });
const P = (id) => s.pos.get(id).map((v) => +v.toFixed(6));
ok(s.ok, 'rect solve ok res=' + s.res.toExponential(1) + ' it=' + s.it + ' ' + (performance.now() - t0).toFixed(1) + 'ms');
ok(JSON.stringify([P('p1'), P('p2'), P('p3'), P('p4')]) === JSON.stringify([[0, 0], [50, 0], [50, 20], [0, 20]]), 'rect geometry ' + JSON.stringify([P('p2'), P('p3')]));
ok(s.free.size === 0, 'rect fully constrained (free=' + [...s.free] + ')');
sk.cons.pop();
s = solveSketch(sk, { largeur: 50 }, { dof: true });
ok(s.free.size === 4, 'rect without origin: 4 free points');
// conflit
sk.cons.push({ id: 'bad', t: 'dim', k: 'dist', a: 'p1', b: 'p2', val: 30 });
s = solveSketch(sk, { largeur: 50 }, {});
ok(!s.ok, 'conflict detected res=' + s.res.toFixed(3));
sk.cons.pop();
// congé : ligne + arc tangent au point partagé
const f = { ents: [
  { id: 'a', t: 'pt', x: 0, y: 0 }, { id: 'b', t: 'pt', x: 20, y: 0.5 }, { id: 'c', t: 'pt', x: 21, y: 6 }, { id: 'd', t: 'pt', x: 26, y: 5 },
  { id: 'L', t: 'line', a: 'a', b: 'b' }, { id: 'A', t: 'arc', c: 'c', a: 'b', b: 'd' },
], cons: [{ id: 'h', t: 'h', l: 'L' }, { id: 't', t: 'tan', e1: 'L', e2: 'A' }, { id: 'r', t: 'dim', k: 'rad', c: 'A', val: 5 }, { id: 'o', t: 'coin', a: 'a', b: 'O' }] };
s = solveSketch(f, {});
const c = s.pos.get('c'), b = s.pos.get('b'), d = s.pos.get('d');
ok(s.ok && Math.abs(c[0] - b[0]) < 1e-6 && Math.abs(Math.hypot(c[0] - b[0], c[1] - b[1]) - 5) < 1e-6 && Math.abs(Math.hypot(d[0] - c[0], d[1] - c[1]) - 5) < 1e-6, 'tangent arc ok c=' + c.map((v) => v.toFixed(3)));
// cercle tangent à ligne, diamètre, angle
const g = { ents: [
  { id: 'a', t: 'pt', x: 0, y: 0 }, { id: 'b', t: 'pt', x: 30, y: 2 }, { id: 'e', t: 'pt', x: 30, y: 20 }, { id: 'k', t: 'pt', x: 10, y: 9 },
  { id: 'L1', t: 'line', a: 'a', b: 'b' }, { id: 'L2', t: 'line', a: 'a', b: 'e' }, { id: 'C', t: 'circle', c: 'k', r: 4 },
], cons: [{ id: 'f', t: 'fix', p: 'a', x: 0, y: 0 }, { id: 'h', t: 'h', l: 'L1' }, { id: 'an', t: 'dim', k: 'ang', l1: 'L1', l2: 'L2', val: 30, s: 1 }, { id: 'tn', t: 'tan', e1: 'L1', e2: 'C', s: 1 }, { id: 'dd', t: 'dim', k: 'dia', c: 'C', val: '2*5' }] };
s = solveSketch(g, {});
const ang = Math.atan2(s.pos.get('e')[1], s.pos.get('e')[0]) * 180 / Math.PI;
ok(s.ok && Math.abs(ang - 30) < 1e-6 && Math.abs(s.rad.get('C') - 5) < 1e-9 && Math.abs(s.pos.get('k')[1] - 5) < 1e-6, 'angle 30 / circle tangent r=5 ky=' + s.pos.get('k')[1].toFixed(4));
ok(Math.abs(measureDim(g, { k: 'ang', l1: 'L1', l2: 'L2' }, s.pos, s.rad).v - 30) < 1e-6, 'measure angle');
// symétrie + milieu + parallèle + perpendiculaire + égal
const h = { ents: [
  { id: 'p', t: 'pt', x: -10, y: 3 }, { id: 'q', t: 'pt', x: 12, y: 5 }, { id: 'm', t: 'pt', x: 1, y: 7 },
  { id: 'r1', t: 'pt', x: 0, y: 30 }, { id: 'r2', t: 'pt', x: 20, y: 33 }, { id: 'r3', t: 'pt', x: 0, y: 40 }, { id: 'r4', t: 'pt', x: 18, y: 45 },
  { id: 'PQ', t: 'line', a: 'p', b: 'q' }, { id: 'R1', t: 'line', a: 'r1', b: 'r2' }, { id: 'R2', t: 'line', a: 'r3', b: 'r4' }, { id: 'R3', t: 'line', a: 'r1', b: 'r3' },
], cons: [{ id: 's', t: 'sym', p1: 'p', p2: 'q', l: 'AY' }, { id: 'mi', t: 'mid', p: 'm', l: 'PQ' }, { id: 'pa', t: 'par', l1: 'R1', l2: 'R2' }, { id: 'pe', t: 'perp', l1: 'R1', l2: 'R3' }, { id: 'eq', t: 'eq', e1: 'R1', e2: 'R2' }] };
s = solveSketch(h, {});
const pp = s.pos.get('p'), qq = s.pos.get('q'), mm = s.pos.get('m');
ok(s.ok && Math.abs(pp[0] + qq[0]) < 1e-6 && Math.abs(pp[1] - qq[1]) < 1e-6 && Math.abs(mm[0]) < 1e-6, 'sym about Y axis + midpoint');
// performance : 40 rectangles cotés
const big = { ents: [], cons: [] };
for (let i = 0; i < 40; i++) {
  const o = i * 12, id = (s) => s + i;
  big.ents.push({ id: id('a'), t: 'pt', x: o, y: 0.3 }, { id: id('b'), t: 'pt', x: o + 10.4, y: 0 }, { id: id('c'), t: 'pt', x: o + 10, y: 8.6 }, { id: id('d'), t: 'pt', x: o + 0.2, y: 8 });
  big.ents.push({ id: id('L1'), t: 'line', a: id('a'), b: id('b') }, { id: id('L2'), t: 'line', a: id('b'), b: id('c') }, { id: id('L3'), t: 'line', a: id('c'), b: id('d') }, { id: id('L4'), t: 'line', a: id('d'), b: id('a') });
  big.cons.push({ id: id('h1'), t: 'h', l: id('L1') }, { id: id('h2'), t: 'h', l: id('L3') }, { id: id('v1'), t: 'v', l: id('L2') }, { id: id('v2'), t: 'v', l: id('L4') }, { id: id('w'), t: 'dim', k: 'len', l: id('L1'), val: 10 }, { id: id('hh'), t: 'dim', k: 'len', l: id('L2'), val: 8 });
}
t0 = performance.now(); s = solveSketch(big, {}); ok(s.ok, '40 rects (320 vars, 240 eqs) ' + (performance.now() - t0).toFixed(0) + 'ms it=' + s.it);
t0 = performance.now(); s = solveSketch(big, {}, { dof: true }); console.log('     dof analysis ' + (performance.now() - t0).toFixed(0) + 'ms');
