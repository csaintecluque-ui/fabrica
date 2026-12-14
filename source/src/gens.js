// Assistants : pièces paramétriques prêtes à imprimer
import { M } from './kernel.js';
import { N } from './expr.js';

// ---------- outils ----------
function arena() {
  const list = [];
  const T = (o) => { if (o) list.push(o); return o; };
  const keep = (o) => { const i = list.indexOf(o); if (i >= 0) list.splice(i, 1); return o; };
  const free = () => { for (const o of list) { try { o.delete(); } catch (e) { /* */ } } list.length = 0; };
  return { T, keep, free };
}
const rrect = (T, w, h, r) => {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  if (r <= 0.01) return T(M.CrossSection.square([w, h], true));
  return T(T(M.CrossSection.square([w - 2 * r, h - 2 * r], true)).offset(r, 'Round', 2, 64));
};
const box = (T, x0, x1, y0, y1, z0, z1) => T(M.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]));
const cylZ = (T, r, h, z0 = 0, segs = 96, r2) => T(M.Manifold.cylinder(h, r, r2 ?? r, segs).translate([0, 0, z0]));
const hexCS = (T, s) => T(M.CrossSection.circle(s / Math.sqrt(3), 6));
const meshSolid = (verts, tris) => {
  let vol = 0;
  for (const [a, b, c] of tris) { const A = verts[a], B = verts[b], C = verts[c]; vol += A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]); }
  if (vol < 0) for (const t of tris) { const q = t[1]; t[1] = t[2]; t[2] = q; }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(verts.flat()), triVerts: Uint32Array.from(tris.flat()) });
  mesh.merge();
  return new M.Manifold(mesh);
};

// Paramètres par défaut et libellés (pour l'interface)
export const GENS = {
  box: {
    label: 'Boîte à couvercle', icon: 'body',
    fields: [['L', 'Longueur (mm)', 80], ['W', 'Largeur (mm)', 50], ['H', 'Hauteur (mm)', 30], ['wall', 'Paroi (mm)', 2], ['floor', 'Fond (mm)', 2], ['r', 'Rayon des coins (mm)', 4],
      ['lid', 'Couvercle', 'snap', [['snap', 'Emboîtable'], ['slide', 'Coulissant'], ['none', 'Aucun']]], ['lidT', 'Épaisseur couvercle (mm)', 2], ['lip', 'Hauteur du rebord (mm)', 5], ['gap', 'Jeu (mm)', 0.2]],
  },
  screw: {
    label: 'Vis et écrou', icon: 'pattern',
    fields: [['d', 'Diamètre (M)', 8, [[3, 'M3'], [4, 'M4'], [5, 'M5'], [6, 'M6'], [8, 'M8'], [10, 'M10'], [12, 'M12'], [16, 'M16'], [20, 'M20'], [24, 'M24'], [30, 'M30']]], ['len', 'Longueur filetée (mm)', 20],
      ['head', 'Tête', 'hex', [['hex', 'Hexagonale'], ['cyl', 'Cylindrique (6 pans creux)'], ['none', 'Sans (tige filetée)']]], ['nut', 'Écrou', 'yes', [['yes', 'Avec écrou'], ['no', 'Sans écrou']]], ['gap', 'Jeu vis/écrou (mm)', 0.4], ['P', 'Pas (mm, vide = standard)', '']],
  },
  hinge: {
    label: 'Charnière (imprimée montée)', icon: 'mirror3',
    fields: [['len', 'Longueur (mm)', 40], ['n', 'Nombre de nœuds (impair)', 5], ['D', 'Diamètre des nœuds (mm)', 8], ['w', 'Largeur d’une aile (mm)', 18], ['t', 'Épaisseur des ailes (mm)', 2], ['gap', 'Jeu (mm)', 0.35], ['holes', 'Trous par aile', 2], ['dh', 'Diamètre des trous (mm)', 3.5]],
  },
  gear: {
    label: 'Engrenage', icon: 'auto',
    fields: [['m', 'Module (taille des dents)', 2], ['z', 'Nombre de dents', 20], ['t', 'Épaisseur (mm)', 8], ['bore', 'Alésage (mm)', 5], ['z2', 'Pignon : dents (0 = aucun)', 0], ['pa', 'Angle de pression (°)', 20], ['gap', 'Jeu entre dents (mm)', 0.15]],
  },
  spacer: {
    label: 'Entretoise', icon: 'circle',
    fields: [['od', 'Diamètre extérieur (mm)', 10], ['id', 'Diamètre du trou (mm)', 5.3], ['h', 'Hauteur (mm)', 10], ['shape', 'Forme', 'round', [['round', 'Ronde'], ['hex', 'Hexagonale']]], ['n', 'Quantité', 1]],
  },
  bracket: {
    label: 'Équerre', icon: 'perp',
    fields: [['L1', 'Longueur à plat (mm)', 40], ['L2', 'Hauteur (mm)', 40], ['w', 'Largeur (mm)', 20], ['t', 'Épaisseur (mm)', 4], ['gusset', 'Renfort', 'yes', [['yes', 'Avec renfort'], ['no', 'Sans']]], ['holes', 'Trous par côté', 1], ['dh', 'Diamètre des trous (mm)', 4.5]],
  },
};
export const genDefaults = (kind) => Object.fromEntries(GENS[kind].fields.map(([k, , v]) => [k, v]));

