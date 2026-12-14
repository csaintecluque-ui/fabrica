// Opérations d'édition d'esquisse : suppression, ajuster/couper, congé, chanfrein, symétrie, chaînes
import { eid, addPt, addLine, addArc, addCon } from './build.js';
import { VIRTUAL_PTS } from './solver.js';

const hyp = Math.hypot;
export const refsOf = (c) => ['a', 'b', 'p', 'l', 'c', 'e1', 'e2', 'l1', 'l2', 'p1', 'p2'].map((k) => c[k]).filter(Boolean);
export const entRefs = (e) => (e.t === 'line' ? [e.a, e.b] : e.t === 'arc' ? [e.c, e.a, e.b] : e.t === 'circle' ? [e.c] : e.t === 'text' ? [e.p] : []);
export function posOf(sk, id) { if (VIRTUAL_PTS[id]) return VIRTUAL_PTS[id]; const e = (sk.ents || []).find((q) => q.id === id); return e && e.t === 'pt' ? [e.x, e.y] : null; }
const E = (sk, id) => (sk.ents || []).find((q) => q.id === id);

// Supprime des entités / contraintes et nettoie (points orphelins, contraintes devenues invalides)
export function deleteIds(sk, ids) {
  const del = new Set(ids);
  // supprimer un point supprime les entités qui en dépendent
  for (const e of sk.ents) if (e.t !== 'pt' && entRefs(e).some((r) => del.has(r))) del.add(e.id);
  if (sk.ents.some((e) => e.t === 'offset' && e.src.some((s) => del.has(s)))) for (const e of sk.ents) if (e.t === 'offset' && e.src.some((s) => del.has(s))) del.add(e.id);
  sk.ents = sk.ents.filter((e) => !del.has(e.id));
  sk.shapes = (sk.shapes || []).filter((s) => !del.has(s.id));
  // points orphelins (non utilisés par une entité, ni explicitement voulus)
  const used = new Set();
  for (const e of sk.ents) for (const r of entRefs(e)) used.add(r);
  const orphan = new Set(sk.ents.filter((e) => e.t === 'pt' && !e.solo && !used.has(e.id)).map((e) => e.id));
  sk.ents = sk.ents.filter((e) => !orphan.has(e.id));
  const alive = new Set([...sk.ents.map((e) => e.id), ...Object.keys(VIRTUAL_PTS), 'AX', 'AY']);
  sk.cons = sk.cons.filter((c) => !del.has(c.id) && refsOf(c).every((r) => alive.has(r)));
}

// ---------- intersections ----------
function segInter(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = c[0] - a[0], qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { t, p: [a[0] + rx * t, a[1] + ry * t] };
}
// intersections d'une polyligne avec toutes les autres courbes : [{p, by}] (by = id de la courbe coupante)
function hits(poly, closed, others) {
  const out = [];
  const n = poly.length, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    for (const o of others) {
      const on = o.pts.length, om = o.closed ? on : on - 1;
      for (let j = 0; j < om; j++) { const h = segInter(a, b, o.pts[j], o.pts[(j + 1) % on]); if (h) out.push({ p: h.p, by: o.id, seg: i, t: h.t }); }
    }
  }
  return out;
}
const angOf = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const norm2pi = (a) => { a %= 2 * Math.PI; return a < 0 ? a + 2 * Math.PI : a; };

function attach(sk, ptId, byId) {
  const by = E(sk, byId);
  if (!by) { addCon(sk, { t: 'fix', p: ptId }); return; }
  if (by.t === 'line') addCon(sk, { t: 'onl', p: ptId, l: byId });
  else if (by.t === 'circle' || by.t === 'arc') addCon(sk, { t: 'onc', p: ptId, c: byId });
  else addCon(sk, { t: 'fix', p: ptId });
}
const dropDims = (sk, id, kinds) => { sk.cons = sk.cons.filter((c) => !(c.t === 'dim' && kinds.includes(c.k) && (c.l === id || c.c === id))); };

