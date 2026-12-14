// Modèle d'esquisse v2 : géométrie résolue -> courbes -> zones fermées -> profil
import { M } from '../kernel.js';
import { N } from '../expr.js';
import { solveSketch, VIRTUAL_PTS } from './solver.js';
import { textContours } from './text.js';
import { shapePolys, legacyProfileCS, profilePolys } from './legacy.js';

const hyp = Math.hypot;
const TOL = 0.01; // écart de corde maximal (mm)
const nSeg = (r, sweep) => Math.max(2, Math.min(256, Math.ceil(sweep / (2 * Math.acos(Math.max(-1, 1 - TOL / Math.max(r, 0.05)))))));

export function arcPts(c, a, b) {
  const r = hyp(a[0] - c[0], a[1] - c[1]);
  const t0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let sw = Math.atan2(b[1] - c[1], b[0] - c[0]) - t0;
  while (sw <= 1e-9) sw += 2 * Math.PI;
  const n = nSeg(r, sw), out = [a];
  for (let i = 1; i < n; i++) { const t = t0 + (sw * i) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  out.push(b);
  return out;
}
export function circlePts(c, r) {
  const n = Math.max(24, nSeg(r, 2 * Math.PI)), out = [];
  for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  return out;
}

export const hasV2 = (sk) => !!((sk.ents && sk.ents.some((e) => e.t !== 'pt')));

// ---------- évaluation (mise en cache) ----------
const memo = new Map();
export function evalSketch(sk, scope = {}, opts = {}) {
  const key = opts.nocache ? null : JSON.stringify([sk.ents || [], sk.cons || [], sk.shapes || []]) + '|' + JSON.stringify(scope);
  if (key && memo.has(key)) { const v = memo.get(key); memo.delete(key); memo.set(key, v); return v; }
  const sol = solveSketch(sk, scope, opts);
  const E = new Map((sk.ents || []).map((e) => [e.id, e]));
  const P = (id) => sol.pos.get(id) || VIRTUAL_PTS[id];
  const curves = [];
  const errs = [];
  const geomOf = (e) => {
    if (e.t === 'line') { const a = P(e.a), b = P(e.b); return a && b ? [{ pts: [a, b], closed: false }] : []; }
    if (e.t === 'arc') { const c = P(e.c), a = P(e.a), b = P(e.b); return c && a && b ? [{ pts: arcPts(c, a, b), closed: false }] : []; }
    if (e.t === 'circle') { const c = P(e.c), r = sol.rad.get(e.id) ?? e.r; return c && r > 0 ? [{ pts: circlePts(c, r), closed: true }] : []; }
    if (e.t === 'curve') return e.pts && e.pts.length > 1 ? [{ pts: e.pts.map((p) => [p[0], p[1]]), closed: e.closed !== false }] : [];
    if (e.t === 'text') {
      const p = P(e.p); if (!p) return [];
      const size = N(e.size, scope, 10), rot = (N(e.rot, scope, 0) * Math.PI) / 180, ca = Math.cos(rot), sa = Math.sin(rot);
      try {
        return textContours(e.str, { size, font: e.font, align: e.align }).map((l) => ({ pts: l.map(([x, y]) => [p[0] + x * ca - y * sa, p[1] + x * sa + y * ca]), closed: true }));
      } catch (err) { errs.push(e.id); return []; }
    }
    return [];
  };
  for (const e of sk.ents || []) {
    if (e.t === 'pt' || e.t === 'offset') continue;
    for (const g of geomOf(e)) curves.push({ id: e.id, kind: e.t, cons: !!e.cons, ...g });
  }
  for (const s of sk.shapes || []) {
    if (s.hidden) continue;
    try { for (const l of shapePolys(s, scope)) curves.push({ id: s.id, kind: 'shape', cons: false, pts: l, closed: true }); } catch (err) { errs.push(s.id); }
  }
  // décalages (dérivés des courbes sources)
  for (const e of sk.ents || []) {
    if (e.t !== 'offset') continue;
    try {
      const src = curves.filter((c) => (e.src || []).includes(c.id));
      const loops = stitch(src);
      if (!loops.length) { errs.push(e.id); continue; }
      const d = N(e.d, scope, 1);
      const cs = new M.CrossSection(loops, 'EvenOdd');
      const off = cs.offset(d, 'Miter', 2, 48);
      for (const l of off.toPolygons()) curves.push({ id: e.id, kind: 'offset', cons: !!e.cons, pts: l.map((q) => [q[0], q[1]]), closed: true });
      cs.delete(); off.delete();
    } catch (err) { errs.push(e.id); }
  }
  const out = { sol, curves, errs, _regions: null, get regions() { if (!this._regions) this._regions = computeRegions(this.curves); return this._regions; } };
  if (key) { memo.set(key, out); if (memo.size > 60) memo.delete(memo.keys().next().value); }
  return out;
}

// Relie des polylignes (lignes, arcs) en boucles fermées
export function stitch(curves) {
  const loops = [], open = [];
  for (const c of curves) { if (c.closed) loops.push(c.pts.slice()); else open.push(c.pts.slice()); }
  const near = (a, b) => hyp(a[0] - b[0], a[1] - b[1]) < 1e-6;
  while (open.length) {
    let chain = open.pop();
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const q = open[i], h = chain[0], t = chain[chain.length - 1];
        if (near(t, q[0])) chain = chain.concat(q.slice(1));
        else if (near(t, q[q.length - 1])) chain = chain.concat(q.slice(0, -1).reverse());
        else if (near(h, q[q.length - 1])) chain = q.concat(chain.slice(1));
        else if (near(h, q[0])) chain = q.slice().reverse().concat(chain.slice(1));
        else continue;
        open.splice(i, 1); grew = true; break;
      }
    }
    if (chain.length > 3 && near(chain[0], chain[chain.length - 1])) { chain.pop(); loops.push(chain); }
  }
  return loops;
}

