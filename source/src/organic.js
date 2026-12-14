// Formes organiques : lissage entre sections, balayage le long d'un chemin, adoucissement
import { M } from './kernel.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const area2 = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// rééchantillonne une boucle fermée en n points régulièrement espacés
export function resample(loop, n) {
  const P = loop, L = [0];
  for (let i = 1; i <= P.length; i++) L.push(L[i - 1] + Math.hypot(P[i % P.length][0] - P[i - 1][0], P[i % P.length][1] - P[i - 1][1]));
  const tot = L[L.length - 1], out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (tot * k) / n;
    while (j < P.length - 1 && L[j + 1] < s) j++;
    const t = (s - L[j]) / ((L[j + 1] - L[j]) || 1), a = P[j], b = P[(j + 1) % P.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

function solidFromRings(rings, closedLoop, caps) {
  const K = rings[0].length, n = rings.length, verts = [], tris = [];
  for (const r of rings) for (const p of r) verts.push(p);
  const R = closedLoop ? n : n - 1;
  for (let i = 0; i < R; i++) {
    const i2 = (i + 1) % n;
    for (let k = 0; k < K; k++) { const k2 = (k + 1) % K; const a = i * K + k, b = i * K + k2, c = i2 * K + k2, d = i2 * K + k; tris.push([a, b, c], [a, c, d]); }
  }
  if (!closedLoop && caps) {
    for (const [t0, t1, t2] of caps.first || caps.tri) tris.push([t0, t2, t1]);
    for (const [t0, t1, t2] of caps.last || caps.tri) tris.push([(n - 1) * K + t0, (n - 1) * K + t1, (n - 1) * K + t2]);
  }
  let vol = 0;
  for (const [a, b, c] of tris) vol += dot(verts[a], cross(verts[b], verts[c]));
  if (vol < 0) for (const t of tris) { const q = t[1]; t[1] = t[2]; t[2] = q; }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(verts.flat()), triVerts: Uint32Array.from(tris.flat()) });
  mesh.merge();
  const m = new M.Manifold(mesh);
  if (m.isEmpty()) { m.delete(); throw new Error('Forme impossible (elle se recoupe ?)'); }
  return m;
}
const capTris = (loop2d) => M.triangulate([loop2d.map((p) => [p[0], p[1]])], 1e-9);

// sections : [{pl:{o,u,v,n}, loop:[[x,y]...]}] (boucles fermées, plans quelconques)
export function loftSolid(sections, smooth = true) {
  if (sections.length < 2) throw new Error('Il faut au moins deux esquisses');
  const K = Math.max(48, Math.min(200, Math.max(...sections.map((s) => s.loop.length)) * 2));
  const w = (pl, p) => [pl.o[0] + pl.u[0] * p[0] + pl.v[0] * p[1], pl.o[1] + pl.u[1] * p[0] + pl.v[1] * p[1], pl.o[2] + pl.u[2] * p[0] + pl.v[2] * p[1]];
  const ref = sections[0].pl.n;
  const rings = sections.map((s, si) => {
    let lp = s.loop.slice();
    // même sens de parcours vu depuis la normale de la 1re section
    const flip = dot(s.pl.n, ref) < 0;
    const a = area2(lp) * (flip ? -1 : 1);
    if (a < 0) lp.reverse();
    return resample(lp, K).map((p) => w(s.pl, p));
  });
  // aligner le point de départ de chaque section sur la précédente
  const cen = (r) => mul(r.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / r.length);
  for (let i = 1; i < rings.length; i++) {
    const A = rings[i - 1], B = rings[i], ca = cen(A), cb = cen(B);
    let best = 0, bd = Infinity;
    for (let off = 0; off < K; off++) { let d = 0; for (let k = 0; k < K; k += 4) d += len(sub(sub(A[k], ca), sub(B[(k + off) % K], cb))) ** 2; if (d < bd) { bd = d; best = off; } }
    rings[i] = B.map((_, k) => B[(k + best) % K]);
  }
  // interpolation lisse (Catmull-Rom) entre sections
  let all = rings;
  if (smooth && rings.length >= 3) {
    all = [];
    const S = 8, n = rings.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = rings[Math.max(0, i - 1)], p1 = rings[i], p2 = rings[i + 1], p3 = rings[Math.min(n - 1, i + 2)];
      for (let s = 0; s < S; s++) {
        const t = s / S, t2 = t * t, t3 = t2 * t;
        all.push(p1.map((_, k) => [0, 1, 2].map((c) => 0.5 * (2 * p1[k][c] + (-p0[k][c] + p2[k][c]) * t + (2 * p0[k][c] - 5 * p1[k][c] + 4 * p2[k][c] - p3[k][c]) * t2 + (-p0[k][c] + 3 * p1[k][c] - 3 * p2[k][c] + p3[k][c]) * t3))));
      }
    }
    all.push(rings[n - 1]);
  }
  // bouchons : chaque extrémité triangulée dans le repère de la 1re section
  const pl = sections[0].pl;
  const proj = (r) => r.map((p) => { const d = sub(p, pl.o); return [dot(d, pl.u), dot(d, pl.v)]; });
  return solidFromRings(all, false, { first: capTris(proj(all[0])), last: capTris(proj(all[all.length - 1])) });
}

