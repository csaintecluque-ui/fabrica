// Congés et chanfreins sur arêtes vives d'un solide maillé (balayage d'un profil le long de chaînes d'arêtes)
import { M } from './kernel.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Analyse du maillage : arêtes vives avec leurs deux faces orientées
export function meshEdges(solid, sharpDeg = 12) {
  const mesh = solid.getMesh();
  const vp = mesh.vertProperties, tv = mesh.triVerts, np = mesh.numProp;
  const V = (i) => [vp[i * np], vp[i * np + 1], vp[i * np + 2]];
  const nt = tv.length / 3;
  const tn = [];
  for (let t = 0; t < nt; t++) { const a = V(tv[3 * t]), b = V(tv[3 * t + 1]), c = V(tv[3 * t + 2]); tn.push(nrm(cross(sub(b, a), sub(c, a)))); }
  // arête orientée a->b -> triangle
  const half = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) half.set(tv[3 * t + k] + '>' + tv[3 * t + ((k + 1) % 3)], t);
  const cosT = Math.cos((sharpDeg * Math.PI) / 180);
  const edges = [];
  for (const [key, tL] of half) {
    const [a, b] = key.split('>').map(Number);
    if (a > b) continue;
    const tR = half.get(b + '>' + a);
    if (tR == null) continue;
    const nL = tn[tL], nR = tn[tR];
    if (dot(nL, nR) > cosT) continue;
    const A = V(a), B = V(b), e = nrm(sub(B, A));
    edges.push({ a, b, A, B, e, nL, nR, convex: dot(cross(nL, nR), e) > 0 });
  }
  return { edges, V, tn, tv, nt, half };
}

function distPtSeg(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return len(sub(p, add(a, mul(ab, t))));
}

// Retrouve l'arête la plus proche d'une sélection mémorisée {p, d}
export function findEdge(edges, sel, tol) {
  let best = null, bd = Infinity;
  for (const ed of edges) {
    const d = distPtSeg(sel.p, ed.A, ed.B);
    const al = sel.d ? Math.abs(dot(ed.e, nrm(sel.d))) : 1;
    const score = d + (1 - al) * tol * 2;
    if (score < bd) { bd = score; best = ed; }
  }
  return best && bd <= tol ? best : null;
}

// Chaîne d'arêtes tangentes (même convexité) à partir d'une arête
export function growChain(edges, start, maxTurnDeg = 40) {
  const byV = new Map();
  for (const ed of edges) for (const v of [ed.a, ed.b]) { if (!byV.has(v)) byV.set(v, []); byV.get(v).push(ed); }
  const cosT = Math.cos((maxTurnDeg * Math.PI) / 180);
  const used = new Set([start]);
  // orienté : liste de [sommet, arête, sens]
  let pts = [start.a, start.b], list = [{ ed: start, fwd: true }];
  const extend = (atEnd) => {
    for (;;) {
      const v = atEnd ? pts[pts.length - 1] : pts[0];
      const lastE = atEnd ? list[list.length - 1] : list[0];
      const dirLast = lastE.fwd ? lastE.ed.e : mul(lastE.ed.e, -1); // sens de parcours
      const cands = (byV.get(v) || []).filter((q) => !used.has(q) && q.convex === start.convex);
      if (cands.length !== 1) return false;
      const q = cands[0];
      const fwd = atEnd ? q.a === v : q.b === v;
      const dq = fwd ? q.e : mul(q.e, -1);
      if (dot(dq, dirLast) < cosT) return false;
      const other = q.a === v ? q.b : q.a;
      used.add(q);
      if (atEnd) { list.push({ ed: q, fwd }); if (other === pts[0]) return true; pts.push(other); }
      else { list.unshift({ ed: q, fwd }); if (other === pts[pts.length - 1]) return true; pts.unshift(other); }
    }
  };
  const closed = extend(true) || extend(false);
  return { list, pts, closed, convex: start.convex, used };
}

