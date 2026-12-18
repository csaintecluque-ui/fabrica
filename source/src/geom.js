// Moteur géométrique v2 : document paramétrique -> corps (solides Manifold)
import { M, initKernel } from './kernel.js';
import { evalExpr, N } from './expr.js';
import { sketchProfile, evalSketch, chosenRegions } from './sketch/model.js';
import { buildGen } from './gens.js';
import { unpackMesh, meshToManifold } from './importers.js';
import { loftSolid, sweepSolid, chainPath } from './organic.js';
import { arena, pathPoints, shapePolys, profilePolys, legacyProfileCS } from './sketch/legacy.js';
import { filletSolid, filletAll } from './fillet.js';
import { toSTL } from './export.js';

export { pathPoints, shapePolys, profilePolys };
export async function initGeom() { return initKernel(); }

export const BODY_COLORS = ['#5b7088', '#b5653a', '#4f8a5b', '#8a5b9c', '#c49a2c', '#3f8a8f', '#9c4f5b', '#6b7a3a'];

// ---------- Paramètres ----------
export function evalParams(params = []) {
  const scope = {}, errors = {};
  let pending = params.filter((p) => p.name);
  const names = new Set(pending.map((p) => p.name));
  for (let pass = 0; pass <= params.length && pending.length; pass++) {
    const next = [];
    for (const p of pending) {
      try { scope[p.name] = evalExpr(String(p.value), scope); delete errors[p.name]; }
      catch (e) {
        const m = /Paramètre inconnu\s*:\s*(\S+)/.exec(e.message || '');
        errors[p.name] = e.message;
        if (m && names.has(m[1]) && m[1] !== p.name && !(m[1] in scope)) next.push(p);
        else scope[p.name] = NaN;
      }
    }
    if (next.length === pending.length) { for (const p of next) { errors[p.name] = 'Référence circulaire ou paramètre invalide'; scope[p.name] = NaN; } break; }
    pending = next;
  }
  return { scope, errors };
}

// ---------- Plans ----------
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function basePlane(name) {
  if (name === 'xy') return { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
  if (name === 'xz') return { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] };
  return { o: [0, 0, 0], u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] };
}
export function planeFromNormal(n0, o) {
  const n = norm(n0);
  let u, v;
  if (Math.abs(n[2]) > 0.99) { u = [1, 0, 0]; v = cross(n, u); }
  else { const up = [0, 0, 1], k = dot(up, n); v = norm([up[0] - k * n[0], up[1] - k * n[1], up[2] - k * n[2]]); u = cross(v, n); }
  return { o: [...o], u: norm(u), v: norm(v), n };
}
export const matLocalToWorld = (pl) => [pl.u[0], pl.u[1], pl.u[2], 0, pl.v[0], pl.v[1], pl.v[2], 0, pl.n[0], pl.n[1], pl.n[2], 0, pl.o[0], pl.o[1], pl.o[2], 1];
export const matWorldToLocal = (pl) => [pl.u[0], pl.v[0], pl.n[0], 0, pl.u[1], pl.v[1], pl.n[1], 0, pl.u[2], pl.v[2], pl.n[2], 0, -dot(pl.u, pl.o), -dot(pl.v, pl.o), -dot(pl.n, pl.o), 1];
export const local2world = (pl, x, y, z = 0) => [pl.o[0] + pl.u[0] * x + pl.v[0] * y + pl.n[0] * z, pl.o[1] + pl.u[1] * x + pl.v[1] * y + pl.n[1] * z, pl.o[2] + pl.u[2] * x + pl.v[2] * y + pl.n[2] * z];
export const world2local = (pl, p) => { const d = [p[0] - pl.o[0], p[1] - pl.o[1], p[2] - pl.o[2]]; return [dot(d, pl.u), dot(d, pl.v), dot(d, pl.n)]; };