// balayage : profil 2D (boucle, coordonnées relatives au point de départ du chemin) le long d'un chemin 3D
export function sweepSolid(loop2d, path, closed, pl0) {
  if (path.length < 2) throw new Error('Chemin trop court');
  let lp = loop2d.slice();
  if (area2(lp) < 0) lp.reverse();
  const K = Math.max(24, Math.min(160, lp.length));
  const prof = resample(lp, K);
  const n = path.length;
  const tan = path.map((p, i) => {
    const a = closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)], b = closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)];
    return nrm(sub(b, a));
  });
  // repère initial : axes du plan du profil projetés perpendiculairement au chemin
  let N0 = pl0 ? sub(pl0.u, mul(tan[0], dot(pl0.u, tan[0]))) : null;
  if (!N0 || len(N0) < 1e-6) N0 = Math.abs(tan[0][2]) < 0.9 ? cross(tan[0], [0, 0, 1]) : cross(tan[0], [1, 0, 0]);
  N0 = nrm(N0);
  let B0 = nrm(cross(tan[0], N0));
  if (pl0 && dot(B0, pl0.v) < 0) { B0 = mul(B0, -1); N0 = mul(N0, -1); }
  // repères à rotation minimale (double réflexion)
  const Ns = [N0];
  for (let i = 0; i < n - 1; i++) {
    const v1 = sub(path[i + 1], path[i]), c1 = dot(v1, v1) || 1e-12;
    const rL = sub(Ns[i], mul(v1, (2 / c1) * dot(v1, Ns[i]))), tL = sub(tan[i], mul(v1, (2 / c1) * dot(v1, tan[i])));
    const v2 = sub(tan[i + 1], tL), c2 = dot(v2, v2) || 1e-12;
    Ns.push(nrm(sub(rL, mul(v2, (2 / c2) * dot(v2, rL)))));
  }
  if (closed) {
    // répartir la torsion résiduelle
    const Bn = cross(tan[0], Ns[0]);
    const last = Ns[n - 1];
    const v1 = sub(path[0], path[n - 1]), c1 = dot(v1, v1) || 1e-12;
    const rL = sub(last, mul(v1, (2 / c1) * dot(v1, last))), tL = sub(tan[n - 1], mul(v1, (2 / c1) * dot(v1, tan[n - 1])));
    const v2 = sub(tan[0], tL), c2 = dot(v2, v2) || 1e-12;
    const Nw = nrm(sub(rL, mul(v2, (2 / c2) * dot(v2, rL))));
    const ang = Math.atan2(dot(Nw, Bn), dot(Nw, Ns[0]));
    for (let i = 0; i < n; i++) { const a = (-ang * i) / n, T = tan[i], Nn = Ns[i], Bb = cross(T, Nn); Ns[i] = nrm(add(mul(Nn, Math.cos(a)), mul(Bb, Math.sin(a)))); }
  }
  const rings = path.map((P, i) => {
    const T = tan[i], Nn = Ns[i], Bb = cross(T, Nn);
    // onglet aux coins : allonger le profil dans la direction du virage
    let kdir = null, sc = 1;
    if (closed || (i > 0 && i < n - 1)) {
      const a = path[(i - 1 + n) % n], b = path[(i + 1) % n];
      const t1 = nrm(sub(P, a)), t2 = nrm(sub(b, P)), cth = dot(t1, t2);
      if (cth < 0.9999) { kdir = nrm(sub(t2, t1)); sc = Math.min(3, 1 / Math.max(0.33, Math.sqrt((1 + cth) / 2))); }
    }
    return prof.map(([x, y]) => {
      let q = add(mul(Nn, x), mul(Bb, y));
      if (kdir) q = add(q, mul(kdir, dot(q, kdir) * (sc - 1)));
      return add(P, q);
    });
  });
  return solidFromRings(rings, closed, closed ? null : { tri: capTris(prof) });
}

// relie des polylignes 2D en un chemin (le plus long) ; renvoie {pts, closed}
export function chainPath(curves) {
  const segs = curves.filter((c) => !c.cons).map((c) => ({ pts: c.pts.slice(), closed: c.closed }));
  const closedOnes = segs.filter((s) => s.closed);
  const open = segs.filter((s) => !s.closed);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  const chains = [];
  while (open.length) {
    let ch = open.pop().pts, grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const q = open[i].pts, h = ch[0], t = ch[ch.length - 1];
        if (near(t, q[0])) ch = ch.concat(q.slice(1)); else if (near(t, q[q.length - 1])) ch = ch.concat(q.slice(0, -1).reverse());
        else if (near(h, q[q.length - 1])) ch = q.concat(ch.slice(1)); else if (near(h, q[0])) ch = q.slice().reverse().concat(ch.slice(1));
        else continue;
        open.splice(i, 1); grew = true; break;
      }
    }
    const cl = ch.length > 3 && near(ch[0], ch[ch.length - 1]);
    if (cl) ch.pop();
    chains.push({ pts: ch, closed: cl });
  }
  for (const c of closedOnes) chains.push({ pts: c.pts, closed: true });
  const L = (c) => c.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c.pts[i - 1][0], p[1] - c.pts[i - 1][1]) : 0), 0);
  chains.sort((a, b) => L(b) - L(a));
  return chains[0] || null;
}