// ---------- boîte ----------
function genBox(p, T, keep) {
  const L = p.L, W = p.W, H = p.H, w = p.wall, fl = p.floor, r = p.r, g = p.gap;
  if (w * 2 >= Math.min(L, W) || fl >= H) throw new Error('Paroi ou fond trop épais pour ces dimensions');
  const outer = T(M.Manifold.extrude(rrect(T, L, W, r), H));
  const cav = T(T(M.Manifold.extrude(rrect(T, L - 2 * w, W - 2 * w, Math.max(r - w, 0.5)), H)).translate([0, 0, fl]));
  let b = T(outer.subtract(cav));
  const out = [];
  if (p.lid === 'snap') {
    const plate = T(M.Manifold.extrude(rrect(T, L, W, r), p.lidT));
    const lo = rrect(T, L - 2 * w - 2 * g, W - 2 * w - 2 * g, Math.max(r - w - g, 0.5));
    const li = rrect(T, L - 4 * w - 2 * g, W - 4 * w - 2 * g, Math.max(r - 2 * w - g, 0.3));
    const lip = T(T(M.Manifold.extrude(T(lo.subtract(li)), p.lip)).translate([0, 0, p.lidT]));
    const lid = T(T(plate.add(lip)).translate([0, W + 10, 0]));
    out.push(['Boîte', keep(b)], ['Couvercle', keep(lid)]);
  } else if (p.lid === 'slide') {
    if (w < 1.6) throw new Error('Couvercle coulissant : paroi d’au moins 1,6 mm');
    const gr = w / 2, top = Math.min(1.2, w), lt = p.lidT;
    const z0 = H - top - lt - g, z1 = H - top;
    const yi = W / 2 - w + gr;
    b = T(b.subtract(box(T, -L / 2 - 1, L / 2 - w + gr, -yi, yi, z0, z1)));
    b = T(b.subtract(box(T, -L / 2 - 1, -L / 2 + w + 0.01, -yi, yi, z0, H + 1)));
    // couvercle : glisse dans les rainures, encoche pour le doigt
    let lid = box(T, -L / 2, L / 2 - w + gr - g, -(yi - g), yi - g, 0, lt);
    const notch = T(T(M.Manifold.cylinder(lt + 1, 6, 6, 48)).scale([1, 2.2, 1]).translate([-L / 2 + 8, 0, lt * 0.5]));
    lid = T(T(lid.subtract(notch)).translate([0, W + 10, 0]));
    out.push(['Boîte', keep(b)], ['Couvercle coulissant', keep(lid)]);
  } else out.push(['Boîte', keep(b)]);
  return out;
}

