// Import de maillages : STL (binaire / texte) et 3MF -> pièces Manifold
import { unzipSync, strFromU8 } from 'fflate';
import { M } from './kernel.js';

// ---------- encodage compact dans le document ----------
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(str) { const s = atob(str), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
export const packMesh = (verts, tris) => ({ v: b64(new Uint8Array(Float32Array.from(verts).buffer)), t: b64(new Uint8Array(Uint32Array.from(tris).buffer)) });
export function unpackMesh(f) { const v = unb64(f.v), t = unb64(f.t); return { verts: new Float32Array(v.buffer, v.byteOffset, v.byteLength / 4), tris: new Uint32Array(t.buffer, t.byteOffset, t.byteLength / 4) }; }

// fusion des sommets identiques + suppression des triangles dégénérés / en double
function weld(pos) {
  const map = new Map(), verts = [], tris = [];
  const q = (x) => Math.round(x * 1e4);
  const idx = (x, y, z) => { const k = q(x) + ',' + q(y) + ',' + q(z); let i = map.get(k); if (i == null) { i = verts.length / 3; verts.push(x, y, z); map.set(k, i); } return i; };
  const seen = new Set();
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const a = idx(pos[i], pos[i + 1], pos[i + 2]), b = idx(pos[i + 3], pos[i + 4], pos[i + 5]), c = idx(pos[i + 6], pos[i + 7], pos[i + 8]);
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join('_');
    if (seen.has(key)) continue;
    seen.add(key); tris.push(a, b, c);
  }
  return { verts, tris };
}

export function parseSTL(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const head = strFromU8(u8.subarray(0, Math.min(512, u8.length))).trim().toLowerCase();
  const isBin = buf.byteLength === 84 + n * 50 || !(head.startsWith('solid') && head.includes('facet'));
  if (isBin) {
    if (buf.byteLength < 84 + n * 50) throw new Error('Fichier STL tronqué');
    const pos = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) { const o = 84 + t * 50 + 12; for (let k = 0; k < 9; k++) pos[t * 9 + k] = dv.getFloat32(o + k * 4, true); }
    return [{ name: null, ...weld(pos) }];
  }
  const txt = strFromU8(u8), pos = [];
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  let m;
  while ((m = re.exec(txt))) pos.push(+m[1], +m[2], +m[3]);
  if (!pos.length) throw new Error('Aucun triangle dans ce fichier STL');
  return [{ name: null, ...weld(pos) }];
}

// 3MF : objets maillés, composants (y compris fichiers séparés des slicers), transformations de construction
export function parse3MF(buf) {
  const files = unzipSync(new Uint8Array(buf));
  const texts = {};
  for (const k in files) if (/\.model$/i.test(k)) texts[k.replace(/^\/+/, '')] = strFromU8(files[k]);
  const main = Object.keys(texts).find((k) => /^3D\/3dmodel\.model$/i.test(k)) || Object.keys(texts)[0];
  if (!main) throw new Error('Pas de modèle 3D dans ce fichier 3MF');
  const attr = (s, a) => { const m = new RegExp('\\s' + a + '="([^"]*)"').exec(s); return m ? m[1] : null; };
  const parseObjects = (xml) => {
    const objs = {};
    const re = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
    let m;
    while ((m = re.exec(xml))) {
      const id = attr(m[1], 'id'), body = m[2], o = { name: attr(m[1], 'name'), verts: null, tris: null, comps: [] };
      const vm = /<vertices>([\s\S]*?)<\/vertices>/.exec(body);
      if (vm) {
        const vs = [], ts = [];
        const vre = /<vertex\b([^>]*)\/?>/g; let v;
        while ((v = vre.exec(vm[1]))) vs.push(+attr(v[1], 'x'), +attr(v[1], 'y'), +attr(v[1], 'z'));
        const tm = /<triangles>([\s\S]*?)<\/triangles>/.exec(body);
        const tre = /<triangle\b([^>]*)\/?>/g; let t;
        while (tm && (t = tre.exec(tm[1]))) ts.push(+attr(t[1], 'v1'), +attr(t[1], 'v2'), +attr(t[1], 'v3'));
        o.verts = vs; o.tris = ts;
      }
      const cre = /<component\b([^>]*)\/?>/g; let c;
      while ((c = cre.exec(body))) o.comps.push({ id: attr(c[1], 'objectid'), tf: attr(c[1], 'transform'), path: attr(c[1], 'p:path') });
      objs[id] = o;
    }
    return objs;
  };
  const models = {};
  for (const k in texts) models[k] = parseObjects(texts[k]);
  const mat = (s) => { if (!s) return [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; const v = s.trim().split(/\s+/).map(Number); return v.length === 12 ? v : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; };
  const mul = (a, b) => { // applique a puis b (vecteur ligne : p' = p·A·B)
    const r = new Array(12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    for (let j = 0; j < 3; j++) r[9 + j] = a[9] * b[j] + a[10] * b[3 + j] + a[11] * b[6 + j] + b[9 + j];
    return r;
  };
  const collect = (file, id, tf, out, depth = 0) => {
    const o = models[file] && models[file][id];
    if (!o || depth > 8) return;
    if (o.verts) {
      const v = o.verts;
      for (let i = 0; i < o.tris.length; i++) { const q = o.tris[i] * 3; const x = v[q], y = v[q + 1], z = v[q + 2]; out.push(x * tf[0] + y * tf[3] + z * tf[6] + tf[9], x * tf[1] + y * tf[4] + z * tf[7] + tf[10], x * tf[2] + y * tf[5] + z * tf[8] + tf[11]); }
    }
    for (const c of o.comps) collect(c.path ? c.path.replace(/^\/+/, '') : file, c.id, mul(mat(c.tf), tf), out, depth + 1);
  };
  const xml = texts[main], out = [];
  const ire = /<item\b([^>]*)\/?>/g; let it;
  let k = 0;
  while ((it = ire.exec(xml))) {
    const id = attr(it[1], 'objectid'), pos = [];
    collect(main, id, mat(attr(it[1], 'transform')), pos);
    if (pos.length) out.push({ name: (models[main][id] && models[main][id].name) || 'Objet ' + ++k, ...weld(pos) });
  }
  if (!out.length) throw new Error('Aucun objet imprimable dans ce 3MF');
  return out;
}

// maillage -> Manifold, avec message clair si le maillage est troué
export function meshToManifold(verts, tris) {
  const mesh = new M.Mesh({ numProp: 3, vertProperties: verts instanceof Float32Array ? verts : Float32Array.from(verts), triVerts: tris instanceof Uint32Array ? tris : Uint32Array.from(tris) });
  mesh.merge();
  let m;
  try { m = new M.Manifold(mesh); } catch (e) { throw new Error('Ce maillage n’est pas un volume fermé (trous ou faces en trop). Réparez-le dans OrcaSlicer (clic droit > Réparer le modèle), exportez-le, puis réimportez-le.'); }
  const st = m.status();
  if (st !== 'NoError' && st !== 0) { m.delete(); throw new Error('Ce maillage n’est pas un volume fermé (trous ou faces en trop). Réparez-le dans OrcaSlicer (clic droit > Réparer le modèle), exportez-le, puis réimportez-le.'); }
  if (m.isEmpty()) { m.delete(); throw new Error('Maillage vide ou non fermé'); }
  return m;
}
