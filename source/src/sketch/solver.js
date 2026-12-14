// Fabrica — solveur de contraintes d'esquisse (Gauss-Newton à norme minimale, amorti)
// Variables : coordonnées des points libres et rayons des cercles.
// Les cotes acceptent des expressions (paramètres nommés).
import { N } from '../expr.js';

export const VIRTUAL_PTS = { O: [0, 0], OX: [1, 0], OY: [0, 1] };
export const VIRTUAL_LINES = { AX: { a: 'O', b: 'OX' }, AY: { a: 'O', b: 'OY' } };

const hyp = Math.hypot;
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ---------- construction du système ----------
export function buildSystem(sk, scope = {}, opts = {}) {
  const ents = sk.ents || [], cons = sk.cons || [];
  const E = new Map(ents.map((e) => [e.id, e]));
  const x = [], w = [];
  const ix = new Map(), ir = new Map();
  const fixedPts = new Set();
  for (const c of cons) if (c.t === 'fix' && E.get(c.p)) fixedPts.add(c.p);
  for (const e of ents) {
    if (e.t === 'pt') {
      if (e.fixed || e.ref || fixedPts.has(e.id)) continue;
      ix.set(e.id, x.length); x.push(+e.x || 0, +e.y || 0); w.push(1, 1);
    } else if (e.t === 'circle') {
      ir.set(e.id, x.length); x.push(Math.max(1e-6, +e.r || 1)); w.push(1);
    }
  }
  if (opts.drag) for (const id of opts.drag) { const i = ix.get(id); if (i != null) { w[i] = 1e-4; w[i + 1] = 1e-4; } }
  const fixedVal = (id) => {
    if (VIRTUAL_PTS[id]) return VIRTUAL_PTS[id];
    const e = E.get(id);
    if (!e) return null;
    const c = cons.find((q) => q.t === 'fix' && q.p === id);
    if (c && c.x != null) return [+c.x, +c.y];
    return [+e.x || 0, +e.y || 0];
  };
  const P = (X, id) => { const i = ix.get(id); return i != null ? [X[i], X[i + 1]] : fixedVal(id); };
  const pvars = (id) => { const i = ix.get(id); return i != null ? [i, i + 1] : []; };
  const lineOf = (id) => VIRTUAL_LINES[id] || (E.get(id) && E.get(id).t === 'line' ? E.get(id) : null);
  const circOf = (id) => { const e = E.get(id); return e && (e.t === 'circle' || e.t === 'arc') ? e : null; };
  const R = (X, id) => { const e = E.get(id); if (e.t === 'circle') { const i = ir.get(id); return i != null ? X[i] : +e.r; } const c = P(X, e.c), a = P(X, e.a); return hyp(a[0] - c[0], a[1] - c[1]); };
  const cvars = (id) => { const e = E.get(id); if (e.t === 'circle') return [...pvars(e.c), ...(ir.has(id) ? [ir.get(id)] : [])]; return [...pvars(e.c), ...pvars(e.a)]; };
  const lvars = (id) => { const l = lineOf(id); return [...pvars(l.a), ...pvars(l.b)]; };
  const D = (X, id) => { const l = lineOf(id); const a = P(X, l.a), b = P(X, l.b); return [a, b, b[0] - a[0], b[1] - a[1]]; };

  const rows = []; // {id, vars, f(X)->[...], dim}
  const bad = new Set();
  const add = (c, vars, f) => rows.push({ id: c.id, vars: [...new Set(vars)], f });
  // contraintes implicites : arcs (rayon constant)
  for (const e of ents) {
    if (e.t !== 'arc' || !E.get(e.c) || !E.get(e.a) || !E.get(e.b)) continue;
    add({ id: '_arc' + e.id }, [...pvars(e.c), ...pvars(e.a), ...pvars(e.b)], (X) => { const c = P(X, e.c), a = P(X, e.a), b = P(X, e.b); return [hyp(b[0] - c[0], b[1] - c[1]) - hyp(a[0] - c[0], a[1] - c[1])]; });
  }
  const val = (c, def = NaN) => { const v = N(c.val, scope, def); if (!isFinite(v)) bad.add(c.id); return v; };
  const ptOk = (id) => !!(VIRTUAL_PTS[id] || (E.get(id) && E.get(id).t === 'pt'));
  for (const c of cons) {
    try {
      switch (c.t) {
        case 'fix': break;
        case 'coin': if (!ptOk(c.a) || !ptOk(c.b)) throw 0; add(c, [...pvars(c.a), ...pvars(c.b)], (X) => { const a = P(X, c.a), b = P(X, c.b); return [a[0] - b[0], a[1] - b[1]]; }); break;
        case 'onl': if (!ptOk(c.p) || !lineOf(c.l)) throw 0; add(c, [...pvars(c.p), ...lvars(c.l)], (X) => { const [a, , dx, dy] = D(X, c.l), p = P(X, c.p), L = hyp(dx, dy) || 1e-12; return [(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / L]; }); break;
        case 'onc': if (!ptOk(c.p) || !circOf(c.c)) throw 0; add(c, [...pvars(c.p), ...cvars(c.c)], (X) => { const ce = P(X, circOf(c.c).c), p = P(X, c.p); return [hyp(p[0] - ce[0], p[1] - ce[1]) - R(X, c.c)]; }); break;
        case 'h': case 'v': {
          const k = c.t === 'h' ? 1 : 0;
          if (c.l) { if (!lineOf(c.l)) throw 0; add(c, lvars(c.l), (X) => { const [a, b] = D(X, c.l); return [a[k] - b[k]]; }); }
          else { if (!ptOk(c.a) || !ptOk(c.b)) throw 0; add(c, [...pvars(c.a), ...pvars(c.b)], (X) => [P(X, c.a)[k] - P(X, c.b)[k]]); }
          break;
        }
        case 'par': case 'perp': {
          if (!lineOf(c.l1) || !lineOf(c.l2)) throw 0;
          add(c, [...lvars(c.l1), ...lvars(c.l2)], (X) => { const [, , ax, ay] = D(X, c.l1), [, , bx, by] = D(X, c.l2); const n = (hyp(ax, ay) * hyp(bx, by)) || 1e-12; return [c.t === 'par' ? (ax * by - ay * bx) / n : (ax * bx + ay * by) / n]; });
          break;
        }
        case 'eq': {
          const l1 = lineOf(c.e1), l2 = lineOf(c.e2);
          if (l1 && l2) add(c, [...lvars(c.e1), ...lvars(c.e2)], (X) => { const [, , ax, ay] = D(X, c.e1), [, , bx, by] = D(X, c.e2); return [hyp(ax, ay) - hyp(bx, by)]; });
          else if (circOf(c.e1) && circOf(c.e2)) add(c, [...cvars(c.e1), ...cvars(c.e2)], (X) => [R(X, c.e1) - R(X, c.e2)]);
          else throw 0;
          break;
        }
        case 'tan': {
          let lid = lineOf(c.e1) ? c.e1 : lineOf(c.e2) ? c.e2 : null;
          const cid = lid === c.e1 ? c.e2 : lid === c.e2 ? c.e1 : null;
          if (lid && circOf(cid)) {
            const l = lineOf(lid), ce = circOf(cid);
            const shared = ce.t === 'arc' ? [l.a, l.b].find((q) => q === ce.a || q === ce.b) : null;
            if (shared) add(c, [...lvars(lid), ...cvars(cid), ...(ce.t === 'arc' ? pvars(ce.b) : [])], (X) => { const [, , dx, dy] = D(X, lid), C = P(X, ce.c), S = P(X, shared); const vx = S[0] - C[0], vy = S[1] - C[1]; return [(dx * vx + dy * vy) / ((hyp(dx, dy) * hyp(vx, vy)) || 1e-12)]; });
            else add(c, [...lvars(lid), ...cvars(cid), ...(ce.t === 'arc' ? pvars(ce.b) : [])], (X) => { const [a, , dx, dy] = D(X, lid), C = P(X, ce.c), L = hyp(dx, dy) || 1e-12; return [(c.s || 1) * (dx * (C[1] - a[1]) - dy * (C[0] - a[0])) / L - R(X, cid)]; });
          } else if (circOf(c.e1) && circOf(c.e2)) {
            const a1 = circOf(c.e1), a2 = circOf(c.e2);
            const shared = a1.t === 'arc' && a2.t === 'arc' ? [a1.a, a1.b].find((q) => q === a2.a || q === a2.b) : null;
            const vars = [...cvars(c.e1), ...cvars(c.e2), ...(a1.t === 'arc' ? pvars(a1.b) : []), ...(a2.t === 'arc' ? pvars(a2.b) : [])];
            if (shared) add(c, vars, (X) => { const S = P(X, shared), C1 = P(X, a1.c), C2 = P(X, a2.c); const ux = S[0] - C1[0], uy = S[1] - C1[1], vx = S[0] - C2[0], vy = S[1] - C2[1]; return [(ux * vy - uy * vx) / ((hyp(ux, uy) * hyp(vx, vy)) || 1e-12)]; });
            else add(c, vars, (X) => { const C1 = P(X, a1.c), C2 = P(X, a2.c), d = hyp(C1[0] - C2[0], C1[1] - C2[1]); return [c.k === 'int' ? d - Math.abs(R(X, c.e1) - R(X, c.e2)) : d - R(X, c.e1) - R(X, c.e2)]; });
          } else throw 0;
          break;
        }
        case 'mid': if (!ptOk(c.p) || !lineOf(c.l)) throw 0; add(c, [...pvars(c.p), ...lvars(c.l)], (X) => { const [a, b] = D(X, c.l), p = P(X, c.p); return [p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2]; }); break;
        case 'sym': {
          if (!ptOk(c.p1) || !ptOk(c.p2) || !lineOf(c.l)) throw 0;
          add(c, [...pvars(c.p1), ...pvars(c.p2), ...lvars(c.l)], (X) => {
            const [a, , dx, dy] = D(X, c.l), p = P(X, c.p1), q = P(X, c.p2), L = hyp(dx, dy) || 1e-12;
            const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
            return [(dx * (my - a[1]) - dy * (mx - a[0])) / L, ((q[0] - p[0]) * dx + (q[1] - p[1]) * dy) / L];
          });
          break;
        }
        case 'dim': {
          const v = val(c);
          if (!isFinite(v)) break;
          const s = c.s || 1;
          switch (c.k) {
            case 'dist': add(c, [...pvars(c.a), ...pvars(c.b)], (X) => { const a = P(X, c.a), b = P(X, c.b); return [hyp(b[0] - a[0], b[1] - a[1]) - v]; }); break;
            case 'dx': add(c, [...pvars(c.a), ...pvars(c.b)], (X) => [P(X, c.b)[0] - P(X, c.a)[0] - s * v]); break;
            case 'dy': add(c, [...pvars(c.a), ...pvars(c.b)], (X) => [P(X, c.b)[1] - P(X, c.a)[1] - s * v]); break;
            case 'len': if (!lineOf(c.l)) throw 0; add(c, lvars(c.l), (X) => { const [, , dx, dy] = D(X, c.l); return [hyp(dx, dy) - v]; }); break;
            case 'pld': if (!lineOf(c.l)) throw 0; add(c, [...pvars(c.p), ...lvars(c.l)], (X) => { const [a, , dx, dy] = D(X, c.l), p = P(X, c.p), L = hyp(dx, dy) || 1e-12; return [s * (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / L - v]; }); break;
            case 'dia': if (!circOf(c.c)) throw 0; add(c, cvars(c.c), (X) => [2 * R(X, c.c) - v]); break;
            case 'rad': if (!circOf(c.c)) throw 0; add(c, cvars(c.c), (X) => [R(X, c.c) - v]); break;
            case 'ang': {
              if (!lineOf(c.l1) || !lineOf(c.l2)) throw 0;
              const t = (s * v * Math.PI) / 180;
              add(c, [...lvars(c.l1), ...lvars(c.l2)], (X) => { const [, , ax, ay] = D(X, c.l1), [, , bx, by] = D(X, c.l2); return [wrapPi(Math.atan2(ax * by - ay * bx, ax * bx + ay * by) - t)]; });
              break;
            }
            default: throw 0;
          }
          break;
        }
        default: break;
      }
    } catch (err) { bad.add(c.id); }
  }
  return { x, w, ix, ir, rows, bad, E, P, R };
}

// Jacobienne creuse par différences finies : J[i] = [[var, valeur], ...]
function sparseJac(rows, X) {
  const J = [];
  for (const r of rows) {
    const k = r.f(X).length, block = Array.from({ length: k }, () => []);
    for (const j of r.vars) {
      const h = 1e-7 * Math.max(1, Math.abs(X[j])), o = X[j];
      X[j] = o + h; const fp = r.f(X);
      X[j] = o - h; const fm = r.f(X);
      X[j] = o;
      for (let q = 0; q < k; q++) { const v = (fp[q] - fm[q]) / (2 * h); if (v !== 0) block[q].push([j, v]); }
    }
    for (const b of block) J.push(b);
  }
  return J;
}
function denseJac(rows, X, m) {
  const n = X.length, J = Array.from({ length: m }, () => new Float64Array(n));
  sparseJac(rows, X).forEach((row, i) => { for (const [j, v] of row) J[i][j] = v; });
  return J;
}

function cholSolve(A, b) {
  const n = b.length, L = A.map((r) => Float64Array.from(r));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = L[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) { if (s <= 1e-300) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * y[k]; y[i] = s / L[i][i]; }
  return y;
}

const norm2 = (r) => r.reduce((s, v) => s + v * v, 0);
const maxAbs = (r) => r.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
const resOf = (rows, X) => { const out = []; for (const r of rows) for (const q of r.f(X)) out.push(q); return out; };

// Résolution d'un sous-système indépendant (LM sur la formulation à norme minimale)
function solveGroup(rows, X, Winv, opts) {
  const tol = opts.tol || 1e-9;
  let r = resOf(rows, X);
  const m = r.length;
  let mu = 1e-9, it = 0;
  for (; it < (opts.maxIt || 60); it++) {
    if (maxAbs(r) < tol) break;
    const J = sparseJac(rows, X);
    const byVar = new Map();
    J.forEach((row, i) => { for (const [k, v] of row) { let l = byVar.get(k); if (!l) byVar.set(k, (l = [])); l.push([i, v]); } });
    const A = Array.from({ length: m }, () => new Float64Array(m));
    for (const [k, l] of byVar) { const wk = Winv[k]; for (const [i, vi] of l) for (const [j, vj] of l) A[i][j] += vi * vj * wk; }
    let improved = false;
    const f0 = norm2(r);
    for (let tries = 0; tries < 8; tries++) {
      const Ad = A.map((row, i) => { const q = Float64Array.from(row); q[i] += mu * (1 + row[i]); return q; });
      const y = cholSolve(Ad, r);
      if (!y) { mu *= 10; continue; }
      const Xn = X.slice();
      J.forEach((row, i) => { const yi = y[i]; if (yi) for (const [k, v] of row) Xn[k] -= Winv[k] * v * yi; });
      const rn = resOf(rows, Xn);
      if (norm2(rn) < f0 || maxAbs(rn) < tol) { for (const k of byVar.keys()) X[k] = Xn[k]; r = rn; mu = Math.max(1e-12, mu * 0.3); improved = true; break; }
      mu *= 10;
    }
    if (!improved) break;
  }
  return { res: maxAbs(r), it };
}

export function solveSystem(sys, opts = {}) {
  const X = sys.x.slice(), n = X.length;
  const Winv = sys.w.map((v) => 1 / v);
  // groupes indépendants (union-find sur les variables partagées)
  const par = Array.from({ length: sys.rows.length }, (_, i) => i);
  const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const owner = new Map();
  sys.rows.forEach((r, i) => { for (const v of r.vars) { if (owner.has(v)) { const a = find(i), b = find(owner.get(v)); if (a !== b) par[a] = b; } else owner.set(v, i); } });
  const groups = new Map();
  sys.rows.forEach((r, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  let res = 0, it = 0;
  const badRows = [];
  for (const rows of groups.values()) {
    const g = solveGroup(rows, X, Winv, opts);
    if (g.res > 1e-6) badRows.push(...rows.map((r) => r.id));
    res = Math.max(res, g.res); it = Math.max(it, g.it);
  }
  return { X, ok: res < 1e-6, res, it, badRows };
}

// Analyse des degrés de liberté : quelles variables restent libres ?
export function freeVars(sys, X) {
  const r = resOf(sys.rows, X), m = r.length, n = X.length;
  if (!n) return new Set();
  if (!m) return new Set(Array.from({ length: n }, (_, i) => i));
  const J = denseJac(sys.rows, X, m).map((row) => Array.from(row));
  const piv = [];
  let row = 0;
  const scale = Math.max(1e-9, ...J.map((rw) => maxAbs(rw)));
  for (let col = 0; col < n && row < m; col++) {
    let best = row, bv = Math.abs(J[row][col]);
    for (let i = row + 1; i < m; i++) if (Math.abs(J[i][col]) > bv) { bv = Math.abs(J[i][col]); best = i; }
    if (bv < 1e-8 * scale) continue;
    [J[row], J[best]] = [J[best], J[row]];
    const p = J[row][col];
    for (let k = col; k < n; k++) J[row][k] /= p;
    for (let i = 0; i < m; i++) { if (i === row) continue; const f = J[i][col]; if (f) for (let k = col; k < n; k++) J[i][k] -= f * J[row][k]; }
    piv.push(col); row++;
  }
  const pivSet = new Set(piv), free = new Set();
  const freeCols = [];
  for (let c = 0; c < n; c++) if (!pivSet.has(c)) { freeCols.push(c); free.add(c); }
  piv.forEach((pc, i) => { for (const fc of freeCols) if (Math.abs(J[i][fc]) > 1e-7) { free.add(pc); break; } });
  return free;
}

// Résout l'esquisse : renvoie positions et rayons (sans modifier l'objet)
export function solveSketch(sk, scope = {}, opts = {}) {
  const sys = buildSystem(sk, scope, opts);
  const sol = solveSystem(sys, opts);
  const pos = new Map(), rad = new Map();
  for (const e of sk.ents || []) {
    if (e.t === 'pt') pos.set(e.id, sys.P(sol.X, e.id));
    else if (e.t === 'circle') rad.set(e.id, sys.R(sol.X, e.id));
  }
  for (const k in VIRTUAL_PTS) pos.set(k, VIRTUAL_PTS[k]);
  let free = null;
  if (opts.dof) {
    const fv = freeVars(sys, sol.X);
    free = new Set();
    for (const [id, i] of sys.ix) if (fv.has(i) || fv.has(i + 1)) free.add(id);
    for (const [id, i] of sys.ir) if (fv.has(i)) free.add(id);
  }
  return { pos, rad, ok: sol.ok, res: sol.res, bad: sys.bad, free, it: sol.it, conflict: new Set(sol.badRows) };
}

// Applique une solution à l'esquisse (édition)
export function applySolution(sk, sol) {
  for (const e of sk.ents || []) {
    if (e.t === 'pt' && sol.pos.has(e.id)) { const p = sol.pos.get(e.id); e.x = p[0]; e.y = p[1]; }
    else if (e.t === 'circle' && sol.rad.has(e.id)) e.r = sol.rad.get(e.id);
  }
}

// Valeur actuelle mesurée d'une cote (pour créer une cote ou afficher)
export function measureDim(sk, c, pos, rad) {
  const E = new Map((sk.ents || []).map((e) => [e.id, e]));
  const P = (id) => pos.get(id) || VIRTUAL_PTS[id];
  const lineOf = (id) => VIRTUAL_LINES[id] || E.get(id);
  const R = (id) => { const e = E.get(id); if (e.t === 'circle') return rad.get(id) ?? e.r; const ce = P(e.c), a = P(e.a); return hyp(a[0] - ce[0], a[1] - ce[1]); };
  const d = (id) => { const l = lineOf(id), a = P(l.a), b = P(l.b); return [a, b, b[0] - a[0], b[1] - a[1]]; };
  switch (c.k) {
    case 'dist': { const a = P(c.a), b = P(c.b); return { v: hyp(b[0] - a[0], b[1] - a[1]) }; }
    case 'dx': { const v = P(c.b)[0] - P(c.a)[0]; return { v: Math.abs(v), s: v < 0 ? -1 : 1 }; }
    case 'dy': { const v = P(c.b)[1] - P(c.a)[1]; return { v: Math.abs(v), s: v < 0 ? -1 : 1 }; }
    case 'len': { const [, , dx, dy] = d(c.l); return { v: hyp(dx, dy) }; }
    case 'pld': { const [a, , dx, dy] = d(c.l), p = P(c.p), L = hyp(dx, dy) || 1e-12; const v = (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / L; return { v: Math.abs(v), s: v < 0 ? -1 : 1 }; }
    case 'dia': return { v: 2 * R(c.c) };
    case 'rad': return { v: R(c.c) };
    case 'ang': { const [, , ax, ay] = d(c.l1), [, , bx, by] = d(c.l2); const a = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180 / Math.PI; return { v: Math.abs(a), s: a < 0 ? -1 : 1 }; }
    default: return { v: 0 };
  }
}