// rotation d'angle a (°) autour de l'axe (c, d) -> matrice 4x4 (colonnes)
export function rotAxisMat(c, d, deg) {
  const [x, y, z] = norm(d), a = (deg * Math.PI) / 180, C = Math.cos(a), S = Math.sin(a), t = 1 - C;
  const R = [[t * x * x + C, t * x * y - S * z, t * x * z + S * y], [t * x * y + S * z, t * y * y + C, t * y * z - S * x], [t * x * z - S * y, t * y * z + S * x, t * z * z + C]];
  const tr = [0, 1, 2].map((i) => c[i] - (R[i][0] * c[0] + R[i][1] * c[1] + R[i][2] * c[2]));
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, tr[0], tr[1], tr[2], 1];
}
// rotation qui amène le vecteur a sur b (autour du centre c)
export function alignMat(a, b, c) {
  const an = norm(a), bn = norm(b), ax = cross(an, bn), s = Math.hypot(...ax), co = dot(an, bn);
  if (s < 1e-9) { if (co > 0) return null; const perp = Math.abs(an[0]) < 0.9 ? cross(an, [1, 0, 0]) : cross(an, [0, 1, 0]); return rotAxisMat(c, perp, 180); }
  return rotAxisMat(c, ax, (Math.atan2(s, co) * 180) / Math.PI);
}