// Ajuster : supprime le morceau de courbe sous le clic, entre deux intersections
export function trimAt(sk, entId, click, curves) {
  const e = E(sk, entId);
  if (!e) return false;
  const own = curves.filter((c) => c.id === entId);
  const others = curves.filter((c) => c.id !== entId);
  if (e.t === 'line') {
    const A = posOf(sk, e.a), B = posOf(sk, e.b);
    const L2 = (B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2 || 1;
    const tc = ((click[0] - A[0]) * (B[0] - A[0]) + (click[1] - A[1]) * (B[1] - A[1])) / L2;
    const hs = hits([A, B], false, others).filter((h) => h.t > 1e-6 && h.t < 1 - 1e-6).sort((p, q) => p.t - q.t);
    const lo = hs.filter((h) => h.t < tc).pop(), hi = hs.find((h) => h.t > tc);
    if (!lo && !hi) { deleteIds(sk, [entId]); return true; }
    dropDims(sk, entId, ['len']);
    if (!lo) { const x = addPt(sk, hi.p[0], hi.p[1]); e.a = x; attach(sk, x, hi.by); }
    else if (!hi) { const x = addPt(sk, lo.p[0], lo.p[1]); e.b = x; attach(sk, x, lo.by); }
    else {
      const x1 = addPt(sk, lo.p[0], lo.p[1]), x2 = addPt(sk, hi.p[0], hi.p[1]);
      const oldB = e.b; e.b = x1;
      const l2 = addLine(sk, x2, oldB, e.cons ? { cons: true } : {});
      attach(sk, x1, lo.by); attach(sk, x2, hi.by);
      for (const c of sk.cons.filter((q) => (q.t === 'h' || q.t === 'v') && q.l === entId)) addCon(sk, { t: c.t, l: l2 });
      addCon(sk, { t: 'onl', p: x2, l: entId });
    }
    deleteIds(sk, []);
    return true;
  }
  if (e.t === 'circle' || e.t === 'arc') {
    const C = posOf(sk, e.c);
    const poly = own.length ? own[0].pts : [];
    const hs = hits(poly, e.t === 'circle', others).map((h) => ({ ...h, ang: angOf(C, h.p) }));
    const a0 = e.t === 'arc' ? angOf(C, posOf(sk, e.a)) : 0;
    const sweep = e.t === 'arc' ? norm2pi(angOf(C, posOf(sk, e.b)) - a0) || 2 * Math.PI : 2 * Math.PI;
    const rel = (ang) => norm2pi(ang - a0);
    const hc = rel(angOf(C, click));
    const hl = hs.map((h) => ({ ...h, r: rel(h.ang) })).filter((h) => h.r > 1e-6 && h.r < sweep - 1e-6).sort((p, q) => p.r - q.r);
    if (e.t === 'circle') {
      if (hl.length < 2) { deleteIds(sk, [entId]); return true; }
      let lo = hl.filter((h) => h.r < hc).pop() || hl[hl.length - 1];
      let hi = hl.find((h) => h.r > hc) || hl[0];
      const pa = addPt(sk, hi.p[0], hi.p[1]), pb = addPt(sk, lo.p[0], lo.p[1]);
      const r = e.r;
      e.t = 'arc'; e.a = pa; e.b = pb; delete e.r;
      for (const c of sk.cons) if (c.t === 'dim' && c.k === 'dia' && c.c === entId) { c.k = 'rad'; c.val = typeof c.val === 'number' ? c.val / 2 : '(' + c.val + ')/2'; }
      attach(sk, pa, hi.by); attach(sk, pb, lo.by);
      void r;
      return true;
    }
    const lo = hl.filter((h) => h.r < hc).pop(), hi = hl.find((h) => h.r > hc);
    if (!lo && !hi) { deleteIds(sk, [entId]); return true; }
    if (!lo) { const x = addPt(sk, hi.p[0], hi.p[1]); e.a = x; attach(sk, x, hi.by); }
    else if (!hi) { const x = addPt(sk, lo.p[0], lo.p[1]); e.b = x; attach(sk, x, lo.by); }
    else {
      const x1 = addPt(sk, lo.p[0], lo.p[1]), x2 = addPt(sk, hi.p[0], hi.p[1]);
      const oldB = e.b; e.b = x1;
      const a2 = addArc(sk, e.c, x2, oldB, e.cons ? { cons: true } : {});
      attach(sk, x1, lo.by); attach(sk, x2, hi.by);
      addCon(sk, { t: 'eq', e1: entId, e2: a2 });
    }
    deleteIds(sk, []);
    return true;
  }
  if (e.t === 'curve') {
    const P = e.pts, closed = e.closed !== false, n = P.length;
    const cum = [0];
    for (let i = 1; i <= (closed ? n : n - 1); i++) cum.push(cum[i - 1] + hyp(P[i % n][0] - P[i - 1][0], P[i % n][1] - P[i - 1][1]));
    const total = cum[cum.length - 1];
    const sOf = (seg, t) => cum[seg] + t * (cum[seg + 1] - cum[seg]);
    // abscisse du clic
    let sc = 0, bd = Infinity;
    for (let i = 0; i < cum.length - 1; i++) {
      const a = P[i], b = P[(i + 1) % n], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((click[0] - a[0]) * (b[0] - a[0]) + (click[1] - a[1]) * (b[1] - a[1])) / L2));
      const d = hyp(a[0] + (b[0] - a[0]) * t - click[0], a[1] + (b[1] - a[1]) * t - click[1]);
      if (d < bd) { bd = d; sc = sOf(i, t); }
    }
    const hs = hits(P, closed, others).map((h) => ({ ...h, s: sOf(h.seg, h.t) })).filter((h) => h.s > 1e-6 && h.s < total - 1e-6).sort((p, q) => p.s - q.s);
    const sub = (s0, s1) => {
      const out = [];
      const at = (s) => { let i = 0; while (i < cum.length - 2 && cum[i + 1] < s) i++; const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1); const a = P[i], b = P[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
      out.push(at(s0));
      for (let i = 0; i < cum.length; i++) if (cum[i] > s0 && cum[i] < s1) out.push(P[i % n]);
      out.push(at(s1));
      return out;
    };
    let pieces = [];
    if (closed) {
      if (hs.length < 2) { deleteIds(sk, [entId]); return true; }
      const lo = hs.filter((h) => h.s < sc).pop() || hs[hs.length - 1], hi = hs.find((h) => h.s > sc) || hs[0];
      // garder de hi à lo (en faisant le tour)
      pieces = hi.s < lo.s ? [sub(hi.s, lo.s)] : [[...sub(hi.s, total), ...sub(0, lo.s).slice(1)]];
    } else {
      const lo = hs.filter((h) => h.s < sc).pop(), hi = hs.find((h) => h.s > sc);
      if (!lo && !hi) { deleteIds(sk, [entId]); return true; }
      if (lo) pieces.push(sub(0, lo.s));
      if (hi) pieces.push(sub(hi.s, total));
    }
    const base = { t: 'curve', closed: false, ...(e.cons ? { cons: true } : {}), ...(e.ref ? { ref: true } : {}) };
    deleteIds(sk, [entId]);
    for (const pc of pieces) if (pc.length >= 2) sk.ents.push({ id: eid('v'), ...base, pts: pc });
    return true;
  }
  return false;
}