// ---------- filetage ISO ----------
const ISO = { 3: [0.5, 5.5, 2], 4: [0.7, 7, 2.8], 5: [0.8, 8, 3.5], 6: [1, 10, 4], 8: [1.25, 13, 5.3], 10: [1.5, 16, 6.4], 12: [1.75, 18, 7.5], 14: [2, 21, 8.8], 16: [2, 24, 10], 20: [2.5, 30, 12.5], 24: [3, 36, 15], 30: [3.5, 46, 18.7] };
function isoOf(d) { const k = Object.keys(ISO).map(Number).reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a)); const [P, s, k2] = ISO[k]; const f = d / k; return { P: k === d ? P : P * f, s: s * f, k: k2 * f }; }
// profil trapézoïdal : 0 = fond, 1 = sommet
const prof = (u) => (u < 0.25 ? 0 : u < 0.5625 ? (u - 0.25) / 0.3125 : u < 0.6875 ? 1 : 1 - (u - 0.6875) / 0.3125);
export function threadSolid(rMaj, P, z0, z1, depth) {
  const N = Math.max(48, Math.min(128, Math.round((2 * Math.PI * rMaj) / 0.3)));
  const nz = Math.max(2, Math.ceil(((z1 - z0) / P) * 20));
  const verts = [], tris = [];
  for (let k = 0; k <= nz; k++) {
    const z = z0 + ((z1 - z0) * k) / nz;
    for (let i = 0; i < N; i++) {
      const th = (2 * Math.PI * i) / N;
      let u = z / P - i / N; u -= Math.floor(u);
      const r = rMaj - depth * (1 - prof(u));
      verts.push([r * Math.cos(th), r * Math.sin(th), z]);
    }
  }
  const cb = verts.length; verts.push([0, 0, z0]);
  const ct = verts.length; verts.push([0, 0, z1]);
  for (let k = 0; k < nz; k++) for (let i = 0; i < N; i++) {
    const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + ((i + 1) % N), d = (k + 1) * N + i;
    tris.push([a, b, c], [a, c, d]);
  }
  for (let i = 0; i < N; i++) { tris.push([cb, (i + 1) % N, i]); tris.push([ct, nz * N + i, nz * N + ((i + 1) % N)]); }
  return meshSolid(verts, tris);
}
function genScrew(p, T, keep) {
  const d = p.d, iso = isoOf(d), P = p.P > 0 ? p.P : iso.P, len = p.len, gap = p.gap;
  if (len <= P * 2) throw new Error('Longueur trop courte');
  const depth = 0.6134 * P;
  const out = [];
  const rs = d / 2 - gap / 4;
  const k = p.head === 'none' ? 0 : p.head === 'cyl' ? d : iso.k;
  // tige filetée avec pointe chanfreinée
  let rod = T(threadSolid(rs, P, 0, len, depth));
  const c = depth * 1.2, R = rs + 1;
  // gabarit : cône en pointe (et à la base pour une tige sans tête)
  const parts = [T(M.Manifold.cylinder(c, R, rs - depth, 96).translate([0, 0, len - c]))];
  if (p.head === 'none') { parts.push(T(M.Manifold.cylinder(c, rs - depth, R, 96))); parts.push(T(M.Manifold.cylinder(len - 2 * c + 0.02, R, R, 96).translate([0, 0, c - 0.01]))); }
  else parts.push(T(M.Manifold.cylinder(len - c + 0.51, R, R, 96).translate([0, 0, -0.5])));
  rod = T(rod.intersect(T(M.Manifold.union(parts))));
  rod = T(rod.translate([0, 0, k]));
  let screw = rod;
  if (p.head === 'hex') screw = T(rod.add(T(M.Manifold.extrude(hexCS(T, iso.s), k + 0.01))));
  else if (p.head === 'cyl') {
    const head = cylZ(T, d * 0.75, k + 0.01);
    const sock = T(T(M.Manifold.extrude(hexCS(T, d / 2 + 0.2), d * 0.5)).translate([0, 0, -0.01]));
    screw = T(rod.add(T(head.subtract(sock))));
  }
  const name = (p.head === 'none' ? 'Tige filetée M' : 'Vis M') + fmtN(d) + '×' + fmtN(len);
  out.push([name, keep(screw)]);
  if (p.nut !== 'no') {
    const m = 0.8 * d, rn = d / 2 + gap / 4;
    let nut = T(M.Manifold.extrude(hexCS(T, iso.s), m));
    const tool = T(threadSolid(rn, P, -P, m + P, depth));
    // filet intérieur : on retire aussi le cœur (diamètre mineur)
    const core = cylZ(T, rn - depth + 0.001, m + 2, -1);
    nut = T(nut.subtract(T(tool.add(core))));
    const cs = (z, up) => T(M.Manifold.cylinder(depth * 1.2, up ? rn - depth : rn + 0.4, up ? rn + 0.4 : rn - depth, 96).translate([0, 0, z]));
    nut = T(nut.subtract(cs(-0.01, false)).subtract(cs(m - depth * 1.2 + 0.01, true)));
    nut = T(nut.translate([iso.s * 1.5 + 6, 0, 0]));
    out.push(['Écrou M' + fmtN(d), keep(nut)]);
  }
  return out;
}
const fmtN = (v) => String(+(+v).toFixed(2)).replace('.', ',');

