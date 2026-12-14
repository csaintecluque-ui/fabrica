import { initKernel } from '../src/kernel.js';
import { solveSketch, applySolution } from '../src/sketch/solver.js';
import { evalSketch, sketchProfile } from '../src/sketch/model.js';
import { addRect, addCircle, addCon, addPt, addLine, ensure } from '../src/sketch/build.js';
import { filletCorner, trimAt, mirrorEnts, deleteIds } from '../src/sketch/edit.js';
await initKernel();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const solve = (sk, sc = {}) => { const s = solveSketch(sk, sc, { dof: true }); applySolution(sk, s); return s; };
// rectangle centré coté par paramètres, 4 congés, puis changement de paramètre
let sk = ensure({ shapes: [] });
const r = addRect(sk, -30, -20, 30, 20, { w: 'largeur', h: 'profondeur', center: true });
addCon(sk, { t: 'coin', a: r.c, b: 'O' });
let s = solve(sk, { largeur: 60, profondeur: 40 });
ok(s.ok && s.free.size === 0, 'centered rect fully constrained');
for (const p of r.p) filletCorner(sk, p, 4);
s = solve(sk, { largeur: 60, profondeur: 40 });
let cs = sketchProfile(sk, { largeur: 60, profondeur: 40 }, null);
ok(s.ok && Math.abs(cs.area() - (2400 - 16 * (4 - Math.PI))) < 0.2, 'rounded rect area ' + cs.area().toFixed(2) + ' free=' + s.free.size);
s = solve(sk, { largeur: 80, profondeur: 40 });
cs = sketchProfile(sk, { largeur: 80, profondeur: 40 }, null);
ok(s.ok && Math.abs(cs.area() - (3200 - 16 * (4 - Math.PI))) < 0.2, 'param change keeps fillets: area ' + cs.area().toFixed(2));
// ajuster : deux rectangles qui se chevauchent -> couper un morceau
sk = ensure({ shapes: [] });
addRect(sk, 0, 0, 20, 20, { dims: false }); const r2 = addRect(sk, 10, 10, 30, 30, { dims: false });
solve(sk);
let ev = evalSketch(sk, {});
const before = ev.regions.length;
ok(trimAt(sk, r2.l[0], [12, 10], ev.curves), 'trim line inside other rect');
s = solve(sk);
ev = evalSketch(sk, {});
ok(s.ok && ev.regions.length === 2 && before === 3, 'after trim: regions ' + before + ' -> ' + ev.regions.length);
// cercle ajusté -> arc
sk = ensure({ shapes: [] });
addRect(sk, 0, 0, 20, 10, { dims: false }); const c = addCircle(sk, 20, 5, 4);
solve(sk); ev = evalSketch(sk, {});
trimAt(sk, c.id, [16, 5], ev.curves);
s = solve(sk); ev = evalSketch(sk, {});
const arc = sk.ents.find((e) => e.id === c.id);
ok(arc.t === 'arc' && s.ok && ev.regions.length >= 1, 'circle trimmed to arc, regions ' + ev.regions.length);
// symétrie autour de l'axe Y, contrainte
sk = ensure({ shapes: [] });
const a = addPt(sk, 5, 0), b = addPt(sk, 15, 8), L = addLine(sk, a, b);
solve(sk);
const made = mirrorEnts(sk, [L], 'AY');
s = solve(sk);
const ml = sk.ents.find((e) => e.id === made[0]);
const pa = sk.ents.find((e) => e.id === ml.a);
ok(s.ok && Math.abs(pa.x + 5) < 1e-6, 'mirror about Y: x=' + pa.x.toFixed(3));
sk.ents.find((e) => e.id === a).x = 7; { const q = solveSketch(sk, {}, { drag: [a] }); applySolution(sk, q); }
{ const xm = sk.ents.find((e) => e.id === ml.a).x, xo = sk.ents.find((e) => e.id === a).x; ok(Math.abs(xm + xo) < 1e-6 && xo > 6, 'mirror follows original (orig ' + xo.toFixed(3) + ', mirror ' + xm.toFixed(3) + ')'); }
deleteIds(sk, [L]);
ok(sk.ents.filter((e) => e.t === 'line').length === 1, 'delete original keeps mirrored copy');
