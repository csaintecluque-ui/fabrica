import { initGeom, rebuild, newDoc } from '../src/geom.js';
import fs from 'fs';
await initGeom();
const shapes = JSON.parse(fs.readFileSync('/tmp/shapes.json', 'utf8'));
const doc = newDoc();
doc.features.push({ id: 's1', type: 'sketch', name: 'S', plane: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, shapes });
doc.features.push({ id: 'e1', type: 'extrude', name: 'E', kind: 'extrude', sketch: 's1', mode: 'join', dist: 5, sym: false, rev: false, through: false, scale: 100, angle: 360 });
const r = rebuild(doc);
console.log(JSON.stringify(r.status), r.solid && r.solid.volume());
// seulement le contour extérieur
doc.features[0].shapes = [shapes[0]];
const r2 = rebuild(doc);
console.log('outer only', JSON.stringify(r2.status), r2.solid && r2.solid.volume());
doc.features[0].shapes = [{ ...shapes[0], sub: false, pts: shapes[0].pts.slice().reverse() }];
const r3 = rebuild(doc);
console.log('outer reversed', JSON.stringify(r3.status), r3.solid && r3.solid.volume());