// ---------- géométrie plane ----------
export function area(poly) { let s = 0; for (let i = 0, n = poly.length; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function inPoly(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export const regionContains = (r, p) => inPoly(p, r.outer) && !r.holes.some((h) => inPoly(p, h));

function interiorPoint(outer, holes) {
  let minY = Infinity, maxY = -Infinity;
  for (const p of outer) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  let best = null, bw = -1;
  const rings = [outer, ...holes];
  for (let k = 0; k < 9; k++) {
    const y = minY + ((k + 0.5) / 9) * (maxY - minY) + 1e-7;
    const xs = [];
    for (const r of rings) for (let i = 0, n = r.length; i < n; i++) {
      const a = r[i], b = r[(i + 1) % n];
      if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) { const w = xs[i + 1] - xs[i]; if (w > bw) { bw = w; best = [(xs[i] + xs[i + 1]) / 2, y]; } }
  }
  return best || outer[0];
}

// ---------- zones fermées (arrangement planaire) ----------
export function computeRegions(curves) {
  const EPS = 1e-7, Q = 1e-6;
  const segs = [];
  for (const c of curves) {
    if (c.cons) continue;
    const P = c.pts, n = P.length;
    if (n < 2) continue;
    const m = c.closed ? n : n - 1;
    for (let i = 0; i < m; i++) { const a = P[i], b = P[(i + 1) % n]; if (hyp(b[0] - a[0], b[1] - a[1]) > 1e-9) segs.push({ a, b, e: c.id, ts: [0, 1] }); }
  }
  if (segs.length < 2) return [];
  // grille d'accélération
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, tl = 0;
  for (const s of segs) { x0 = Math.min(x0, s.a[0], s.b[0]); x1 = Math.max(x1, s.a[0], s.b[0]); y0 = Math.min(y0, s.a[1], s.b[1]); y1 = Math.max(y1, s.a[1], s.b[1]); tl += hyp(s.b[0] - s.a[0], s.b[1] - s.a[1]); }
  const cell = Math.max((tl / segs.length) * 2, Math.max(x1 - x0, y1 - y0) / 256, 1e-3);
  const grid = new Map();
  segs.forEach((s, i) => {
    const cx0 = Math.floor((Math.min(s.a[0], s.b[0]) - x0) / cell), cx1 = Math.floor((Math.max(s.a[0], s.b[0]) - x0) / cell);
    const cy0 = Math.floor((Math.min(s.a[1], s.b[1]) - y0) / cell), cy1 = Math.floor((Math.max(s.a[1], s.b[1]) - y0) / cell);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const k = cx * 100003 + cy; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); }
  });
  const mark = new Int32Array(segs.length).fill(-1);
  const inter = (s1, s2) => {
    const ax = s1.a[0], ay = s1.a[1], rx = s1.b[0] - ax, ry = s1.b[1] - ay;
    const bx = s2.a[0], by = s2.a[1], sx = s2.b[0] - bx, sy = s2.b[1] - by;
    const L1 = hyp(rx, ry), L2 = hyp(sx, sy), t1 = EPS / L1, t2 = EPS / L2;
    const qx = bx - ax, qy = by - ay, den = rx * sy - ry * sx;
    if (Math.abs(den) <= 1e-12 * L1 * L2) {
      if (Math.abs(qx * ry - qy * rx) / L1 > EPS) return;
      const pr = (px, py) => ((px - ax) * rx + (py - ay) * ry) / (L1 * L1);
      const ps = (px, py) => ((px - bx) * sx + (py - by) * sy) / (L2 * L2);
      for (const t of [pr(bx, by), pr(s2.b[0], s2.b[1])]) if (t > t1 && t < 1 - t1) s1.ts.push(t);
      for (const u of [ps(ax, ay), ps(s1.b[0], s1.b[1])]) if (u > t2 && u < 1 - t2) s2.ts.push(u);
      return;
    }
    const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    if (t < -t1 || t > 1 + t1 || u < -t2 || u > 1 + t2) return;
    if (t > t1 && t < 1 - t1) s1.ts.push(t);
    if (u > t2 && u < 1 - t2) s2.ts.push(u);
  };
  for (const l of grid.values()) {
    for (let p = 0; p < l.length; p++) {
      const i = l[p];
      for (let q = p + 1; q < l.length; q++) {
        const j = l[q], lo = Math.min(i, j), hi = Math.max(i, j);
        if (mark[hi] === lo) continue;
        // évite de retester la même paire (approximatif mais suffisant : marque la dernière paire)
        const s1 = segs[lo], s2 = segs[hi];
        if (Math.max(s1.a[0], s1.b[0]) < Math.min(s2.a[0], s2.b[0]) - EPS || Math.max(s2.a[0], s2.b[0]) < Math.min(s1.a[0], s1.b[0]) - EPS) continue;
        if (Math.max(s1.a[1], s1.b[1]) < Math.min(s2.a[1], s2.b[1]) - EPS || Math.max(s2.a[1], s2.b[1]) < Math.min(s1.a[1], s1.b[1]) - EPS) continue;
        mark[hi] = lo;
        inter(s1, s2);
      }
    }
  }
  // sommets fusionnés
  const V = [], vmap = new Map();
  const vid = (p) => {
    const kx = Math.round(p[0] / Q), ky = Math.round(p[1] / Q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const id = vmap.get((kx + dx) + ',' + (ky + dy)); if (id != null && hyp(V[id][0] - p[0], V[id][1] - p[1]) <= Q * 1.5) return id; }
    V.push([p[0], p[1]]); vmap.set(kx + ',' + ky, V.length - 1); return V.length - 1;
  };
  const edges = new Map();
  for (const s of segs) {
    const ts = [...new Set(s.ts)].sort((a, b) => a - b);
    let prev = null;
    for (const t of ts) {
      const p = t === 0 ? s.a : t === 1 ? s.b : [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
      const v = vid(p);
      if (prev != null && v !== prev) {
        const k = prev < v ? prev + '_' + v : v + '_' + prev;
        let ed = edges.get(k);
        if (!ed) edges.set(k, (ed = { u: Math.min(prev, v), v: Math.max(prev, v), ents: new Set() }));
        ed.ents.add(s.e);
      }
      prev = v;
    }
  }
  // suppression des arêtes pendantes
  const adj = V.map(() => new Set());
  for (const ed of edges.values()) { adj[ed.u].add(ed.v); adj[ed.v].add(ed.u); }
  const stack = [];
  adj.forEach((s, i) => { if (s.size === 1) stack.push(i); });
  while (stack.length) {
    const i = stack.pop();
    if (adj[i].size !== 1) continue;
    const j = [...adj[i]][0];
    adj[i].delete(j); adj[j].delete(i);
    if (adj[j].size === 1) stack.push(j);
  }
  const eKey = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
  const sorted = adj.map((s, i) => [...s].sort((a, b) => Math.atan2(V[a][1] - V[i][1], V[a][0] - V[i][0]) - Math.atan2(V[b][1] - V[i][1], V[b][0] - V[i][0])));
  // composantes connexes
  const par = V.map((_, i) => i);
  const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  adj.forEach((s, i) => s.forEach((j) => { const a = find(i), b = find(j); if (a !== b) par[a] = b; }));
  // parcours des faces (face à gauche)
  const seen = new Set(), cycles = [];
  adj.forEach((s, u) => {
    for (const v of s) {
      if (seen.has(u + '>' + v)) continue;
      const cyc = [], ents = new Set();
      let a = u, b = v, guard = 0;
      while (!seen.has(a + '>' + b) && guard++ < 2e6) {
        seen.add(a + '>' + b);
        cyc.push(a);
        const ed = edges.get(eKey(a, b)); if (ed) for (const e of ed.ents) ents.add(e);
        const l = sorted[b], pos = l.indexOf(a);
        const c = l[(pos - 1 + l.length) % l.length];
        a = b; b = c;
      }
      const pts = cyc.map((i) => V[i]);
      cycles.push({ pts, ar: area(pts), comp: find(u), ents });
    }
  });
  const faces = cycles.filter((c) => c.ar > 1e-10);
  const outers = new Map();
  for (const c of cycles) if (c.ar < -1e-10) { const o = outers.get(c.comp); if (!o || c.ar < o.ar) outers.set(c.comp, c); }
  // imbrication des composantes
  const compDepth = new Map(), holesOf = new Map();
  for (const [k, oc] of outers) {
    const p = oc.pts[0];
    let depth = 0, host = null;
    for (const [k2, oc2] of outers) if (k2 !== k && inPoly(p, oc2.pts)) depth++;
    for (const f of faces) if (f.comp !== k && inPoly(p, f.pts) && (!host || f.ar < host.ar)) host = f;
    compDepth.set(k, depth);
    if (host) { if (!holesOf.has(host)) holesOf.set(host, []); holesOf.get(host).push(oc.pts); }
  }
  return faces.map((f, i) => {
    const holes = holesOf.get(f) || [];
    const ar = f.ar - holes.reduce((s, h) => s + Math.abs(area(h)), 0);
    return { i, outer: f.pts, holes, area: ar, depth: compDepth.get(f.comp) || 0, sig: [...f.ents].sort(), seed: interiorPoint(f.pts, holes) };
  }).filter((r) => r.area > 1e-8);
}

// ---------- sélection persistante des zones ----------
export function resolveSelection(regs, sel) {
  const used = new Set(), out = [];
  for (const s of sel || []) {
    let best = -1, bs = -1, bd = Infinity;
    regs.forEach((r, i) => {
      if (used.has(i)) return;
      const g = s.g || [];
      const inter = r.sig.filter((x) => g.includes(x)).length, uni = new Set([...r.sig, ...g]).size;
      const sc = (uni ? inter / uni : 0) + (regionContains(r, s.s) ? 1 : 0);
      const d = hyp(r.seed[0] - s.s[0], r.seed[1] - s.s[1]);
      if (sc > bs + 1e-9 || (Math.abs(sc - bs) <= 1e-9 && d < bd)) { best = i; bs = sc; bd = d; }
    });
    if (best >= 0 && bs > 0) { used.add(best); out.push(best); }
  }
  return out;
}
export const selItem = (r) => ({ s: [+r.seed[0].toFixed(4), +r.seed[1].toFixed(4)], g: r.sig });
export const defaultRegions = (regs) => regs.map((r, i) => (r.depth % 2 === 0 ? i : -1)).filter((i) => i >= 0);

// Profil (CrossSection) d'une esquisse pour une fonction donnée — à libérer par l'appelant
export function sketchProfile(sk, scope, sel) {
  if (!hasV2(sk) && !sel) return legacyProfileCS(sk, scope);
  const ev = evalSketch(sk, scope);
  const regs = ev.regions;
  const idx = sel ? resolveSelection(regs, sel) : defaultRegions(regs);
  if (!idx.length) return null;
  const parts = idx.map((i) => new M.CrossSection([regs[i].outer, ...regs[i].holes], 'Positive'));
  const cs = parts.length > 1 ? M.CrossSection.union(parts) : parts[0];
  if (parts.length > 1) parts.forEach((p) => p.delete());
  if (cs.isEmpty()) { cs.delete(); return null; }
  return cs;
}

// Zones choisies (indices) pour l'interface
export function chosenRegions(sk, scope, sel) {
  const ev = evalSketch(sk, scope);
  const regs = ev.regions;
  if (sel) return { regs, idx: resolveSelection(regs, sel) };
  if (!hasV2(sk)) {
    const loops = profilePolys(sk, scope);
    const inside = (p) => loops.reduce((c, l) => (inPoly(p, l) ? !c : c), false);
    return { regs, idx: regs.map((r, i) => (inside(r.seed) ? i : -1)).filter((i) => i >= 0) };
  }
  return { regs, idx: defaultRegions(regs) };
}