// ---------- Outil (extrusion / révolution) ----------
function revolveAxis(sk, f, sc) {
  const ax = f.axis || 'V';
  if (ax === 'V') return { A: [0, 0], d: [0, 1] };
  if (ax === 'H') return { A: [0, 0], d: [1, 0] };
  const e = (sk.ents || []).find((q) => q.id === ax && q.t === 'line');
  if (!e) throw new Error('Axe de révolution introuvable');
  const pos = evalSketch(sk, sc).sol.pos, a = pos.get(e.a), b = pos.get(e.b);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { A: a, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
}

export function buildTool(sk, f, sc) {
  const cs = sketchProfile(sk, sc, f.regions || null);
  if (!cs) return null;
  const { T, free } = arena();
  T(cs);
  try {
    const pl = sk.plane;
    if (f.kind === 'revolve') {
      const ang = Math.max(1, Math.min(360, N(f.angle, sc, 360)));
      const { A, d } = revolveAxis(sk, f, sc);
      // repère de l'axe : Y local = axe, X local = perpendiculaire (côté du profil)
      const e1 = [d[1], -d[0]];
      const mat2 = [e1[0], d[0], 0, e1[1], d[1], 0, -(e1[0] * A[0] + e1[1] * A[1]), -(d[0] * A[0] + d[1] * A[1]), 1];
      let q = T(cs.transform(mat2));
      let flip = false;
      const b = q.bounds();
      if (b.max[0] <= 1e-6) { q = T(q.mirror([1, 0])); flip = true; }
      else if (b.min[0] < -1e-6) {
        const half = T(M.CrossSection.square([Math.max(1, b.max[0]) + 1, (b.max[1] - b.min[1]) + 2]).translate([0, b.min[1] - 1]));
        q = T(q.intersect(half));
        if (q.isEmpty()) throw new Error('Le profil doit être d’un seul côté de l’axe');
      }
      const raw = T(M.Manifold.revolve(q, 96, ang));
      const ex = flip ? [-e1[0], -e1[1]] : e1;
      const U = [ex[0] * pl.u[0] + ex[1] * pl.v[0], ex[0] * pl.u[1] + ex[1] * pl.v[1], ex[0] * pl.u[2] + ex[1] * pl.v[2]];
      const Vd = [d[0] * pl.u[0] + d[1] * pl.v[0], d[0] * pl.u[1] + d[1] * pl.v[1], d[0] * pl.u[2] + d[1] * pl.v[2]];
      const O = local2world(pl, A[0], A[1]);
      const nn = flip ? pl.n : [-pl.n[0], -pl.n[1], -pl.n[2]];
      const m = raw.transform([U[0], U[1], U[2], 0, nn[0], nn[1], nn[2], 0, Vd[0], Vd[1], Vd[2], 0, O[0], O[1], O[2], 1]);
      free(m);
      return m;
    }
    const through = !!f.through;
    const dv = N(f.dist, sc, 10);
    const h = through ? 2000 : Math.abs(dv);
    if (h < 1e-6) throw new Error('Distance nulle');
    const rev = !!f.rev !== (dv < 0);
    const top = through ? 1 : Math.max(0.001, N(f.scale, sc, 100) / 100);
    const b = cs.bounds();
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
    const prof = T(cs.translate([-cx, -cy]));
    let sol = T(M.Manifold.extrude(prof, h, 0, 0, [top, top]));
    sol = T(sol.translate([cx, cy, 0]));
    if (through || f.sym) sol = T(sol.translate([0, 0, -h / 2]));
    else if (rev) sol = T(sol.mirror([0, 0, 1]));
    const m = sol.transform(matLocalToWorld(pl));
    free(m);
    return m;
  } catch (e) { free(); throw e; }
}

// ---------- Faces planes d'un solide ----------
export function faceLoops(solid, sel) {
  const mesh = solid.getMesh();
  const vp = mesh.vertProperties, tv = mesh.triVerts, np = mesh.numProp, nt = tv.length / 3;
  const V = (i) => [vp[i * np], vp[i * np + 1], vp[i * np + 2]];
  const n = norm(sel.n), d0 = dot(n, sel.p);
  const onPlane = new Set();
  let best = -1, bd = Infinity;
  for (let t = 0; t < nt; t++) {
    const a = V(tv[3 * t]), b = V(tv[3 * t + 1]), c = V(tv[3 * t + 2]);
    const tn = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    if (dot(tn, n) < 0.9995) continue;
    if (Math.abs(dot(n, a) - d0) > 0.02 || Math.abs(dot(n, b) - d0) > 0.02 || Math.abs(dot(n, c) - d0) > 0.02) continue;
    onPlane.add(t);
    const g = [(a[0] + b[0] + c[0]) / 3 - sel.p[0], (a[1] + b[1] + c[1]) / 3 - sel.p[1], (a[2] + b[2] + c[2]) / 3 - sel.p[2]];
    const dd = Math.hypot(...g);
    if (dd < bd) { bd = dd; best = t; }
  }
  if (best < 0) return null;
  // composante connexe de la face touchée
  const half = new Map();
  for (const t of onPlane) for (let k = 0; k < 3; k++) half.set(tv[3 * t + k] + '>' + tv[3 * t + ((k + 1) % 3)], t);
  const comp = new Set([best]), st = [best];
  while (st.length) {
    const t = st.pop();
    for (let k = 0; k < 3; k++) { const q = half.get(tv[3 * t + ((k + 1) % 3)] + '>' + tv[3 * t + k]); if (q != null && !comp.has(q)) { comp.add(q); st.push(q); } }
  }
  const next = new Map();
  for (const t of comp) for (let k = 0; k < 3; k++) {
    const a = tv[3 * t + k], b = tv[3 * t + ((k + 1) % 3)];
    const q = half.get(b + '>' + a);
    if (q == null || !comp.has(q)) next.set(a, b);
  }
  const pl = planeFromNormal(n, sel.p);
  const loops = [], done = new Set();
  for (const s of next.keys()) {
    if (done.has(s)) continue;
    const loop = [];
    let v = s, g = 0;
    while (!done.has(v) && g++ < 1e6) { done.add(v); const w = world2local(pl, V(v)); loop.push([w[0], w[1]]); v = next.get(v); if (v == null) break; }
    if (loop.length >= 3) loops.push(loop);
  }
  return { pl, loops, tris: [...comp] };
}

// ---------- Coque ----------
function shellSolid(solid, faces, t) {
  if (!(t > 0)) throw new Error('Épaisseur invalide');
  const k = M.Manifold.sphere(t, 20);
  const inner = solid.minkowskiDifference(k);
  k.delete();
  if (inner.isEmpty()) { inner.delete(); throw new Error('Paroi trop épaisse pour ce corps'); }
  const parts = [inner];
  for (const f of faces || []) {
    const fl = faceLoops(solid, f);
    if (!fl) throw new Error('Face à ouvrir introuvable (resélectionnez-la)');
    const cs = M.CrossSection.evenOdd(fl.loops);
    const ins = cs.offset(-t, 'Miter', 2, 48);
    cs.delete();
    if (ins.isEmpty()) { ins.delete(); continue; }
    const ex = M.Manifold.extrude(ins, t + 0.05).translate([0, 0, -t - 0.02]);
    ins.delete();
    parts.push(ex.transform(matLocalToWorld(fl.pl)));
    ex.delete();
  }
  const cav = parts.length > 1 ? M.Manifold.union(parts) : parts[0];
  const out = solid.subtract(cav);
  if (parts.length > 1) cav.delete();
  parts.forEach((p) => p.delete());
  return out;
}

// ---------- Reconstruction complète ----------
const fnv = (h, str) => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const CACHE = { keys: [], snaps: [] };
const cp = (m) => m.translate([0, 0, 0]);
function dropSnap(sn) { for (const s of sn.bodies.values()) s.delete(); for (const t of sn.tools.values()) t.tool.delete(); }
export function clearCache() { CACHE.snaps.forEach(dropSnap); CACHE.keys = []; CACHE.snaps = []; }

export function rebuild(doc, opts = {}) {
  const { scope, errors } = evalParams(doc.params);
  const status = {};
  const sketches = new Map();
  for (const f of doc.features) if (f.type === 'sketch') sketches.set(f.id, f);
  let bodies = new Map(), order = [], tools = new Map(), featBody = {}, defNames = {};
  let active = null;
  // clés de préfixe (géométrie uniquement)
  const feats = [];
  for (const f of doc.features) { if (opts.stopBefore && f.id === opts.stopBefore) break; feats.push(f); }
  const keys = [];
  let h = fnv(2166136261, JSON.stringify(scope));
  for (const f of feats) { h = fnv(h, f.type === 'sketch' ? JSON.stringify([f.id, f.plane, f.shapes, f.ents, f.cons, f.hidden]) : JSON.stringify(f)); keys.push(h); }
  let start = 0;
  while (start < keys.length && CACHE.keys[start] === keys[start]) start++;
  if (start > 0) {
    const sn = CACHE.snaps[start - 1];
    for (const [id, s] of sn.bodies) bodies.set(id, cp(s));
    order = sn.order.slice(); active = sn.active; featBody = { ...sn.featBody }; defNames = { ...sn.defNames };
    for (const [id, t] of sn.tools) tools.set(id, { ...t, tool: cp(t.tool) });
    Object.assign(status, sn.status);
  }
  for (let i = start; i < CACHE.snaps.length; i++) dropSnap(CACHE.snaps[i]);
  CACHE.keys.length = start; CACHE.snaps.length = start;
  const setBody = (id, s) => {
    const old = bodies.get(id);
    if (old && old !== s) old.delete();
    if (!s || s.isEmpty()) { if (s) s.delete(); bodies.delete(id); if (active === id) active = order.filter((q) => bodies.has(q)).pop() || null; return; }
    if (!order.includes(id)) order.push(id);
    bodies.set(id, s); active = id;
  };
  const target = (f) => (f.body && bodies.has(f.body) ? f.body : active && bodies.has(active) ? active : null);
  // applique un outil sur les corps ; ne consomme pas l'outil
  const apply = (f, tool, mode, bodyId) => {
    if (mode === 'new') { setBody(f.id + (bodyId || ''), tool.translate([0, 0, 0])); return f.id + (bodyId || ''); }
    const tid = bodyId && bodies.has(bodyId) ? bodyId : target(f);
    if (mode === 'join') {
      if (!tid) { setBody(f.id, tool.translate([0, 0, 0])); return f.id; }
      setBody(tid, bodies.get(tid).add(tool)); return tid;
    }
    const ids = mode === 'cut' && f.body === '*' ? [...bodies.keys()] : tid ? [tid] : [];
    if (!ids.length) throw new Error(mode === 'cut' ? 'Rien à couper : ajoutez d’abord de la matière' : 'Rien à intersecter');
    for (const id of ids) setBody(id, mode === 'cut' ? bodies.get(id).subtract(tool) : bodies.get(id).intersect(tool));
    return ids[0];
  };
  const needBody = (f) => { const id = f.body && bodies.has(f.body) ? f.body : target(f); if (!id) throw new Error('Aucun corps à modifier'); return id; };
  for (let fi = start; fi < feats.length; fi++) {
    const f = feats[fi];
    const snap = () => {
      CACHE.keys.push(keys[fi]);
      const st2 = {};
      for (const k in status) st2[k] = status[k];
      CACHE.snaps.push({ bodies: new Map([...bodies].map(([id, s2]) => [id, cp(s2)])), order: order.slice(), active, featBody: { ...featBody }, defNames: { ...defNames }, tools: new Map([...tools].map(([id, t]) => [id, { ...t, tool: cp(t.tool) }])), status: st2 });
    };
    if (f.type === 'sketch' || f.hidden) { snap(); continue; }
    try {
      if (f.type === 'extrude') {
        const sk = sketches.get(f.sketch);
        if (!sk) throw new Error('Esquisse introuvable');
        const tool = buildTool(sk, f, scope);
        if (!tool) throw new Error('Profil vide : aucune zone fermée choisie');
        let mode = f.mode || 'join';
        if (mode === 'auto') mode = N(f.dist, scope, 10) >= 0 ? 'join' : 'cut';
        const bid = apply(f, tool, mode);
        tools.set(f.id, { tool, mode, body: bid });
        featBody[f.id] = bid;
      } else if (f.type === 'gen') {
        const parts = buildGen(f.kind, f.p || {}, scope);
        const at = (f.at || [0, 0, 0]).map((v) => N(v, scope, 0));
        parts.forEach(([nm, sol], i) => { const id = f.id + '_' + i; defNames[id] = nm; const s2 = at.some((v) => v) ? sol.translate(at) : sol; if (s2 !== sol) sol.delete(); setBody(id, s2); });
        featBody[f.id] = f.id + '_0';
      } else if (f.type === 'import') {
        const { verts, tris } = unpackMesh(f.mesh);
        let m = meshToManifold(verts, tris);
        const k = N(f.scale, scope, 100) / 100;
        if (Math.abs(k - 1) > 1e-9) { const m2 = m.scale([k, k, k]); m.delete(); m = m2; }
        if (f.center !== false) { const bb = m.boundingBox(); const m2 = m.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]); m.delete(); m = m2; }
        defNames[f.id] = f.label || 'Import';
        setBody(f.id, m);
        featBody[f.id] = f.id;
      } else if (f.type === 'scad') {
        if (!f.mesh) throw new Error('Pas encore de pièce : touchez « Générer » pour exécuter le script');
        const { verts, tris } = unpackMesh(f.mesh);
        let m;
        try { m = meshToManifold(verts, tris); }
        catch (e) { throw new Error('La forme produite par le script n’est pas un volume fermé : demandez à l’IA de corriger le script (pièces qui se touchent seulement par une arête, épaisseur nulle…).'); }
        if (f.center !== false) { const bb = m.boundingBox(); const m2 = m.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]); m.delete(); m = m2; }
        const at = (f.at || [0, 0, 0]).map((v) => N(v, scope, 0));
        if (at.some((v) => v)) { const m2 = m.translate(at); m.delete(); m = m2; }
        let parts = [m];
        if (f.split) { const ps = m.decompose(); if (ps.length > 1) { m.delete(); parts = ps; } else ps.forEach((p) => p.delete()); }
        const base = f.label || 'Script';
        parts.forEach((sol, i) => { const id = f.id + '_' + i; defNames[id] = parts.length > 1 ? base + ' ' + (i + 1) : base; setBody(id, sol); });
        featBody[f.id] = f.id + '_0';
      } else if (f.type === 'loft' || f.type === 'sweep') {
        const regionOf = (sk) => {
          const { regs, idx } = chosenRegions(sk, scope, null);
          const cand = (idx.length ? idx : regs.map((_, i) => i)).map((i) => regs[i]);
          if (!cand.length) throw new Error('« ' + sk.name + ' » ne contient aucun contour fermé');
          return cand.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a));
        };
        let tool;
        if (f.type === 'loft') {
          const sks = (f.sketches || []).map((id) => sketches.get(id)).filter(Boolean);
          if (sks.length < 2) throw new Error('Choisissez au moins deux esquisses');
          tool = loftSolid(sks.map((sk) => ({ pl: sk.plane, loop: regionOf(sk).outer })), f.smooth !== false);
        } else {
          const ps = sketches.get(f.profile), pa = sketches.get(f.path);
          if (!ps || !pa) throw new Error('Choisissez le profil et le chemin');
          if (ps.id === pa.id) throw new Error('Le profil et le chemin doivent être deux esquisses différentes');
          const ch = chainPath(evalSketch(pa, scope).curves);
          if (!ch) throw new Error('Le chemin ne contient aucun trait');
          const path3 = ch.pts.map((q) => local2world(pa.plane, q[0], q[1]));
          const reg = regionOf(ps), st = world2local(ps.plane, path3[0]);
          const rel = (l) => l.map((q) => [q[0] - st[0], q[1] - st[1]]);
          tool = sweepSolid(rel(reg.outer), path3, ch.closed, ps.plane);
          for (const h of reg.holes) { const ht = sweepSolid(rel(h), path3, ch.closed, ps.plane); const t2 = tool.subtract(ht); tool.delete(); ht.delete(); tool = t2; }
        }
        const bid = apply(f, tool, f.mode || 'new');
        tools.set(f.id, { tool, mode: f.mode || 'new', body: bid });
        featBody[f.id] = bid;
      } else if (f.type === 'smooth') {
        const id = needBody(f);
        setBody(id, filletAll(bodies.get(id), N(f.r, scope, 2), !!f.inner, f.kind || 'fillet'));
        featBody[f.id] = id;
      } else if (f.type === 'fillet') {
        const id = needBody(f);
        const r = N(f.r, scope, 1);
        const out = filletSolid(bodies.get(id), f.edges || [], r, f.kind || 'fillet');
        setBody(id, out.solid);
        featBody[f.id] = id;
        if (out.missing) status[f.id] = { ok: true, warn: out.missing + ' arête(s) introuvable(s)' };
      } else if (f.type === 'shell') {
        const id = needBody(f);
        setBody(id, shellSolid(bodies.get(id), f.faces || [], N(f.t, scope, 2)));
        featBody[f.id] = id;
      } else if (f.type === 'mirror' || f.type === 'pattern') {
        const mats = f.type === 'mirror' ? [mirrorMat(f, scope)] : patternMats(f, scope);
        if (!mats.length) throw new Error('Rien à répéter (nombre ≥ 2)');
        if (f.src && f.src.feat) {
          const t = tools.get(f.src.feat);
          if (!t) throw new Error('Fonction source introuvable ou désactivée');
          for (const mt of mats) { const c = t.tool.transform(mt); try { apply(f, c, t.mode === 'new' ? 'new' : t.mode, t.mode === 'new' ? '_' + mats.indexOf(mt) : t.body); } finally { c.delete(); } }
          featBody[f.id] = t.body;
        } else {
          const id = f.src && f.src.body && bodies.has(f.src.body) ? f.src.body : needBody(f);
          const base = bodies.get(id);
          const copies = mats.map((mt) => base.transform(mt));
          if (f.mode === 'new') copies.forEach((c, i) => setBody(f.id + '_' + i, c));
          else { const u = M.Manifold.union([base, ...copies]); copies.forEach((c) => c.delete()); setBody(id, u); }
          featBody[f.id] = id;
        }
      } else if (f.type === 'combine') {
        const t = bodies.get(f.target), o = bodies.get(f.tool);
        if (!t || !o) throw new Error('Pièce introuvable');
        if (f.target === f.tool) throw new Error('Choisissez deux pièces différentes');
        const r2 = f.mode === 'cut' ? t.subtract(o) : f.mode === 'intersect' ? t.intersect(o) : t.add(o);
        setBody(f.target, r2);
        if (!f.keep) { o.delete(); bodies.delete(f.tool); }
        active = f.target;
        featBody[f.id] = f.target;
      } else if (f.type === 'remove') {
        const o = bodies.get(f.body);
        if (!o) throw new Error('Pièce introuvable');
        o.delete(); bodies.delete(f.body);
        if (active === f.body) active = order.filter((q) => bodies.has(q)).pop() || null;
      } else if (f.type === 'move') {
        const id = needBody(f), s = bodies.get(id);
        let cur = s.translate([0, 0, 0]);
        const bb = cur.boundingBox(), c = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
        const step = (m) => { const n2 = cur.transform(m); cur.delete(); cur = n2; };
        if (f.face && f.face.n) { const m = alignMat(f.face.n, [0, 0, -1], c); if (m) step(m); }
        const rx = N(f.rx, scope, 0), ry = N(f.ry, scope, 0), rz = N(f.rz, scope, 0);
        if (rx) step(rotAxisMat(c, [1, 0, 0], rx));
        if (ry) step(rotAxisMat(c, [0, 1, 0], ry));
        if (rz) step(rotAxisMat(c, [0, 0, 1], rz));
        const tr = [N(f.tx, scope, 0), N(f.ty, scope, 0), N(f.tz, scope, 0)];
        if (tr.some((v) => v)) { const n2 = cur.translate(tr); cur.delete(); cur = n2; }
        if (f.drop) { const b2 = cur.boundingBox(); const n2 = cur.translate([0, 0, -b2.min[2]]); cur.delete(); cur = n2; }
        if (f.copy) setBody(f.id, cur); else setBody(id, cur);
        featBody[f.id] = f.copy ? f.id : id;
      }
    } catch (e) { status[f.id] = { ok: false, msg: (e && e.message) || String(e) }; }
    snap();
  }
  for (const t of tools.values()) t.tool.delete();
  const meta = doc.bodies || {};
  const list = [];
  order.forEach((id, i) => {
    if (!bodies.has(id)) return;
    const mt = meta[id] || {};
    list.push({ id, solid: bodies.get(id), name: mt.name || defNames[id] || 'Corps ' + (i + 1), color: mt.color || BODY_COLORS[i % BODY_COLORS.length], hidden: !!mt.hidden });
  });
  let merged;
  const res = {
    bodies: list, status, scope, paramErrors: errors, featBody, active,
    get solid() {
      if (merged === undefined) { const vis = list.filter((b) => !b.hidden).map((b) => b.solid); merged = vis.length ? (vis.length > 1 ? M.Manifold.union(vis) : vis[0].translate([0, 0, 0])) : null; }
      return merged;
    },
    dispose() { for (const b of list) b.solid.delete(); if (merged) merged.delete(); merged = null; },
  };
  return res;
}

