// Exports : STL binaire et 3MF (plusieurs objets)
import { zipSync, strToU8 } from 'fflate';

function meshOf(solid) {
  const m = solid.getMesh();
  return { vp: m.vertProperties, tv: m.triVerts, np: m.numProp };
}

export function toSTL(solids, name = 'Fabrica') {
  const meshes = solids.map(meshOf);
  const nt = meshes.reduce((s, m) => s + m.tv.length / 3, 0);
  const buf = new ArrayBuffer(84 + 50 * nt), dv = new DataView(buf);
  const hdr = ('Fabrica STL ' + name).slice(0, 79);
  for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i) & 0x7f);
  dv.setUint32(80, nt, true);
  let o = 84;
  for (const { vp, tv, np } of meshes) {
    for (let t = 0; t < tv.length / 3; t++) {
      const a = tv[3 * t] * np, b = tv[3 * t + 1] * np, c = tv[3 * t + 2] * np;
      const ax = vp[a], ay = vp[a + 1], az = vp[a + 2], bx = vp[b], by = vp[b + 1], bz = vp[b + 2], cx = vp[c], cy = vp[c + 1], cz = vp[c + 2];
      let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (const v of [nx, ny, nz, ax, ay, az, bx, by, bz, cx, cy, cz]) { dv.setFloat32(o, v, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return buf;
}

const xmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const f6 = (v) => { const s = (Math.round(v * 1e5) / 1e5).toString(); return s === '-0' ? '0' : s; };

// bodies : [{name, solid, color}] ; opts.arrange : répartir sur le plateau (posés à Z=0)
export function to3MF(bodies, opts = {}) {
  const { arrange = true, plate = { w: 230, d: 230 }, gap = 6, title = 'Fabrica' } = opts;
  // placement
  const items = bodies.map((b) => {
    const bb = b.solid.boundingBox();
    return { ...b, bb, w: bb.max[0] - bb.min[0], d: bb.max[1] - bb.min[1] };
  });
  if (arrange) {
    // rangées simples, centrées sur le plateau
    const order = items.slice().sort((a, b) => b.d - a.d);
    let x = 0, y = 0, rowH = 0, maxW = 0;
    const rows = [];
    let row = [];
    for (const it of order) {
      if (x > 0 && x + it.w > plate.w) { rows.push({ row, w: x - gap, h: rowH }); y += rowH + gap; x = 0; rowH = 0; row = []; }
      it.px = x; it.py = y; x += it.w + gap; rowH = Math.max(rowH, it.d); row.push(it);
    }
    if (row.length) rows.push({ row, w: x - gap, h: rowH });
    const totH = y + rowH;
    for (const r of rows) { maxW = Math.max(maxW, r.w); }
    for (const it of items) {
      it.tx = plate.w / 2 - maxW / 2 + it.px - it.bb.min[0];
      it.ty = plate.d / 2 - totH / 2 + it.py - it.bb.min[1];
      it.tz = -it.bb.min[2];
    }
  } else for (const it of items) { it.tx = 0; it.ty = 0; it.tz = 0; }
  let objs = '', build = '';
  items.forEach((it, i) => {
    const id = i + 2;
    const { vp, tv, np } = meshOf(it.solid);
    const nv = vp.length / np;
    const vs = new Array(nv), ts = new Array(tv.length / 3);
    for (let v = 0; v < nv; v++) vs[v] = `<vertex x="${f6(vp[v * np])}" y="${f6(vp[v * np + 1])}" z="${f6(vp[v * np + 2])}"/>`;
    for (let t = 0; t < ts.length; t++) ts[t] = `<triangle v1="${tv[3 * t]}" v2="${tv[3 * t + 1]}" v3="${tv[3 * t + 2]}"/>`;
    objs += `<object id="${id}" type="model" name="${xmlEsc(it.name)}" pid="1" pindex="${i}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>\n`;
    build += `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f6(it.tx)} ${f6(it.ty)} ${f6(it.tz)}" printable="1"/>`;
  });
  const mats = items.map((it) => `<base name="${xmlEsc(it.name)}" displaycolor="${(it.color || '#8899AA').toUpperCase()}FF"/>`).join('');
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${xmlEsc(title)}</metadata>
<metadata name="Application">Fabrica</metadata>
<resources>
<basematerials id="1">${mats}</basematerials>
${objs}</resources>
<build>${build}</build>
</model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  return zipSync(files, { level: 6 });
}
