import { initGeom, rebuild, newDoc, basePlane, clearCache } from '../src/geom.js';
import { buildGen, GENS, genDefaults } from '../src/gens.js';
import { parseSTL, parse3MF, packMesh, meshToManifold } from '../src/importers.js';
import { to3MF, toSTL } from '../src/export.js';
import { ensure, addRect, addCircle, addPt, addLine, addArc } from '../src/sketch/build.js';
import { M } from '../src/kernel.js';
import fs from 'fs';
await initGeom();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const info = (s) => { const bb = s.boundingBox(); return { vol: s.volume(), size: [0, 1, 2].map((i) => +(bb.max[i] - bb.min[i]).toFixed(2)), genus: s.genus(), st: s.status() }; };
// 1. assistants avec valeurs par défaut
for (const k of Object.keys(GENS)) {
  const t0 = performance.now();
  try {
    const parts = buildGen(k, genDefaults(k), {});
    const ii = parts.map(([n, s]) => n + ' ' + JSON.stringify(info(s).size) + ' vol=' + info(s).vol.toFixed(0) + ' g=' + info(s).genus);
    ok(parts.every(([, s]) => s.volume() > 0 && !s.isEmpty()), k + ': ' + ii.join(' | ') + ' ' + (performance.now() - t0).toFixed(0) + 'ms');
    for (const [n, s] of parts) fs.writeFileSync('/tmp/gen_' + k + '_' + n.replace(/\W+/g, '_') + '.stl', Buffer.from(toSTL([s])));
    parts.forEach(([, s]) => s.delete());
  } catch (e) { ok(false, k + ' threw ' + e.message); }
}
// variantes
for (const [k, p] of [['box', { lid: 'slide' }], ['box', { lid: 'none', r: 0 }], ['screw', { d: 3, len: 10, head: 'cyl' }], ['screw', { d: 12, head: 'none', len: 30 }], ['gear', { z: 15, z2: 9 }], ['spacer', { shape: 'hex', n: 6 }], ['bracket', { holes: 2, gusset: 'no' }], ['hinge', { n: 3, holes: 0 }]]) {
  try { const parts = buildGen(k, { ...genDefaults(k), ...p }, {}); ok(parts.every(([, s]) => s.volume() > 0), k + ' ' + JSON.stringify(p) + ' -> ' + parts.map(([n, s]) => n + ' g=' + s.genus()).join(', ')); parts.forEach(([, s]) => s.delete()); } catch (e) { ok(false, k + ' ' + JSON.stringify(p) + ' threw ' + e.message); }
}
// vis + écrou : l'écrou ne doit pas toucher la vis vissée (jeu)
{
  const parts = buildGen('screw', { ...genDefaults('screw'), head: 'none', len: 20 }, {});
  const [, screw] = parts[0], [, nut] = parts[1];
  const bb = nut.boundingBox();
  const nutOn = nut.translate([-(bb.min[0] + bb.max[0]) / 2, 0, 7.5]);
  const inter = screw.intersect(nutOn);
  ok(inter.volume() < 0.5, 'screw/nut clearance: overlap volume ' + inter.volume().toFixed(3));
  // rotation de l'écrou d'un demi-tour doit monter de P/2 sans collision
  const nut2 = nutOn.rotate([0, 0, 180]).translate([0, 0, 0.625]);
  ok(screw.intersect(nut2).volume() < 0.5, 'screw/nut half turn overlap ' + screw.intersect(nut2).volume().toFixed(3));
}
// boîte : le couvercle emboîtable entre dans la boîte
{
  const p = genDefaults('box');
  const [[, b], [, lid]] = buildGen('box', p, {});
  const lb = lid.boundingBox();
  const placed = lid.translate([-(lb.min[0] + lb.max[0]) / 2, -(lb.min[1] + lb.max[1]) / 2, 0]).mirror([0, 0, 1]).translate([0, 0, p.H + p.lidT]);
  ok(b.intersect(placed).volume() < 0.01, 'snap lid fits the box (overlap ' + b.intersect(placed).volume().toFixed(4) + ')');
}
// charnière : deux composantes séparées (imprimée montée)
{ const [[, h]] = buildGen('hinge', genDefaults('hinge'), {}); ok(h.decompose().length === 2, 'hinge has 2 separate parts: ' + h.decompose().length); }
// 2. import STL / 3MF
{
  const s = M.Manifold.sphere(10, 32);
  const stl = toSTL([s]);
  const [m] = parseSTL(stl);
  const mm = meshToManifold(m.verts, m.tris);
  ok(Math.abs(mm.volume() - s.volume()) < 1e-2, 'STL binary roundtrip vol ' + mm.volume().toFixed(2));
  // STL texte
  const mesh = s.getMesh(); let txt = 'solid t\n';
  for (let t = 0; t < mesh.triVerts.length; t += 3) { txt += 'facet normal 0 0 0\nouter loop\n'; for (let k = 0; k < 3; k++) { const i = mesh.triVerts[t + k] * mesh.numProp; txt += `vertex ${mesh.vertProperties[i]} ${mesh.vertProperties[i + 1]} ${mesh.vertProperties[i + 2]}\n`; } txt += 'endloop\nendfacet\n'; }
  txt += 'endsolid t\n';
  const [m2] = parseSTL(new TextEncoder().encode(txt).buffer);
  ok(Math.abs(meshToManifold(m2.verts, m2.tris).volume() - s.volume()) < 1e-2, 'STL ascii roundtrip');
  const z = to3MF([{ name: 'Boule', solid: s }, { name: 'Cube', solid: M.Manifold.cube([10, 10, 10]) }], { arrange: true });
  const objs = parse3MF(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength));
  ok(objs.length === 2 && objs[0].name === 'Boule', '3MF roundtrip: ' + objs.map((o) => o.name + ':' + o.tris.length / 3).join(', '));
  // maillage troué
  try { meshToManifold(m.verts, m.tris.slice(0, m.tris.length - 3)); ok(false, 'open mesh should throw'); } catch (e) { ok(/fermé/.test(e.message), 'open mesh rejected: ' + e.message.slice(0, 60)); }
  // dans le document : import + perçage
  const d = newDoc();
  d.features.push({ id: 'im', type: 'import', label: 'Boule', mesh: packMesh(m.verts, m.tris), scale: 150, center: true });
  const sk = ensure({ id: 's1', type: 'sketch', name: 'S', plane: basePlane('xy'), shapes: [] }); addCircle(sk, 0, 0, 3);
  d.features.push(sk, { id: 'c1', type: 'extrude', kind: 'extrude', sketch: 's1', mode: 'cut', through: true, dist: 10, body: 'im' });
  const r = rebuild(d);
  console.log('     import dbg', r.bodies.length, r.bodies[0] && r.bodies[0].name, r.bodies[0] && JSON.stringify(r.bodies[0].solid.boundingBox()));
  ok(r.bodies.length === 1 && r.bodies[0].name === 'Boule' && r.bodies[0].solid.genus() === 1 && Math.abs(r.bodies[0].solid.boundingBox().max[0] - 15) < 0.05, 'import scaled 150%, centered, drilled: genus ' + r.bodies[0].solid.genus() + ' ' + JSON.stringify(r.status));
}
// 3. lissage carré -> cercle, balayage, adoucir
{
  clearCache();
  const d = newDoc();
  const s1 = ensure({ id: 's1', type: 'sketch', name: 'Bas', plane: basePlane('xy'), shapes: [] }); addRect(s1, -10, -10, 10, 10);
  const s2 = ensure({ id: 's2', type: 'sketch', name: 'Haut', plane: { ...basePlane('xy'), o: [0, 0, 30] }, shapes: [] }); addCircle(s2, 0, 0, 6);
  const s3 = ensure({ id: 's3', type: 'sketch', name: 'Milieu', plane: { ...basePlane('xy'), o: [0, 0, 15] }, shapes: [] }); addCircle(s3, 0, 0, 12);
  d.features.push(s1, s2, { id: 'lo', type: 'loft', sketches: ['s1', 's2'], mode: 'new' });
  let r = rebuild(d);
  const i1 = r.bodies[0] && info(r.bodies[0].solid);
  ok(i1 && Math.abs(i1.size[2] - 30) < 1e-4 && i1.vol > 113 * 30 && i1.vol < 400 * 30, 'loft square->circle ' + JSON.stringify(i1) + JSON.stringify(r.status));
  d.features = [s1, s3, s2, { id: 'lo', type: 'loft', sketches: ['s1', 's3', 's2'], mode: 'new', smooth: true }];
  r = rebuild(d);
  ok(r.bodies[0] && r.bodies[0].solid.status() === 'NoError' && info(r.bodies[0].solid).size[0] > 23, 'smooth loft through 3 sections, width ' + (r.bodies[0] && info(r.bodies[0].solid).size[0]) + JSON.stringify(r.status));
  // balayage : cercle (plan de côté) le long d'un arc + ligne (plateau)
  const pth = ensure({ id: 'p', type: 'sketch', name: 'Chemin', plane: basePlane('xy'), shapes: [] });
  const a = addPt(pth, 0, 0), b = addPt(pth, 30, 0), c = addPt(pth, 30, 20), e = addPt(pth, 50, 20);
  addLine(pth, a, b); addArc(pth, c, b, e); 
  const prf = ensure({ id: 'q', type: 'sketch', name: 'Profil', plane: basePlane('yz'), shapes: [] }); addCircle(prf, 0, 0, 3);
  d.features = [pth, prf, { id: 'sw', type: 'sweep', profile: 'q', path: 'p', mode: 'new' }];
  r = rebuild(d);
  const ipath = 30 + Math.PI * 20 / 2;
  ok(r.bodies[0] && Math.abs(r.bodies[0].solid.volume() - Math.PI * 9 * ipath) < Math.PI * 9 * ipath * 0.03, 'sweep tube vol ' + (r.bodies[0] && r.bodies[0].solid.volume().toFixed(0)) + ' expected ' + (Math.PI * 9 * ipath).toFixed(0) + JSON.stringify(r.status));
  // chemin fermé (anneau) : cercle de rayon 20
  const ring = ensure({ id: 'r', type: 'sketch', name: 'Anneau', plane: basePlane('xy'), shapes: [] }); addCircle(ring, 0, 0, 20);
  const pr2 = ensure({ id: 'q2', type: 'sketch', name: 'Profil2', plane: basePlane('xz'), shapes: [] }); addCircle(pr2, 20, 0, 4);
  d.features = [ring, pr2, { id: 'sw', type: 'sweep', profile: 'q2', path: 'r', mode: 'new' }];
  r = rebuild(d);
  ok(r.bodies[0] && r.bodies[0].solid.genus() === 1 && Math.abs(r.bodies[0].solid.volume() - 2 * Math.PI * 20 * Math.PI * 16) < 200, 'torus sweep genus ' + (r.bodies[0] && r.bodies[0].solid.genus()) + ' vol ' + (r.bodies[0] && r.bodies[0].solid.volume().toFixed(0)) + JSON.stringify(r.status));
  // adoucir un cube
  const sc = ensure({ id: 'c', type: 'sketch', name: 'C', plane: basePlane('xy'), shapes: [] }); addRect(sc, -10, -10, 10, 10);
  d.features = [sc, { id: 'e', type: 'extrude', kind: 'extrude', sketch: 'c', mode: 'join', dist: 20 }, { id: 'sm', type: 'smooth', r: 3 }];
  const t0 = performance.now(); r = rebuild(d);
  ok(r.bodies[0] && Math.abs(r.bodies[0].solid.volume() - (8000 - (12 * 14 * (9 - Math.PI * 9 / 4) + (27 * 8 - 4 / 3 * Math.PI * 27) ))) < 40, 'round-all cube r=3 vol ' + (r.bodies[0] && r.bodies[0].solid.volume().toFixed(0)) + ' tris ' + (r.bodies[0] && r.bodies[0].solid.numTri()) + ' ' + (performance.now() - t0).toFixed(0) + 'ms ' + JSON.stringify(r.status));
  fs.writeFileSync('/tmp/smooth.stl', Buffer.from(toSTL([r.bodies[0].solid])));
}

// arrondir tout sur la plaque d'exemple (avec trous), et aussi les creux
{
  const { exampleDoc } = await import('../src/example.js');
  const d = exampleDoc();
  d.features.push({ id: 'sm', type: 'smooth', r: 1.5, inner: true });
  const t0 = performance.now(); const r = rebuild(d);
  ok(r.bodies[0] && r.bodies[0].solid.genus() === 5 && !r.status.sm && r.bodies[0].solid.volume() < 10405, 'round-all example plate (outer+inner) genus ' + (r.bodies[0] && r.bodies[0].solid.genus()) + ' ' + (performance.now() - t0).toFixed(0) + 'ms ' + JSON.stringify(r.status));
}