// ---------- charnière ----------
function genHinge(p, T, keep) {
  const len = p.len, n = Math.max(3, Math.round(p.n) | 1), D = p.D, w = p.w, t = p.t, g = p.gap;
  if (t > D / 2 - 0.5) throw new Error('Ailes trop épaisses pour ce diamètre de nœud');
  const ls = (len - (n - 1) * g) / n;
  if (ls < 2) throw new Error('Trop de nœuds pour cette longueur');
  const rp = D * 0.22;
  const cylX = (r, x0, x1) => T(T(M.Manifold.cylinder(x1 - x0, r, r, 64)).rotate([0, 90, 0]).translate([x0, 0, D / 2]));
  const A = [], B = [];
  const plateA0 = box(T, -len / 2, len / 2, 0, D / 2 + w, 0, t), plateB0 = box(T, -len / 2, len / 2, -(D / 2 + w), 0, 0, t);
  let plateA = plateA0, plateB = plateB0;
  for (let i = 0; i < n; i++) {
    const x0 = -len / 2 + i * (ls + g), x1 = x0 + ls;
    const kn = cylX(D / 2, x0, x1);
    if (i % 2 === 0) { A.push(kn); plateB = T(plateB.subtract(box(T, x0 - g, x1 + g, -(D / 2 + g), 1, -1, t + 1))); }
    else { B.push(kn); plateA = T(plateA.subtract(box(T, x0 - g, x1 + g, -1, D / 2 + g, -1, t + 1))); }
  }
  let partA = T(M.Manifold.union([plateA, ...A, cylX(rp, -len / 2, len / 2)]));
  let partB = T(M.Manifold.union([plateB, ...B]));
  partB = T(partB.subtract(cylX(rp + g, -len / 2 - 1, len / 2 + 1)));
  // trous de fixation
  const nh = Math.max(0, Math.round(p.holes));
  if (nh) {
    const yc = D / 2 + w / 2 + 0.5;
    for (let j = 0; j < nh; j++) {
      const x = -len / 2 + (len * (j + 0.5)) / nh;
      const hA = cylZ(T, p.dh / 2, t + 2, -1, 32), hB = cylZ(T, p.dh / 2, t + 2, -1, 32);
      partA = T(partA.subtract(T(hA.translate([x, yc, 0]))));
      partB = T(partB.subtract(T(hB.translate([x, -yc, 0]))));
    }
  }
  return [['Charnière', keep(T(partA.add(partB)))]];
}

// ---------- engrenage à développante ----------
export function gearCS(m, z, pa, backlash) {
  const a = (pa * Math.PI) / 180, rp = (m * z) / 2, rb = rp * Math.cos(a), ra = rp + m, rf = Math.max(rp - 1.25 * m, 0.5);
  const inv = (x) => Math.tan(x) - x;
  const psi = Math.PI / (2 * z) - backlash / (2 * rp);
  const half = (r) => psi + inv(a) - inv(Math.acos(Math.min(1, rb / Math.max(r, rb))));
  const pts = [], S = 10;
  const r0 = Math.max(rf, rb);
  for (let k = 0; k < z; k++) {
    const c = (2 * Math.PI * k) / z;
    const flank = [];
    if (rf < rb) flank.push([rf, half(rb)]);
    for (let i = 0; i <= S; i++) { const r = r0 + ((ra - r0) * i) / S; flank.push([r, half(r)]); }
    for (const [r, h] of flank) pts.push([r * Math.cos(c - h), r * Math.sin(c - h)]);
    const ht = half(ra);
    for (let i = 1; i < 4; i++) { const an = c - ht + (2 * ht * i) / 4; pts.push([ra * Math.cos(an), ra * Math.sin(an)]); }
    for (let i = flank.length - 1; i >= 0; i--) { const [r, h] = flank[i]; pts.push([r * Math.cos(c + h), r * Math.sin(c + h)]); }
    const h0 = flank[0][1], c2 = c + (2 * Math.PI) / z;
    for (let i = 1; i < 4; i++) { const an = c + h0 + ((c2 - h0 - (c + h0)) * i) / 4; pts.push([rf * Math.cos(an), rf * Math.sin(an)]); }
  }
  return new M.CrossSection([pts], 'Positive');
}
function genGear(p, T, keep) {
  const m = p.m, z = Math.round(p.z), t = p.t, pa = p.pa, bl = p.gap;
  if (z < 6) throw new Error('Au moins 6 dents');
  const one = (zz, bore) => {
    const cs = T(gearCS(m, zz, pa, bl));
    let g = T(M.Manifold.extrude(cs, t));
    if (bore > 0) g = T(g.subtract(cylZ(T, bore / 2, t + 2, -1, 64)));
    return g;
  };
  const out = [['Engrenage ' + z + ' dents', keep(one(z, p.bore))]];
  const z2 = Math.round(p.z2);
  if (z2 >= 6) {
    const a = (m * (z + z2)) / 2;
    const pin = T(T(one(z2, p.bore)).rotate([0, 0, 180 / z2 + (z % 2 ? 0 : 0)]).translate([a, 0, 0]));
    out.push(['Pignon ' + z2 + ' dents', keep(pin)]);
  }
  return out;
}

