import { initKernel, M } from '../src/kernel.js';
import { evalSketch, computeRegions, sketchProfile, resolveSelection, selItem, chosenRegions, defaultRegions } from '../src/sketch/model.js';
await initKernel();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const rect = (p, x0, y0, x1, y1) => {
  const e = [{ id: p + 'a', t: 'pt', x: x0, y: y0 }, { id: p + 'b', t: 'pt', x: x1, y: y0 }, { id: p + 'c', t: 'pt', x: x1, y: y1 }, { id: p + 'd', t: 'pt', x: x0, y: y1 }];
  e.push({ id: p + '1', t: 'line', a: p + 'a', b: p + 'b' }, { id: p + '2', t: 'line', a: p + 'b', b: p + 'c' }, { id: p + '3', t: 'line', a: p + 'c', b: p + 'd' }, { id: p + '4', t: 'line', a: p + 'd', b: p + 'a' });
  return e;
};
const csArea = (cs) => (cs ? cs.area() : 0);
// 1. rectangle + cercle intérieur -> trou par défaut
let sk = { ents: [...rect('r', 0, 0, 40, 20), { id: 'k', t: 'pt', x: 20, y: 10 }, { id: 'C', t: 'circle', c: 'k', r: 5 }], cons: [] };
let ev = evalSketch(sk, {});
ok(ev.regions.length === 2, 'rect+circle: 2 regions (' + ev.regions.length + ')');
let cs = sketchProfile(sk, {}, null);
ok(Math.abs(csArea(cs) - (800 - Math.PI * 25)) < 0.5, 'default = plate with hole, area ' + csArea(cs).toFixed(2));
// sélection explicite : seulement le disque
const disk = ev.regions.find((r) => r.depth === 1);
cs = sketchProfile(sk, {}, [selItem(disk)]);
ok(Math.abs(csArea(cs) - Math.PI * 25) < 0.5, 'explicit disk selection area ' + csArea(cs).toFixed(2));
// sélection persistante après déplacement du cercle
sk.ents.find((e) => e.id === 'k').x = 28;
cs = sketchProfile(sk, {}, [selItem(disk)]);
ok(Math.abs(csArea(cs) - Math.PI * 25) < 0.5, 'selection survives moving circle');
// 2. deux rectangles qui se chevauchent -> union par défaut
sk = { ents: [...rect('a', 0, 0, 20, 20), ...rect('b', 10, 10, 30, 30)], cons: [] };
ev = evalSketch(sk, {});
ok(ev.regions.length === 3, 'overlapping rects: 3 regions');
ok(Math.abs(csArea(sketchProfile(sk, {}, null)) - 700) < 1e-6, 'default union area 700');
// 3. rectangle coupé par une ligne qui dépasse (pendante)
sk = { ents: [...rect('a', 0, 0, 20, 10), { id: 'p', t: 'pt', x: 8, y: -5 }, { id: 'q', t: 'pt', x: 12, y: 15 }, { id: 'L', t: 'line', a: 'p', b: 'q' }], cons: [] };
ev = evalSketch(sk, {});
ok(ev.regions.length === 2 && Math.abs(ev.regions[0].area + ev.regions[1].area - 200) < 1e-6, 'rect split by crossing line: 2 regions, total 200');
// 4. triangle en lignes + arc tangent (forme ouverte non fermée -> aucune zone)
sk = { ents: [{ id: 'a', t: 'pt', x: 0, y: 0 }, { id: 'b', t: 'pt', x: 10, y: 0 }, { id: 'c', t: 'pt', x: 5, y: 8 }, { id: 'L1', t: 'line', a: 'a', b: 'b' }, { id: 'L2', t: 'line', a: 'b', b: 'c' }], cons: [] };
ok(evalSketch(sk, {}).regions.length === 0, 'open chain: no region');
sk.ents.push({ id: 'L3', t: 'line', a: 'c', b: 'a' });
ok(Math.abs(evalSketch(sk, {}).regions[0].area - 40) < 1e-9, 'closed triangle area 40');
// 5. fente : 2 lignes + 2 arcs
sk = { ents: [
  { id: 'c1', t: 'pt', x: 0, y: 0 }, { id: 'c2', t: 'pt', x: 20, y: 0 },
  { id: 'p1', t: 'pt', x: 0, y: -4 }, { id: 'p2', t: 'pt', x: 20, y: -4 }, { id: 'p3', t: 'pt', x: 20, y: 4 }, { id: 'p4', t: 'pt', x: 0, y: 4 },
  { id: 'L1', t: 'line', a: 'p1', b: 'p2' }, { id: 'A1', t: 'arc', c: 'c2', a: 'p2', b: 'p3' }, { id: 'L2', t: 'line', a: 'p3', b: 'p4' }, { id: 'A2', t: 'arc', c: 'c1', a: 'p4', b: 'p1' },
], cons: [] };
ev = evalSketch(sk, {});
ok(ev.regions.length === 1 && Math.abs(ev.regions[0].area - (160 + Math.PI * 16)) < 0.3, 'slot from lines+arcs area ' + ev.regions[0]?.area.toFixed(2));
// 6. texte dans une plaque
sk = { ents: [...rect('r', -40, -10, 40, 15), { id: 'tp', t: 'pt', x: 0, y: 0 }, { id: 'T', t: 'text', p: 'tp', str: 'Bôa', size: 10, font: 'sans', align: 'center' }], cons: [] };
let t0 = performance.now();
ev = evalSketch(sk, {});
const regs = ev.regions;
console.log('     text regions', regs.length, 'depths', [...new Set(regs.map((r) => r.depth))], (performance.now() - t0).toFixed(0) + 'ms');
cs = sketchProfile(sk, {}, null);
ok(cs && cs.area() < 80 * 25 && cs.area() > 80 * 25 - 400, 'plate with engraved text area ' + cs.area().toFixed(1));
const glyphs = regs.filter((r) => r.depth === 1).map(selItem);
cs = sketchProfile(sk, {}, glyphs);
ok(cs && cs.area() > 50 && cs.area() < 400, 'text-only selection area ' + cs.area().toFixed(1));
// 7. décalage d'un rectangle (jeu)
sk = { ents: [...rect('r', 0, 0, 20, 10), { id: 'O1', t: 'offset', src: ['r1', 'r2', 'r3', 'r4'], d: 'jeu' }], cons: [] };
ev = evalSketch(sk, { jeu: 2 });
const offc = ev.curves.filter((c) => c.id === 'O1');
ok(offc.length === 1 && Math.abs(Math.abs(offc[0].pts.reduce((s, a, i, P) => s + a[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * a[1], 0) / 2) - 24 * 14) < 1e-6, 'offset rect +2 -> 24x14 (miter)');
ok(ev.regions.length === 2, 'offset makes ring + inner: ' + ev.regions.length);
// 8. ancienne esquisse (formes v1)
sk = { shapes: [{ id: 'h1', t: 'rect', cx: 0, cy: 0, w: 60, h: 40, r: 5, rot: 0 }, { id: 'h2', t: 'circle', cx: 0, cy: 0, d: 10, sub: true }] };
const ch = chosenRegions(sk, {}, null);
ok(ch.regs.length === 2 && ch.idx.length === 1, 'legacy sketch: classic default selection');
// 9. performance : beaucoup de cercles
sk = { ents: [...rect('r', 0, 0, 200, 200)], cons: [] };
for (let i = 0; i < 100; i++) { sk.ents.push({ id: 'k' + i, t: 'pt', x: 10 + (i % 10) * 19, y: 10 + Math.floor(i / 10) * 19 }, { id: 'C' + i, t: 'circle', c: 'k' + i, r: 6 + (i % 3) * 2 }); }
t0 = performance.now(); ev = evalSketch(sk, {}, { nocache: true }); const n = ev.regions.length;
console.log('     100 circles: regions', n, (performance.now() - t0).toFixed(0) + 'ms');