// Lignes qui partagent un point (coin)
export function cornerLines(sk, ptId) {
  return sk.ents.filter((e) => e.t === 'line' && !e.cons && (e.a === ptId || e.b === ptId));
}

// Congé (arc tangent) ou chanfrein au coin entre deux lignes
export function filletCorner(sk, ptId, r, kind = 'fillet') {
  const ls = cornerLines(sk, ptId);
  if (ls.length !== 2) throw new Error('Touchez un coin entre deux lignes');
  const P = posOf(sk, ptId);
  const [L1, L2] = ls;
  const far = (l) => (l.a === ptId ? l.b : l.a);
  const A = posOf(sk, far(L1)), B = posOf(sk, far(L2));
  const u1 = [(A[0] - P[0]) / hyp(A[0] - P[0], A[1] - P[1]), (A[1] - P[1]) / hyp(A[0] - P[0], A[1] - P[1])];
  const u2 = [(B[0] - P[0]) / hyp(B[0] - P[0], B[1] - P[1]), (B[1] - P[1]) / hyp(B[0] - P[0], B[1] - P[1])];
  const th = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
  if (th < 0.01 || th > Math.PI - 0.01) throw new Error('Lignes alignées : pas de coin');
  const t = kind === 'chamfer' ? r : r / Math.tan(th / 2);
  if (t >= hyp(A[0] - P[0], A[1] - P[1]) - 1e-6 || t >= hyp(B[0] - P[0], B[1] - P[1]) - 1e-6) throw new Error('Rayon trop grand pour ces lignes');
  const T1 = [P[0] + u1[0] * t, P[1] + u1[1] * t], T2 = [P[0] + u2[0] * t, P[1] + u2[1] * t];
  const t1 = addPt(sk, T1[0], T1[1]), t2 = addPt(sk, T2[0], T2[1]);
  // la ligne gardée va du point de tangence à l'autre extrémité
  const fA = far(L1), fB = far(L2);
  if (L1.a === ptId) L1.a = t1; else L1.b = t1;
  if (L2.a === ptId) L2.a = t2; else L2.b = t2;
  // les cotes de longueur visent désormais le coin virtuel
  for (const c of sk.cons) if (c.t === 'dim' && c.k === 'len' && (c.l === L1.id || c.l === L2.id)) { const fe = c.l === L1.id ? fA : fB; c.k = 'dist'; c.a = ptId; c.b = fe; delete c.l; }
  // le coin virtuel reste (cotes et contraintes existantes) en construction
  const pe = E(sk, ptId); pe.cons = true; pe.solo = true;
  addCon(sk, { t: 'onl', p: ptId, l: L1.id }); addCon(sk, { t: 'onl', p: ptId, l: L2.id });
  if (kind === 'chamfer') {
    addLine(sk, t1, t2);
    addCon(sk, { t: 'dim', k: 'dist', a: ptId, b: t1, val: +r.toFixed(3) });
    addCon(sk, { t: 'dim', k: 'dist', a: ptId, b: t2, val: +r.toFixed(3) });
    return;
  }
  const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = hyp(bis[0], bis[1]);
  const O = [P[0] + (bis[0] / bl) * (r / Math.sin(th / 2)), P[1] + (bis[1] / bl) * (r / Math.sin(th / 2))];
  const c = addPt(sk, O[0], O[1]);
  const cr = (T1[0] - O[0]) * (T2[1] - O[1]) - (T1[1] - O[1]) * (T2[0] - O[0]);
  const arc = cr > 0 ? addArc(sk, c, t1, t2) : addArc(sk, c, t2, t1);
  addCon(sk, { t: 'tan', e1: L1.id, e2: arc }); addCon(sk, { t: 'tan', e1: L2.id, e2: arc });
  addCon(sk, { t: 'dim', k: 'rad', c: arc, val: +r.toFixed(3) });
}

