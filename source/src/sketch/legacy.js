// Formes paramétriques de la v1 (rectangle, cercle, fente, polygone, tracé) — toujours prises en charge
import { M } from '../kernel.js';
import { N } from '../expr.js';

// ---------- Utilitaires de maillage de cercle ----------
const segs = (r) => Math.max(16, Math.min(256, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - 0.02 / Math.max(r, 0.05))))));

// Arène pour libérer les objets WASM temporaires
export function arena() {
  const list = [];
  const T = (o) => { if (o) list.push(o); return o; };
  const free = (keep) => { for (const o of list) { if (o !== keep) { try { o.delete(); } catch (e) { /* déjà libéré */ } } } };
  return { T, free };
}

// Points d'un tracé libre après échelle / rotation (autour du centre de sa boîte) / décalage
export function pathPoints(s, sc) {
  const P = s.pts || [];
  if (P.length < 1) return [];
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (const p of P) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
  const mx = (minx + maxx) / 2, my = (miny + maxy) / 2;
  const sc2 = N(s.sc, sc, 100) / 100, rot = (N(s.rot, sc, 0) * Math.PI) / 180, ca = Math.cos(rot), sa = Math.sin(rot);
  const dx = N(s.dx, sc, 0), dy = N(s.dy, sc, 0);
  return P.map(([x, y]) => {
    const X = (x - mx) * sc2, Y = (y - my) * sc2;
    return [mx + X * ca - Y * sa + dx, my + X * sa + Y * ca + dy];
  });
}

// ---------- Formes 2D -> CrossSection ----------
export function baseCS(s, sc, T) {
  const { CrossSection } = M;
  const n = (k, d = 0) => N(s[k], sc, d);
  let cs;
  switch (s.t) {
    case 'rect': {
      const w = Math.abs(n('w')), h = Math.abs(n('h'));
      if (w < 1e-6 || h < 1e-6) return null;
      const r = Math.max(0, Math.min(n('r', 0), Math.min(w, h) / 2 - 1e-4));
      if (r > 0.001) {
        const inner = T(CrossSection.square([Math.max(w - 2 * r, 1e-3), Math.max(h - 2 * r, 1e-3)], true));
        cs = T(inner.offset(r, 'Round', 2, segs(r)));
      } else cs = T(CrossSection.square([w, h], true));
      cs = T(cs.rotate(n('rot', 0)).translate([n('cx'), n('cy')]));
      return cs;
    }
    case 'circle': {
      const d = Math.abs(n('d'));
      if (d < 1e-6) return null;
      return T(CrossSection.circle(d / 2, segs(d / 2)).translate([n('cx'), n('cy')]));
    }
    case 'slot': {
      const L = Math.abs(n('len')), w = Math.abs(n('w'));
      if (w < 1e-6 || L < 1e-6) return null;
      const r = w / 2, half = Math.max(L - w, 0) / 2;
      const a = T(CrossSection.circle(r, segs(r)).translate([-half, 0]));
      const b = T(CrossSection.circle(r, segs(r)).translate([half, 0]));
      cs = T(CrossSection.hull([a, b]));
      return T(cs.rotate(n('rot', 0)).translate([n('cx'), n('cy')]));
    }
    case 'poly': {
      const d = Math.abs(n('d')), k = Math.max(3, Math.round(n('n', 6)));
      if (d < 1e-6) return null;
      const rot = (n('rot', 0) * Math.PI) / 180, R = d / 2, pts = [];
      for (let i = 0; i < k; i++) {
        const a = rot + (2 * Math.PI * i) / k;
        pts.push([n('cx') + R * Math.cos(a), n('cy') + R * Math.sin(a)]);
      }
      return T(new CrossSection([pts], 'NonZero'));
    }
    case 'path': {
      const pts = pathPoints(s, sc);
      if (pts.length < 3) return null;
      let area = 0;
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
      if (Math.abs(area) < 1e-6) return null;
      if (area < 0) pts.reverse(); // Manifold attend un contour anti-horaire
      return T(new CrossSection([pts], 'NonZero'));
    }
    default: return null;
  }
}

export function shapeCS(s, sc, T) {
  let cs = baseCS(s, sc, T);
  if (!cs) return null;
  const off = N(s.off, sc, 0);
  if (Math.abs(off) > 1e-6) {
    cs = T(cs.offset(off, 'Round', 2, 48));
    if (cs.isEmpty()) return null;
  }
  const a = s.arr;
  if (a) {
    const nx = Math.max(1, Math.min(100, Math.round(N(a.nx, sc, 1)))), ny = Math.max(1, Math.min(100, Math.round(N(a.ny, sc, 1))));
    if (nx > 1 || ny > 1) {
      const dx = N(a.dx, sc, 10), dy = N(a.dy, sc, 10), copies = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) copies.push(T(cs.translate([i * dx, j * dy])));
      cs = T(M.CrossSection.union(copies));
    }
  }
  return cs;
}

// Profil d'une esquisse : union des formes ajoutées moins les formes soustraites.
// Retourne un CrossSection que l'appelant doit libérer.
export function legacyProfileCS(sketch, sc) {
  const { T, free } = arena();
  try {
    const adds = [], subs = [];
    for (const s of sketch.shapes) {
      if (s.hidden) continue;
      const cs = shapeCS(s, sc, T);
      if (!cs) continue;
      (s.sub ? subs : adds).push(cs);
    }
    if (!adds.length) return null;
    let cs = adds.length > 1 ? T(M.CrossSection.union(adds)) : adds[0];
    if (subs.length) {
      const sb = subs.length > 1 ? T(M.CrossSection.union(subs)) : subs[0];
      cs = T(cs.subtract(sb));
    }
    if (cs.isEmpty()) return null;
    // copie indépendante (l'arène supprime les temporaires)
    const out = cs.translate([0, 0]);
    free(out);
    return out;
  } catch (e) { free(); throw e; }
}

// Polygones (boucles) d'une forme, pour le dessin 2D
export function shapePolys(s, sc) {
  const { T, free } = arena();
  try {
    const cs = shapeCS(s, sc, T);
    if (!cs) return [];
    return cs.toPolygons().map((l) => l.map((p) => [p[0], p[1]]));
  } finally { free(); }
}

export function profilePolys(sketch, sc) {
  const cs = legacyProfileCS(sketch, sc);
  if (!cs) return [];
  const polys = cs.toPolygons().map((l) => l.map((p) => [p[0], p[1]]));
  cs.delete();
  return polys;
}

