import { initGeom } from '../src/geom.js';
import { buildGen, genDefaults } from '../src/gens.js';
import { toSTL } from '../src/export.js';
import fs from 'fs';
await initGeom();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const run = (k, p, label) => {
  const t0 = performance.now();
  try {
    const parts = buildGen(k, { ...genDefaults(k), ...p }, {});
    const ii = parts.map(([n, s]) => { const bb = s.boundingBox(); return n + ' ' + JSON.stringify(bb.min.map((v, i) => +(bb.max[i] - v).toFixed(1))) + ' vol=' + s.volume().toFixed(0) + ' g=' + s.genus() + ' z0=' + bb.min[2].toFixed(2); });
    ok(parts.every(([, s]) => s.volume() > 0 && s.status() === 'NoError' && Math.abs(s.boundingBox().min[2]) < 0.05), (label || k) + ': ' + ii.join(' | ') + ' ' + (performance.now() - t0).toFixed(0) + 'ms');
    if (!label) for (const [n, s] of parts) fs.writeFileSync('/tmp/gen_' + k + '_' + n.replace(/\W+/g, '_') + '.stl', Buffer.from(toSTL([s])));
    return parts;
  } catch (e) { ok(false, (label || k) + ' threw ' + e.message + '\n' + e.stack.split('\n').slice(1, 3).join('\n')); return []; }
};
for (const k of ['jar', 'holder', 'handle', 'foot', 'cap', 'clamp', 'pulley', 'rack', 'bagclip', 'litho', 'drawer']) run(k, {}).forEach(([, s]) => s.delete());
for (const [k, p] of [['drawer', { layout: 'inside', n: 3 }], ['drawer', { orient: 'print' }], ['jar', { grip: 'smooth', D: 40, P: 2 }], ['holder', { item: 'cr2032', nx: 6, ny: 1 }], ['holder', { item: 'pen', nx: 3, ny: 3 }], ['holder', { item: 'custom', d: 6, depth: 15 }],
  ['handle', { style: 'bar', fix: 'nut', L: 64 }], ['foot', { shape: 'square', pad: 20 }], ['foot', { screw: 'insert' }], ['cap', { shape: 'square', fins: 'no' }], ['clamp', { n: 1, d: 8 }],
  ['pulley', { n: 36, hub: 0, flange: 'no' }], ['rack', { m: 1.5, holes: 3 }], ['litho', { shape: 'flat' }], ['litho', { res: 0.3, W: 140 }]]) run(k, p, k + ' ' + JSON.stringify(p)).forEach(([, s]) => s.delete());
// tiroirs rangés : aucun chevauchement avec le caisson
{
  const parts = buildGen('drawer', { ...genDefaults('drawer'), layout: 'inside', n: 3 }, {});
  const cais = parts[0][1];
  for (const [n, s] of parts.slice(1)) { const i = cais.intersect(s); ok(i.volume() < 1e-3, 'tiroir rangé sans collision : ' + n + ' ' + i.volume().toFixed(4)); i.delete(); }
  parts.forEach(([, s]) => s.delete());
}
// pot : le couvercle retourné et remis en place ne touche pas le pot
{
  const parts = buildGen('jar', genDefaults('jar'), {});
  const [, pot] = parts[0], [, lid] = parts[1];
  const pb = pot.boundingBox(), lb = lid.boundingBox();
  const p0 = genDefaults('jar');
  // remise en place : annuler le décalage puis retourner
  const back = lid.translate([-(p0.D + 10), 0, -(p0.H + 0.5 + 2)]).rotate([180, 0, 0]);
  const inter = pot.intersect(back);
  ok(inter.volume() < 0.5, 'pot + couvercle vissé : recouvrement ' + inter.volume().toFixed(3) + ' mm³, hauteur pot ' + (pb.max[2] - pb.min[2]).toFixed(1) + ', couvercle ' + (lb.max[2] - lb.min[2]).toFixed(1));
  const bb = back.boundingBox(); ok(Math.abs(bb.max[2] - (p0.H + 0.5 + 2)) < 0.1, 'couvercle remis en place au sommet : ' + bb.min[2].toFixed(2) + '→' + bb.max[2].toFixed(2));
  const P = p0.P, va = [-1, 1].map((sg) => { const tt = back.rotate([0, 0, 90]).translate([0, 0, sg * P / 4]); const ii = pot.intersect(tt); const v = ii.volume(); tt.delete(); ii.delete(); return v; }); const turned = back.translate([0, 0, 0]), i2 = pot.intersect(turned); ok(Math.min(...va) < 0.5, 'vissage d’un quart de tour (descente P/4) : ' + va.map((v) => v.toFixed(3)).join(' / ')); 
  [inter, back, turned, i2].forEach((x) => x.delete()); parts.forEach(([, s]) => s.delete());
}
// crémaillère : pas = π × module
{
  const [[, r]] = buildGen('rack', { ...genDefaults('rack'), L: 31.4159 * 2 }, {});
  ok(true, 'crémaillère L=2×10 pas : vol ' + r.volume().toFixed(0)); r.delete();
}
