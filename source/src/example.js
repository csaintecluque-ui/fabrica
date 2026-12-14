// Exemple : support à 4 trous, entièrement piloté par des paramètres
import { newDoc, uid, basePlane } from './geom.js';
import { ensure, addRect, addCircle, addCon, addSlot } from './sketch/build.js';
import { filletCorner } from './sketch/edit.js';
import { solveSketch, applySolution } from './sketch/solver.js';

export function exampleDoc() {
  const d = newDoc();
  d.name = 'Support 4 trous';
  d.params = [{ name: 'largeur', value: '60' }, { name: 'profondeur', value: '40' }, { name: 'epaisseur', value: '5' }, { name: 'trou', value: '4.2' }, { name: 'marge', value: '6' }];
  const sc = { largeur: 60, profondeur: 40, epaisseur: 5, trou: 4.2, marge: 6 };
  const sk = ensure({ id: uid('s'), type: 'sketch', name: 'Esquisse 1', plane: basePlane('xy'), shapes: [] });
  const solve = () => applySolution(sk, solveSketch(sk, sc));
  const r = addRect(sk, -30, -20, 30, 20, { w: 'largeur', h: 'profondeur', center: true });
  addCon(sk, { t: 'coin', a: r.c, b: 'O' });
  solve();
  for (const p of r.p) filletCorner(sk, p, 5);
  // trou 1 coté depuis le coin, les trois autres par symétrie
  const h = [[-24, -14], [24, -14], [24, 14], [-24, 14]].map(([x, y], i) => addCircle(sk, x, y, 2.1, { dims: i === 0, d: 'trou' }));
  addCon(sk, { t: 'dim', k: 'dx', a: r.p[0], b: h[0].c, val: 'marge', s: 1, off: -3 });
  addCon(sk, { t: 'dim', k: 'dy', a: r.p[0], b: h[0].c, val: 'marge', s: 1, off: -3 });
  addCon(sk, { t: 'sym', p1: h[0].c, p2: h[1].c, l: 'AY' });
  addCon(sk, { t: 'sym', p1: h[1].c, p2: h[2].c, l: 'AX' });
  addCon(sk, { t: 'sym', p1: h[0].c, p2: h[3].c, l: 'AX' });
  for (let i = 1; i < 4; i++) addCon(sk, { t: 'eq', e1: h[0].id, e2: h[i].id });
  const sl = addSlot(sk, -12, 0, 12, 0, 8);
  addCon(sk, { t: 'sym', p1: sl.c1, p2: sl.c2, l: 'AY' });
  addCon(sk, { t: 'onl', p: sl.c1, l: 'AX' });
  solve();
  d.features.push(sk, { id: uid('e'), type: 'extrude', name: 'Extrusion 1', kind: 'extrude', sketch: sk.id, regions: null, mode: 'join', dist: 'epaisseur', sym: false, rev: false, through: false, scale: 100, angle: 360 });
  d.counters = { sketch: 1, extrude: 1, revolve: 0 };
  return d;
}
