import { initGeom } from '../src/geom.js';
import { buildGen, GENS, genDefaults } from '../src/gens.js';
import { toSTL } from '../src/export.js';
import fs from 'fs';
await initGeom();
const ok = (c, m) => console.log((c ? 'OK   ' : 'FAIL ') + m);
const info = (s) => { const bb = s.boundingBox(); return { vol: s.volume(), size: [0, 1, 2].map((i) => +(bb.max[i] - bb.min[i]).toFixed(1)), minz: +bb.min[2].toFixed(2), genus: s.genus(), st: s.status() }; };
const NEW = ['bin', 'drawer', 'vase', 'sign', 'stand', 'honey', 'hook', 'clip', 'knob', 'spring', 'pipe', 'dice', 'tolerance'];
const run = (k, p, label) => {
  const t0 = performance.now();
  try {
    const parts = buildGen(k, { ...genDefaults(k), ...p }, {});
    const ii = parts.map(([n, s]) => { const i = info(s); return n + ' ' + JSON.stringify(i.size) + ' vol=' + i.vol.toFixed(0) + ' g=' + i.genus + ' z0=' + i.minz + (i.st !== 'NoError' ? ' ST=' + i.st : ''); });
    const good = parts.every(([, s]) => s.volume() > 0 && !s.isEmpty() && s.status() === 'NoError' && Math.abs(s.boundingBox().min[2]) < 0.05);
    ok(good, (label || k) + ': ' + ii.join(' | ') + ' ' + (performance.now() - t0).toFixed(0) + 'ms');
    if (!label) for (const [n, s] of parts) fs.writeFileSync('/tmp/gen_' + k + '_' + n.replace(/\W+/g, '_') + '.stl', Buffer.from(toSTL([s])));
    parts.forEach(([, s]) => s.delete());
  } catch (e) { ok(false, (label || k) + ' threw ' + e.message + '\n' + e.stack.split('\n').slice(1, 3).join('\n')); }
};
for (const k of NEW) run(k, {});
const V = [
  ['bin', { stack: 'no', nx: 1, ny: 1 }], ['bin', { div: 50, nx: 4, ny: 3 }], ['drawer', { n: 1, handle: 'notch', orient: 'use' }], ['drawer', { n: 3, handle: 'none' }],
  ['vase', { shape: 'round', twist: 0, R2: 30 }], ['vase', { shape: 'poly', n: 6, twist: -60, wall: 0 }], ['vase', { shape: 'flower', n: 6, drain: 6 }],
  ['sign', { style: 'engraved', hole: 'two' }], ['sign', { style: 'cut', font: 'stencil', text: 'ABC' }], ['sign', { color: 'two', text: 'Salut|Cyril', hole: 'none' }],
  ['stand', { cable: 'no', angle: 75 }], ['honey', { shape: 'round', L: 90 }], ['honey', { holes: 4 }], ['hook', { holes: 1, cs: 'no' }], ['hook', { holes: 0 }],
  ['clip', { mount: 'flat', n: 1 }], ['clip', { mount: 'desk', n: 3 }], ['knob', { grip: 'knurl', shaft: 'hex', ds: 4 }], ['knob', { grip: 'wing', shaft: 'round' }], ['knob', { grip: 'smooth', shaft: 'none', ptr: 'no', c: 0 }],
  ['spring', { ends: 'open' }], ['spring', { turns: 10, d: 1.6 }],
  ['pipe', { type: 'straight' }], ['pipe', { type: 'reduc', d1: 25, d2: 16 }], ['pipe', { type: 'elbow' }], ['pipe', { type: 'cross', fit: 'into', barb: 'yes' }], ['pipe', { type: 'straight', fit: 'into', barb: 'yes' }], ['pipe', { type: 'reduc', fit: 'into', d1: 20, d2: 12 }],
  ['dice', { style: 'num' }], ['dice', { round: 0 }], ['tolerance', { gaps: '0.15;0,25' }],
];
for (const [k, p] of V) run(k, p, k + ' ' + JSON.stringify(p));
// erreurs attendues
for (const [k, p] of [['spring', { turns: 40 }], ['sign', { text: '   ' }], ['tolerance', { gaps: 'abc' }], ['vase', { wall: 40 }]]) {
  try { buildGen(k, { ...genDefaults(k), ...p }, {}); ok(false, k + ' devait échouer'); } catch (e) { ok(true, k + ' refuse : ' + e.message); }
}