// Solide de balayage (outil à retirer ou ajouter) pour une chaîne
function chainTool(chain, V, r, kind) {
  const { list, pts, closed, convex } = chain;
  const s = convex ? 1 : -1, eps = Math.max(0.004, r * 0.004);
  const n = pts.length;
  // repères aux sommets : moyenne des segments adjacents (dans le sens du parcours)
  const segs = list.map(({ ed, fwd }) => ({ e: fwd ? ed.e : mul(ed.e, -1), nL: fwd ? ed.nL : ed.nR, nR: fwd ? ed.nR : ed.nL }));
  const frames = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? segs[(i - 1 + segs.length) % segs.length] : segs[i - 1];
    const next = closed ? segs[i % segs.length] : segs[i];
    const parts = [prev, next].filter(Boolean);
    const e = nrm(parts.reduce((acc, q) => add(acc, q.e), [0, 0, 0]));
    let nL = nrm(parts.reduce((acc, q) => add(acc, q.nL), [0, 0, 0]));
    let nR = nrm(parts.reduce((acc, q) => add(acc, q.nR), [0, 0, 0]));
    // projeter les normales dans le plan perpendiculaire à e
    nL = nrm(sub(nL, mul(e, dot(nL, e)))); nR = nrm(sub(nR, mul(e, dot(nR, e))));
    frames.push({ P: V(pts[i]), e, nL, nR });
  }
  const steps = kind === 'chamfer' ? 1 : Math.max(4, Math.min(24, Math.ceil(r / 0.25)));
  const rings = frames.map(({ P, e, nL, nR }) => {
    // directions dans les faces, perpendiculaires à l'arête
    const dL = nrm(convex ? cross(nL, e) : cross(nL, e)), dR = nrm(cross(e, nR));
    const ca = Math.max(-0.999, Math.min(0.999, dot(dL, dR)));
    const al = Math.acos(ca); // angle du coin (côté arrondi)
    const t = kind === 'chamfer' ? r : r / Math.tan(al / 2);
    const TL = add(P, mul(dL, t)), TR = add(P, mul(dR, t));
    const ring = [];
    if (kind === 'chamfer') ring.push(TL, TR);
    else {
      const b = nrm(add(dL, dR)), O = add(P, mul(b, r / Math.sin(al / 2)));
      const uL = nrm(sub(TL, O)), uR = nrm(sub(TR, O));
      const om = Math.acos(Math.max(-1, Math.min(1, dot(uL, uR))));
      for (let j = 0; j <= steps; j++) {
        const f = j / steps;
        const k1 = Math.sin((1 - f) * om) / Math.sin(om), k2 = Math.sin(f * om) / Math.sin(om);
        ring.push(add(O, mul(add(mul(uL, k1), mul(uR, k2)), r)));
      }
    }
    ring.push(add(TR, mul(nR, s * eps)), add(P, mul(nrm(add(nL, nR)), s * eps * 1.5)), add(TL, mul(nL, s * eps)));
    return ring;
  });
  // prolonger légèrement les extrémités d'une chaîne ouverte
  if (!closed) {
    const ext = (ring, dir) => ring.map((p) => add(p, mul(dir, eps * 2)));
    rings[0] = ext(rings[0], mul(frames[0].e, -1));
    rings[n - 1] = ext(rings[n - 1], frames[n - 1].e);
  }
  const K = rings[0].length;
  const verts = [], tris = [];
  for (const ring of rings) for (const p of ring) verts.push(p);
  const R = closed ? n : n - 1;
  for (let i = 0; i < R; i++) {
    const i2 = (i + 1) % n;
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      const a = i * K + k, b = i * K + k2, c = i2 * K + k2, d = i2 * K + k;
      tris.push([a, b, c], [a, c, d]);
    }
  }
  if (!closed) {
    // bouchons : éventail depuis le point du coin (étoilé)
    const hub = K - 2;
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      if (k === hub || k2 === hub) continue;
      tris.push([hub, k2, k]);
      const o = (n - 1) * K;
      tris.push([o + hub, o + k, o + k2]);
    }
  }
  // orientation : volume positif
  let vol = 0;
  for (const [a, b, c] of tris) vol += dot(verts[a], cross(verts[b], verts[c]));
  if (vol < 0) for (const t of tris) { const q = t[1]; t[1] = t[2]; t[2] = q; }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(verts.flat()), triVerts: Uint32Array.from(tris.flat()) });
  mesh.merge();
  const m = new M.Manifold(mesh);
  if (m.isEmpty()) { m.delete(); throw new Error('Arrondi impossible sur cette arête (rayon trop grand ?)'); }
  return m;
}