// ---------- entretoise, équerre ----------
function genSpacer(p, T, keep) {
  if (p.id >= p.od) throw new Error('Le trou doit être plus petit que l’extérieur');
  const n = Math.max(1, Math.min(50, Math.round(p.n)));
  const base = p.shape === 'hex' ? T(M.Manifold.extrude(hexCS(T, p.od), p.h)) : cylZ(T, p.od / 2, p.h);
  const one = T(base.subtract(cylZ(T, p.id / 2, p.h + 2, -1, 64)));
  const parts = [];
  for (let i = 0; i < n; i++) parts.push(T(one.translate([(i % 5) * (p.od + 4), Math.floor(i / 5) * (p.od + 4), 0])));
  return [['Entretoise' + (n > 1 ? 's ×' + n : ''), keep(parts.length > 1 ? T(M.Manifold.union(parts)) : T(one.translate([0, 0, 0])))]];
}
function genBracket(p, T, keep) {
  const { L1, L2, w, t } = p;
  let b = T(box(T, 0, L1, -w / 2, w / 2, 0, t).add(box(T, 0, t, -w / 2, w / 2, 0, L2)));
  if (p.gusset === 'yes') {
    const gs = Math.min(L1, L2) * 0.6, gw = Math.min(t, w / 3);
    const tri = T(new M.CrossSection([[[t - 0.01, t - 0.01], [gs, t - 0.01], [t - 0.01, gs]]], 'Positive'));
    const g = T(T(T(M.Manifold.extrude(tri, gw)).rotate([90, 0, 0])).translate([0, gw / 2, 0]));
    b = T(b.add(g));
  }
  const nh = Math.max(0, Math.round(p.holes)), r = p.dh / 2;
  for (let j = 0; j < nh; j++) {
    const y = nh === 1 ? 0 : -w / 4 + (w / 2) * (j / (nh - 1));
    if (p.gusset === 'yes' && nh === 1) {
      const y1 = w / 4 + Math.min(t, w / 3) / 4;
      b = T(b.subtract(T(cylZ(T, r, t + 2, -1, 48).translate([t + (L1 - t) * 0.62, y1, 0]))));
      b = T(b.subtract(T(T(cylZ(T, r, t + 2, -1, 48)).rotate([0, 90, 0]).translate([t + 1, y1, t + (L2 - t) * 0.62]))));
      continue;
    }
    b = T(b.subtract(T(cylZ(T, r, t + 2, -1, 48).translate([t + (L1 - t) * 0.62, y, 0]))));
    b = T(b.subtract(T(T(cylZ(T, r, t + 2, -1, 48)).rotate([0, 90, 0]).translate([t + 1, y, t + (L2 - t) * 0.62]))));
  }
  return [['Équerre', keep(b)]];
}

// Construit les pièces d'un assistant : [[nom, Manifold], ...] (l'appelant libère)
export function buildGen(kind, raw, scope) {
  const def = GENS[kind];
  if (!def) throw new Error('Assistant inconnu');
  const p = {};
  for (const [k, , dv, opts] of def.fields) {
    const v = raw[k] ?? dv;
    if (opts && typeof dv === 'string') p[k] = v;
    else if (k === 'P' && (v === '' || v == null)) p[k] = 0;
    else { const n = N(v, scope, NaN); if (!isFinite(n)) throw new Error('Valeur invalide : ' + def.fields.find((f) => f[0] === k)[1]); p[k] = n; }
  }
  for (const [k, l, dv] of def.fields) if (typeof dv === 'number' && !['P', 'z2', 'holes', 'bore', 'gap', 'r'].includes(k) && !(p[k] > 0)) throw new Error(l + ' doit être positif');
  const { T, keep, free } = arena();
  try {
    const f = { box: genBox, screw: genScrew, hinge: genHinge, gear: genGear, spacer: genSpacer, bracket: genBracket }[kind];
    return f(p, T, keep);
  } finally { free(); }
}