function mirrorMat(f, sc) {
  const pl = f.plane || { o: [0, 0, 0], n: [1, 0, 0] };
  const n = norm(pl.n), o = pl.o.map((v) => N(v, sc, 0));
  const off = N(f.offset, sc, 0);
  const oo = [o[0] + n[0] * off, o[1] + n[1] * off, o[2] + n[2] * off];
  // réflexion : I - 2nn^T, centrée en oo
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) - 2 * n[i] * n[j]));
  const t = [0, 1, 2].map((i) => oo[i] - (R[i][0] * oo[0] + R[i][1] * oo[1] + R[i][2] * oo[2]));
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, t[0], t[1], t[2], 1];
}
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
function patternMats(f, sc) {
  const n = Math.max(1, Math.min(200, Math.round(N(f.n, sc, 2))));
  const out = [];
  if (f.kind === 'circ') {
    const ang = N(f.angle, sc, 360), ax = AX[f.axis || 'z'] || AX.z;
    const c = [N(f.cx, sc, 0), N(f.cy, sc, 0), N(f.cz, sc, 0)];
    const step = Math.abs(ang) >= 360 ? ang / n : ang / Math.max(1, n - 1);
    for (let i = 1; i < n; i++) out.push(rotAxisMat(c, ax, step * i));
    return out;
  }
  const d1 = AX[f.dir || 'x'] || AX.x, s1 = N(f.d, sc, 10);
  const n2 = Math.max(1, Math.min(200, Math.round(N(f.n2, sc, 1)))), d2 = AX[f.dir2 || 'y'] || AX.y, s2 = N(f.d2, sc, 10);
  for (let i = 0; i < n; i++) for (let j = 0; j < n2; j++) {
    if (!i && !j) continue;
    out.push([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, d1[0] * s1 * i + d2[0] * s2 * j, d1[1] * s1 * i + d2[1] * s2 * j, d1[2] * s1 * i + d2[2] * s2 * j, 1]);
  }
  return out;
}

// Section d'un solide dans un plan (± ε) -> boucles 2D locales
export function sliceAtPlane(solid, pl) {
  if (!solid || solid.isEmpty()) return [];
  const loc = solid.transform(matWorldToLocal(pl));
  const out = [];
  for (const z of [0.02, -0.02]) { const cs = loc.slice(z); for (const l of cs.toPolygons()) out.push(l.map((p) => [p[0], p[1]])); cs.delete(); }
  loc.delete();
  return out;
}

export const solidToSTL = (solid) => toSTL([solid]);
export function solidStats(solid) {
  if (!solid || solid.isEmpty()) return null;
  const bb = solid.boundingBox();
  return { vol: solid.volume(), size: [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]], bb };
}

// ---------- Document ----------
let _id = 1;
export const uid = (p = 'f') => p + Date.now().toString(36) + (_id++).toString(36);
export const newDoc = () => ({ v: 2, name: 'Sans titre', params: [], features: [], bodies: {}, counters: { sketch: 0, extrude: 0, revolve: 0 }, plate: { w: 230, d: 230 } });
export { legacyProfileCS };