// Symétrie d'entités par rapport à une ligne (contrainte de symétrie sur chaque point)
export function mirrorEnts(sk, ids, lineId) {
  const L = lineId === 'AX' ? { a: 'O', b: 'OX' } : lineId === 'AY' ? { a: 'O', b: 'OY' } : E(sk, lineId);
  const A = posOf(sk, L.a), B = posOf(sk, L.b);
  const d = [B[0] - A[0], B[1] - A[1]], dl = hyp(d[0], d[1]) || 1, u = [d[0] / dl, d[1] / dl];
  const refl = (p) => { const v = [p[0] - A[0], p[1] - A[1]], k = v[0] * u[0] + v[1] * u[1]; return [2 * (A[0] + u[0] * k) - p[0], 2 * (A[1] + u[1] * k) - p[1]]; };
  const pmap = new Map();
  const mp = (pid) => {
    if (pmap.has(pid)) return pmap.get(pid);
    const p = posOf(sk, pid);
    // point déjà sur l'axe : on le réutilise
    const v = [p[0] - A[0], p[1] - A[1]];
    if (Math.abs(v[0] * u[1] - v[1] * u[0]) < 1e-6 || VIRTUAL_PTS[pid]) { pmap.set(pid, pid); return pid; }
    const q = refl(p), id = addPt(sk, q[0], q[1]);
    addCon(sk, { t: 'sym', p1: pid, p2: id, l: lineId });
    pmap.set(pid, id);
    return id;
  };
  const made = [];
  for (const id of ids) {
    const e = E(sk, id);
    if (!e || id === lineId) continue;
    const ex = e.cons ? { cons: true } : {};
    if (e.t === 'line') made.push(addLine(sk, mp(e.a), mp(e.b), ex));
    else if (e.t === 'arc') { const n2 = addArc(sk, mp(e.c), mp(e.b), mp(e.a), ex); addCon(sk, { t: 'eq', e1: id, e2: n2 }); made.push(n2); }
    else if (e.t === 'circle') { const n2 = eid('k'); sk.ents.push({ id: n2, t: 'circle', c: mp(e.c), r: e.r, ...ex }); addCon(sk, { t: 'eq', e1: id, e2: n2 }); made.push(n2); }
    else if (e.t === 'curve') { const n2 = eid('v'); sk.ents.push({ ...JSON.parse(JSON.stringify(e)), id: n2, pts: e.pts.map(refl).reverse() }); made.push(n2); }
    else if (e.t === 'pt') made.push(mp(id));
  }
  return made;
}

// Entités reliées (par points partagés) à une entité : chaîne ou boucle
export function chainOf(sk, entId) {
  const e = E(sk, entId);
  if (!e || (e.t !== 'line' && e.t !== 'arc')) return [entId];
  const ends = (q) => (q.t === 'line' ? [q.a, q.b] : [q.a, q.b]);
  const out = new Set([entId]), st = [e];
  while (st.length) {
    const q = st.pop();
    for (const p of ends(q)) for (const o of sk.ents) if ((o.t === 'line' || o.t === 'arc') && !out.has(o.id) && !!o.cons === !!e.cons && ends(o).includes(p)) { out.add(o.id); st.push(o); }
  }
  return [...out];
}