// Applique congé / chanfrein ; renvoie un nouveau solide (l'appelant libère l'ancien)
export function filletSolid(solid, sels, r, kind = 'fillet') {
  if (!(r > 0)) throw new Error('Rayon ou distance invalide');
  const { edges, V } = meshEdges(solid);
  if (!edges.length) throw new Error('Aucune arête vive sur ce corps');
  const bb = solid.boundingBox();
  const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  const tol = Math.max(0.3, diag * 0.01);
  const chains = [], taken = new Set();
  let missing = 0;
  for (const s of sels) {
    const ed = findEdge(edges, s, tol);
    if (!ed) { missing++; continue; }
    if (taken.has(ed)) continue;
    const ch = growChain(edges, ed);
    for (const q of ch.used) taken.add(q);
    chains.push(ch);
  }
  if (!chains.length) throw new Error('Arêtes introuvables (la pièce a changé en amont : resélectionnez-les)');
  const cutters = [], fillers = [];
  for (const ch of chains) (ch.convex ? cutters : fillers).push(chainTool(ch, V, r, kind));
  let out = solid;
  const own = [];
  if (cutters.length) { const u = cutters.length > 1 ? M.Manifold.union(cutters) : cutters[0]; out = out.subtract(u); own.push(...cutters); if (cutters.length > 1) own.push(u); }
  if (fillers.length) { const u = fillers.length > 1 ? M.Manifold.union(fillers) : fillers[0]; const o2 = out.add(u); if (out !== solid) out.delete(); out = o2; own.push(...fillers); if (fillers.length > 1) own.push(u); }
  for (const o of own) o.delete();
  return { solid: out, missing, chains: chains.length };
}

// Polylignes des arêtes vives (pour l'affichage / la sélection) et chaîne autour d'une arête
export function edgeChainsForPick(solid, sel) {
  const { edges } = meshEdges(solid);
  const bb = solid.boundingBox();
  const tol = Math.max(0.3, Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) * 0.01);
  const ed = findEdge(edges, sel, tol);
  if (!ed) return null;
  const ch = growChain(edges, ed);
  return { pts: [...ch.used].map((q) => [q.A, q.B]), convex: ch.convex };
}

// Arrondit (ou chanfreine) toutes les arêtes vives d'un corps ; inner = aussi les angles creux
export function filletAll(solid, r, inner = false, kind = 'fillet') {
  if (!(r > 0)) throw new Error('Rayon invalide');
  const { edges, V } = meshEdges(solid);
  if (!edges.length) throw new Error('Aucune arête vive sur ce corps');
  const taken = new Set(), cutters = [], fillers = [];
  for (const ed of edges) {
    if (taken.has(ed) || (!ed.convex && !inner)) continue;
    const ch = growChain(edges, ed);
    for (const q of ch.used) taken.add(q);
    (ch.convex ? cutters : fillers).push(chainTool(ch, V, r, kind));
  }
  let out = solid;
  if (cutters.length) { const u = M.Manifold.union(cutters); out = out.subtract(u); u.delete(); }
  if (fillers.length) { const u = M.Manifold.union(fillers); const o2 = out.add(u); if (out !== solid) out.delete(); out = o2; u.delete(); }
  for (const o of [...cutters, ...fillers]) o.delete();
  return out === solid ? solid.translate([0, 0, 0]) : out;
}
