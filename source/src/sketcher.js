// Fabrica — éditeur d'esquisse v2 : géométrie contrainte, cotes pilotantes, photo calibrée
import { ic } from './icons.js';
import { N, parseField } from './expr.js';
import { traceImage, colorDistance } from './trace.js';
import { solveSketch, applySolution, measureDim, VIRTUAL_PTS } from './sketch/solver.js';
import { evalSketch, arcPts, defaultRegions, hasV2 } from './sketch/model.js';
import { eid, ensure, addPt, addLine, addCon, addRect, addCircle, addArc, addSlot, addPolygon } from './sketch/build.js';
import { deleteIds, trimAt, filletCorner, mirrorEnts, chainOf, refsOf, entRefs, cornerLines, posOf } from './sketch/edit.js';
import { FONTS } from './sketch/text.js';

const SEL = ['select', 'Sélection', 'select'];
const TABS = {
  draw: { label: 'Dessiner', tools: [SEL, ['line', 'Ligne', 'line'], ['arc', 'Arc', 'arc'], ['rect', 'Rectangle', 'rect'], ['rectc', 'Rect. centré', 'rectc'], ['circle', 'Cercle', 'circle'], ['slot', 'Fente', 'slot'], ['poly', 'Polygone', 'poly'], ['point', 'Point', 'point'], ['text', 'Texte', 'text'], ['free', 'Main levée', 'free'], ['@photo', 'Photo', 'photo']] },
  modify: { label: 'Modifier', tools: [SEL, ['trim', 'Ajuster', 'trim'], ['fillet', 'Congé', 'fillet2'], ['chamfer', 'Chanfrein', 'chamfer2'], ['offset', 'Décalage', 'offset'], ['mirror', 'Symétrie', 'mirror'], ['@cons', 'Construction', 'construction'], ['@project', 'Projeter', 'project'], ['@dup', 'Dupliquer', 'copy'], ['@del', 'Supprimer', 'trash']] },
  constrain: { label: 'Contraintes', tools: [SEL, ['dim', 'Cote', 'dim'], ['coin', 'Coïncident', 'coin'], ['h', 'Horizontal', 'horiz'], ['v', 'Vertical', 'vert'], ['par', 'Parallèle', 'par'], ['perp', 'Perpendic.', 'perp'], ['eq', 'Égal', 'equal'], ['tan', 'Tangent', 'tangent'], ['mid', 'Milieu', 'mid'], ['sym', 'Symétrique', 'sym'], ['fix', 'Fixe', 'lock']] },
};
const HINTS = {
  line: 'Touchez pour poser les points. Glissez depuis le dernier point pour un arc tangent. Touchez le premier point pour fermer.',
  arc: 'Arc par 3 points : début, fin, puis un point de passage.',
  rect: 'Glissez d’un coin à l’autre (ou touchez deux coins).', rectc: 'Glissez du centre vers un coin.',
  circle: 'Glissez du centre vers l’extérieur.', slot: 'Touchez le 1er centre, le 2e centre, puis la largeur.',
  poly: 'Glissez du centre vers un sommet.', point: 'Touchez pour poser un point.', text: 'Touchez où placer le texte.',
  free: 'Dessinez à main levée ; relâchez pour terminer.',
  trim: 'Touchez le morceau de trait à supprimer (entre deux intersections).',
  fillet: 'Touchez un coin entre deux lignes.', chamfer: 'Touchez un coin entre deux lignes.',
  offset: 'Touchez un contour fermé (ou un cercle) à décaler.', mirror: 'Touchez l’axe de symétrie (ligne ou axe rouge/vert).',
  dim: 'Touchez une ligne, un cercle, un arc, deux points, un point et une ligne, ou deux lignes.',
  coin: 'Touchez deux points (ou un point et une courbe).', h: 'Touchez une ligne (ou deux points).', v: 'Touchez une ligne (ou deux points).',
  par: 'Touchez deux lignes.', perp: 'Touchez deux lignes.', eq: 'Touchez deux lignes ou deux cercles/arcs.',
  tan: 'Touchez une ligne et un cercle/arc, ou deux cercles/arcs.', mid: 'Touchez un point puis une ligne.',
  sym: 'Touchez deux points puis l’axe de symétrie.', fix: 'Touchez un point à bloquer (ou débloquer).',
};
const CNAME = { coin: 'Coïncident', onl: 'Point sur ligne', onc: 'Point sur cercle', h: 'Horizontal', v: 'Vertical', par: 'Parallèle', perp: 'Perpendiculaire', eq: 'Égal', tan: 'Tangent', mid: 'Milieu', sym: 'Symétrique', fix: 'Fixe' };
const GLYPH = { h: 'H', v: 'V', par: '∥', perp: '⊥', eq: '=', tan: 'T', mid: 'M', sym: 'S', fix: '⚓', onl: '•', onc: '•', coin: '•' };
const fmt = (v, d = 3) => (typeof v === 'number' && isFinite(v) ? String(+v.toFixed(d)).replace('.', ',') : String(v ?? ''));
const r3 = (v) => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return [Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]), t]; }
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i], pts[0], pts[pts.length - 1])[0]; if (d > dmax) { dmax = d; idx = i; } }
  if (dmax <= eps) return [pts[0], pts[pts.length - 1]];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}

export class Sketcher {
  constructor(host, api) {
    this.host = host; this.api = api;
    this.isOpen = false; this.tab = 'draw'; this.snapOn = true;
    this.polyN = 6; this.filletR = 2; this.offsetD = 1;
    host.innerHTML = `
      <div class="sk-top">
        <div class="sk-head"><div class="sk-tabs">${Object.entries(TABS).map(([k, t]) => `<button data-tab="${k}">${t.label}</button>`).join('')}</div>
        <div class="sk-actions">
          <button class="tb sm" data-act="snap" title="Aimantation">${ic('snap')}</button>
          <button class="tb sm" data-act="undo" title="Annuler (Ctrl+Z)">${ic('undo')}</button>
          <button class="tb sm" data-act="redo" title="Rétablir">${ic('redo')}</button>
          <button class="tb sm" data-act="fit" title="Tout voir">${ic('fit')}</button>
          <button class="btn" data-act="cancel" title="Annuler l’esquisse">${ic('close', 18)}<span>Annuler</span></button>
          <button class="btn primary" data-act="done" title="Terminer l’esquisse">${ic('check', 18)}<span>Terminer</span></button>
        </div></div>
        <div class="sk-tools"></div>
      </div>
      <div class="sk-stage">
        <canvas class="sk-cv"></canvas>
        <div class="sk-banner" hidden></div>
        <div class="sk-props"></div>
        <div class="sk-hud" hidden></div>
        <div class="sk-status"></div>
      </div>
      <input type="file" accept="image/*" class="sk-file" hidden>`;
    this.stage = host.querySelector('.sk-stage');
    this.cv = host.querySelector('.sk-cv');
    this.ctx = this.cv.getContext('2d');
    this.banner = host.querySelector('.sk-banner');
    this.propsEl = host.querySelector('.sk-props');
    this.statusEl = host.querySelector('.sk-status');
    this.hudEl = host.querySelector('.sk-hud');
    this.fileEl = host.querySelector('.sk-file');
    this.toolsEl = host.querySelector('.sk-tools');
    this.ptrs = new Map();
    this.bind();
    new ResizeObserver(() => this.resize()).observe(this.stage);
  }

  // ---------- cycle de vie ----------
  open(sketch, opts = {}) {
    this.sk = ensure(JSON.parse(JSON.stringify(sketch)));
    this.sk.shapes = this.sk.shapes || [];
    this.srcs = new Map();
    if (this.sk.photo && this.sk.photo.src) { this.srcs.set('p0', this.sk.photo.src); this.sk.photo = { ...this.sk.photo, k: 'p0' }; delete this.sk.photo.src; this.loadPhotoImg(); } else this.photoImg = null;
    this.ref = opts.reference || [];
    this.undoS = []; this.redoS = []; this.dirty = false;
    this.tool = 'select'; this.sel = new Set(); this.picks = []; this.draw = null; this.trace = null; this.calib = null; this.mode = null;
    this.ptrs.clear(); this.gest = null; this.hover = null; this.hud = null;
    this.isOpen = true; this.host.hidden = false;
    this.refreshColors(); this.resize();
    this.solve(true);
    this.fitView(); this.renderTools(); this.renderProps(); this.setBanner('');
    if (opts.hint) this.api.toast(opts.hint);
  }
  close() { this.isOpen = false; this.host.hidden = true; this.photoImg = null; this.hideHud(); }
  result() {
    const sk = JSON.parse(JSON.stringify(this.sk));
    if (sk.photo) { const src = this.srcs.get(sk.photo.k); if (src) { sk.photo = { ...sk.photo, src }; delete sk.photo.k; } else delete sk.photo; }
    return sk;
  }
  finish() { this.endChain(); const r = this.result(); this.close(); this.api.onFinish(r); }
  cancel() { if (this.dirty && !confirm('Abandonner les modifications de cette esquisse ?')) return; this.close(); this.api.onFinish(null); }
  refreshColors() {
    const cs = getComputedStyle(this.host), g = (n, d) => cs.getPropertyValue(n).trim() || d;
    this.col = {
      bg: g('--sk-bg', '#fbf8f1'), grid: g('--sk-grid', '#ebe4d5'), grid2: g('--sk-grid2', '#d8cfbb'), ax: g('--sk-axis-x', '#d9534f'), ay: g('--sk-axis-y', '#4caf6a'),
      free: g('--sk-free', '#b5652e'), done: g('--sk-done', '#1b1512'), cons: g('--sk-cons', '#8f8676'), fill: g('--sk-fill', 'rgba(201,128,79,.16)'),
      ref: g('--sk-ref', 'rgba(60,70,90,.14)'), refLine: g('--sk-refline', 'rgba(60,70,90,.55)'), text: g('--sk-text', '#1b1512'), dim: g('--sk-dim', '#2f6db5'),
      sel: g('--sk-sel', '#2f8ad8'), hand: g('--sk-handle', '#ffffff'), pill: g('--sk-pill', 'rgba(27,21,18,.86)'), pillText: g('--sk-pilltext', '#fff'), glyph: g('--sk-glyph', '#fff7ea'), bad: '#d23c3c',
    };
    this.redraw();
  }

  // ---------- historique local ----------
  state() { return JSON.stringify({ ents: this.sk.ents, cons: this.sk.cons, shapes: this.sk.shapes, photo: this.sk.photo || null }); }
  snapshot() { this.undoS.push(this.state()); if (this.undoS.length > 120) this.undoS.shift(); this.redoS = []; this.dirty = true; }
  restore(str) {
    const o = JSON.parse(str);
    Object.assign(this.sk, { ents: o.ents, cons: o.cons, shapes: o.shapes });
    if (o.photo) this.sk.photo = o.photo; else delete this.sk.photo;
    this.loadPhotoImg(); this.sel.clear(); this.solve(true); this.renderProps();
  }
  undo() { if (this.draw) { this.cancelDraw(); return; } if (!this.undoS.length) return; this.redoS.push(this.state()); this.restore(this.undoS.pop()); }
  redo() { if (!this.redoS.length) return; this.undoS.push(this.state()); this.restore(this.redoS.pop()); }

  // ---------- résolution ----------
  scope() { return this.api.scope() || {}; }
  solve(dof = true, drag = null) {
    const sol = solveSketch(this.sk, this.scope(), { dof, drag, maxIt: drag ? 12 : 60 });
    applySolution(this.sk, sol);
    if (dof) this.free = sol.free || new Set();
    this.solOk = sol.ok; this.conflict = sol.conflict || new Set(); this.badCons = sol.bad;
    this.ev = evalSketch(this.sk, this.scope());
    this.redraw();
    return sol;
  }
  // applique une modification ; annule si elle rend l'esquisse impossible
  commit(fn, { check = true, msg } = {}) {
    const before = this.state();
    this.snapshot();
    try { fn(); } catch (e) { this.undoS.pop(); this.restoreSilently(before); this.api.toast(e.message || String(e)); return false; }
    const sol = this.solve(true);
    if (check && !sol.ok) {
      this.undoS.pop(); this.restoreSilently(before);
      this.api.toast(msg || 'Impossible : cela contredit une autre contrainte ou cote (esquisse sur-contrainte).');
      return false;
    }
    this.renderProps();
    return true;
  }
  restoreSilently(str) { const o = JSON.parse(str); Object.assign(this.sk, { ents: o.ents, cons: o.cons, shapes: o.shapes }); this.solve(true); }

  // ---------- vue ----------
  resize() {
    if (!this.stage.clientWidth) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.stage.clientWidth; this.H = this.stage.clientHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.dpr = dpr;
    if (!this.view) this.view = { s: 6, x: this.W / 2, y: this.H / 2 };
    this.redraw();
  }
  toPX(p) { return [this.view.x + p[0] * this.view.s, this.view.y - p[1] * this.view.s]; }
  toMM(px, py) { return [(px - this.view.x) / this.view.s, (this.view.y - py) / this.view.s]; }
  fitView() {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, any = false;
    const add = (p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); any = true; };
    for (const c of (this.ev && this.ev.curves) || []) c.pts.forEach(add);
    for (const e of this.sk.ents) if (e.t === 'pt') add([e.x, e.y]);
    for (const l of this.ref) l.forEach(add);
    if (this.sk.photo) { const p = this.sk.photo, h = p.w * p.ar; [[-1, -1], [1, 1]].forEach(([a, b]) => add([p.cx + (a * p.w) / 2, p.cy + (b * h) / 2])); }
    if (!any) { x0 = -40; x1 = 40; y0 = -30; y1 = 30; }
    const w = Math.max(x1 - x0, 10), h = Math.max(y1 - y0, 10);
    const s = Math.min((this.W * 0.7) / w, (this.H * 0.58) / h, 60);
    this.view = { s, x: this.W / 2 - ((x0 + x1) / 2) * s, y: this.H * 0.47 + ((y0 + y1) / 2) * s };
    this.redraw();
  }
  zoomAt(px, py, k) { const v = this.view, mm = this.toMM(px, py); v.s = Math.max(0.3, Math.min(800, v.s * k)); v.x = px - mm[0] * v.s; v.y = py + mm[1] * v.s; this.redraw(); }
  gridSteps() {
    const t = [[0.5, 5], [1, 5], [2, 10], [5, 10], [10, 50], [20, 100], [50, 100], [100, 500]];
    for (const [m, M] of t) if (m * this.view.s >= 9) return { m, M };
    return { m: 200, M: 1000 };
  }
  tolPx(e) { return e && e.pointerType === 'touch' ? 18 : 10; }

  // ---------- accès géométrie ----------
  E(id) { return this.sk.ents.find((q) => q.id === id); }
  P(id) { return posOf(this.sk, id); }
  kindOf(id) {
    if (id === 'O') return 'pt';
    if (id === 'AX' || id === 'AY') return 'line';
    const e = this.E(id);
    if (!e) return (this.sk.shapes || []).some((s) => s.id === id) ? 'shape' : null;
    return e.t === 'pt' ? 'pt' : e.t === 'line' ? 'line' : e.t === 'circle' || e.t === 'arc' ? 'circ' : 'curve';
  }
  curvesOf(id) { return (this.ev ? this.ev.curves : []).filter((c) => c.id === id); }
  // élément sous le pointeur (points d'abord)
  hit(mm, tol, opts = {}) {
    const tm = tol / this.view.s;
    let best = null, bd = tm;
    if (!opts.noPts) {
      for (const e of this.sk.ents) if (e.t === 'pt') { const d = dist([e.x, e.y], mm); if (d < bd) { bd = d; best = { id: e.id, kind: 'pt' }; } }
      if (dist([0, 0], mm) < bd) { bd = dist([0, 0], mm); best = { id: 'O', kind: 'pt' }; }
      if (best) return best;
    }
    if (!opts.noDims) for (const L of this.labels || []) if (Math.abs(this.toPX(mm)[0] - L.x) <= L.w / 2 + 3 && Math.abs(this.toPX(mm)[1] - L.y) <= L.h / 2 + 3) return { id: L.id, kind: L.kind };
    bd = tm;
    for (const c of this.ev ? this.ev.curves : []) {
      const n = c.pts.length, m = c.closed ? n : n - 1;
      for (let i = 0; i < m; i++) { const d = segDist(mm, c.pts[i], c.pts[(i + 1) % n])[0]; if (d < bd) { bd = d; best = { id: c.id, kind: this.kindOf(c.id) }; } }
    }
    if (!best && opts.axes) {
      if (Math.abs(mm[1]) < tm) return { id: 'AX', kind: 'line' };
      if (Math.abs(mm[0]) < tm) return { id: 'AY', kind: 'line' };
    }
    return best;
  }
  // aimantation pendant le dessin
  snapPt(mm, e, excl = new Set()) {
    const tm = this.tolPx(e) / this.view.s;
    if (!this.snapOn) return { p: mm };
    let best = null, bd = tm;
    for (const q of this.sk.ents) if (q.t === 'pt' && !excl.has(q.id)) { const d = dist([q.x, q.y], mm); if (d < bd) { bd = d; best = { p: [q.x, q.y], id: q.id }; } }
    if (dist([0, 0], mm) < bd) { bd = dist([0, 0], mm); best = { p: [0, 0], id: 'O' }; }
    if (best) return best;
    for (const l of this.ref) for (const p of l) { if (l.length > 400) break; const d = dist(p, mm); if (d < bd) { bd = d; best = { p: [p[0], p[1]], ref: true }; } }
    if (best) return best;
    // sur une courbe (ligne / cercle / arc)
    bd = tm * 0.8;
    for (const q of this.sk.ents) {
      if (q.t === 'line') { const A = this.P(q.a), B = this.P(q.b); const [d, t] = segDist(mm, A, B); if (d < bd && t > 0.02 && t < 0.98) { bd = d; best = { p: [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], on: q.id }; } }
      else if (q.t === 'circle' || q.t === 'arc') {
        const C = this.P(q.c), r = q.t === 'circle' ? q.r : dist(C, this.P(q.a)), d = Math.abs(dist(C, mm) - r);
        if (d < bd && dist(C, mm) > 1e-9) { bd = d; const k = r / dist(C, mm); best = { p: [C[0] + (mm[0] - C[0]) * k, C[1] + (mm[1] - C[1]) * k], on: q.id }; }
      }
    }
    if (best) return best;
    const { m } = this.gridSteps(), g = m / 2;
    return { p: [Math.round(mm[0] / g) * g, Math.round(mm[1] / g) * g], grid: true };
  }
  ptFrom(sn) {
    if (sn.id) return sn.id;
    const id = addPt(this.sk, r3(sn.p[0]), r3(sn.p[1]));
    if (sn.on) { const k = this.kindOf(sn.on); addCon(this.sk, k === 'line' ? { t: 'onl', p: id, l: sn.on } : { t: 'onc', p: id, c: sn.on }); }
    if (sn.ref) addCon(this.sk, { t: 'fix', p: id, x: sn.p[0], y: sn.p[1] });
    return id;
  }
  autoHV(lid) {
    const l = this.E(lid), A = this.P(l.a), B = this.P(l.b), dx = B[0] - A[0], dy = B[1] - A[1];
    if (Math.hypot(dx, dy) < 1e-6) return;
    const a = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
    if (a < 3 || a > 177) addCon(this.sk, { t: 'h', l: lid });
    else if (Math.abs(a - 90) < 3) addCon(this.sk, { t: 'v', l: lid });
  }

  // ---------- événements ----------
  bind() {
    const cv = this.cv;
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', (e) => this.onDown(e));
    cv.addEventListener('pointermove', (e) => this.onMove(e));
    cv.addEventListener('pointerup', (e) => this.onUp(e));
    cv.addEventListener('pointercancel', (e) => this.onUp(e, true));
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('dblclick', (e) => { if (this.tool === 'line') this.endChain(); else { const r = cv.getBoundingClientRect(); const h = this.hit(this.toMM(e.clientX - r.left, e.clientY - r.top), 10); if (h && h.kind === 'dim') this.focusDim(h.id); } });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
    this.host.addEventListener('click', (e) => {
      const tb = e.target.closest('[data-tab]'); if (tb) { this.tab = tb.dataset.tab; this.setTool('select'); return; }
      const b = e.target.closest('[data-tool],[data-act]'); if (!b) return;
      if (b.dataset.tool) this.setTool(b.dataset.tool); else this.act(b.dataset.act);
    });
    this.fileEl.addEventListener('change', () => { const f = this.fileEl.files[0]; if (f) this.loadPhotoFile(f); this.fileEl.value = ''; });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }
  act(a) {
    const S = [...this.sel];
    if (a === 'undo') this.undo(); else if (a === 'redo') this.redo(); else if (a === 'fit') this.fitView();
    else if (a === 'done') this.finish(); else if (a === 'cancel') this.cancel();
    else if (a === 'snap') { this.snapOn = !this.snapOn; this.renderTools(); this.api.toast(this.snapOn ? 'Aimantation activée' : 'Aimantation désactivée', 1500); }
    else if (a === 'photo') this.fileEl.click();
    else if (a === 'del') { if (!S.length) return this.api.toast('Sélectionnez d’abord des éléments'); this.commit(() => deleteIds(this.sk, S), { check: false }); this.sel.clear(); this.renderProps(); }
    else if (a === 'cons') {
      const ids = S.filter((id) => this.E(id) && this.E(id).t !== 'pt');
      if (!ids.length) return this.api.toast('Sélectionnez des lignes ou cercles à passer en construction');
      this.commit(() => ids.forEach((id) => { const e = this.E(id); e.cons = !e.cons; }), { check: false });
    } else if (a === 'project') {
      if (!this.ref.length) return this.api.toast('Aucune pièce sous ce plan à projeter');
      this.commit(() => { for (const l of this.ref) this.sk.ents.push({ id: eid('v'), t: 'curve', pts: l.map((p) => [r3(p[0]), r3(p[1])]), closed: true, ref: true }); }, { check: false });
      this.api.toast('Contour de la pièce projeté dans l’esquisse');
    } else if (a === 'dup') this.duplicate(S);
  }
  setTool(t) {
    this.endChain();
    this.tool = t; this.draw = null; this.picks = []; this.calib = null; this.mode = null; this.hideHud();
    const extra = [];
    if (t === 'poly') extra.push(['num', 'Côtés', this.polyN, (v) => { this.polyN = Math.max(3, Math.min(64, Math.round(v))); }]);
    if (t === 'fillet' || t === 'chamfer') extra.push(['num', t === 'fillet' ? 'Rayon (mm)' : 'Distance (mm)', this.filletR, (v) => { if (v > 0) this.filletR = v; }]);
    if (t === 'offset') extra.push(['num', 'Décalage (mm, négatif = intérieur)', this.offsetD, (v) => { if (v) this.offsetD = v; }]);
    if (t === 'mirror' && !this.sel.size) { this.setBanner('Symétrie : sélectionnez d’abord les éléments (outil Sélection), puis revenez ici.'); }
    else if (HINTS[t]) this.setBanner(HINTS[t], t === 'line' ? [['Terminer le trait', () => this.endChain()]] : [], extra);
    else this.setBanner('');
    // contrainte immédiate si la sélection convient
    if (!['select', 'dim', 'mirror'].includes(t) && this.tab === 'constrain' && this.sel.size) {
      this.picks = [...this.sel].map((id) => ({ id, kind: this.kindOf(id) })).filter((q) => q.kind);
      if (this.tryConstraint()) { this.setTool('select'); return; }
      this.picks = [];
    }
    if (t === 'dim' && this.sel.size) { this.picks = [...this.sel].map((id) => ({ id, kind: this.kindOf(id) })); if (this.tryDim()) return; this.picks = []; }
    if (t !== 'select' && t !== 'mirror') this.sel.clear();
    this.renderTools(); this.renderProps(); this.redraw();
  }
  renderTools() {
    this.host.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.toolsEl.innerHTML = TABS[this.tab].tools.map(([id, label, icon]) => id[0] === '@'
      ? `<button class="tb" data-act="${id.slice(1)}" title="${label}">${ic(icon, 22)}<span>${label}</span></button>`
      : `<button class="tb ${this.tool === id ? 'on' : ''}" data-tool="${id}" title="${label}">${ic(icon, 22)}<span>${label}</span></button>`).join('');
    const sn = this.host.querySelector('[data-act="snap"]'); if (sn) sn.classList.toggle('on', this.snapOn);
  }
  setBanner(text, actions = [], fields = []) {
    const b = this.banner;
    b.hidden = !text; b.innerHTML = '';
    if (!text) return;
    const s = document.createElement('span'); s.textContent = text; b.appendChild(s);
    for (const [, label, val, fn] of fields) {
      const l = document.createElement('label'); l.className = 'bfield';
      l.innerHTML = `<span>${esc(label)}</span><input inputmode="decimal" value="${esc(fmt(val))}">`;
      l.querySelector('input').addEventListener('change', (ev) => { const v = N(parseField(ev.target.value), this.scope(), NaN); if (isFinite(v)) fn(v); ev.target.value = fmt(isFinite(v) ? v : val); });
      b.appendChild(l);
    }
    for (const [label, fn] of actions) { const x = document.createElement('button'); x.className = 'btn sm'; x.textContent = label; x.onclick = fn; b.appendChild(x); }
  }
  onKey(e) {
    if (!this.isOpen) return;
    const tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (typing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
    if (e.key === 'Escape') { if (this.draw || this.tool !== 'select') { if (this.tool === 'line' && this.draw) this.endChain(); else this.setTool('select'); } else { this.sel.clear(); this.renderProps(); this.redraw(); } return; }
    if (mod && e.key.toLowerCase() === 'c' && this.sel.size) { e.preventDefault(); this.clip = [...this.sel]; this.api.toast(this.clip.length + ' élément(s) copié(s) — Ctrl+V pour coller', 1800); return; }
    if (mod && e.key.toLowerCase() === 'v' && this.clip && this.clip.length) { e.preventDefault(); this.duplicate(this.clip.filter((id) => this.E(id))); this.renderProps(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.size) { e.preventDefault(); this.act('del'); return; }
    if (e.key === 'Enter' && this.tool === 'line') { this.endChain(); return; }
    // saisie directe d'une cote pendant le tracé
    if (/^[0-9.,]$/.test(e.key) && this.draw && this.draw.a && ['line', 'rect', 'rectc', 'circle', 'poly'].includes(this.tool)) { e.preventDefault(); this.showHud(e.key); }
    const keys = { l: 'line', r: 'rect', c: 'circle', d: 'dim', t: 'trim', a: 'arc' };
    if (!mod && keys[e.key] && !this.draw) { const t = keys[e.key]; this.tab = ['dim'].includes(t) ? 'constrain' : t === 'trim' ? 'modify' : 'draw'; this.setTool(t); }
  }
  pt(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  onDown(e) {
    const ae = document.activeElement;
    if (ae && ae !== document.body && this.host.contains(ae) && ae.blur) ae.blur();
    this.cv.setPointerCapture(e.pointerId);
    const p = this.pt(e);
    this.ptrs.set(e.pointerId, p);
    if (this.ptrs.size === 2) { const [a, b] = [...this.ptrs.values()]; this.gest = { kind: 'pinch', d0: dist(a, b) || 1, v0: { ...this.view }, m0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    if (this.ptrs.size > 2) return;
    const mm = this.toMM(p[0], p[1]);
    this.down = { p, mm, t: performance.now(), e, moved: false };
    if (e.button === 1 || e.button === 2) { this.gest = { kind: 'pan', last: p }; return; }
    if (this.mode === 'calib') return;
    if (this.mode === 'photoMove' && this.sk.photo) { this.snapshot(); this.gest = { kind: 'photo', start: mm, c0: [this.sk.photo.cx, this.sk.photo.cy] }; return; }
    const tol = this.tolPx(e);
    if (this.tool === 'select') {
      const h = this.hit(mm, tol);
      if (h) {
        if (h.kind === 'dim') { this.gest = { kind: 'label', id: h.id, start: mm }; return; }
        this.gest = { kind: 'drag', h, start: mm, snap: false };
        return;
      }
      this.gest = { kind: e.pointerType === 'mouse' && e.button === 0 ? 'box' : 'pan', last: p, start: mm };
      return;
    }
    if (this.tool === 'free') { this.draw = { tool: 'free', pts: [mm] }; this.gest = { kind: 'free' }; return; }
    if (this.tool === 'line' && this.draw && this.draw.last) {
      const L = this.P(this.draw.last);
      if (dist(this.toPX(L), p) < tol && this.draw.prev) { this.gest = { kind: 'tarc' }; return; }
    }
    if (['rect', 'rectc', 'circle', 'poly'].includes(this.tool) && !this.draw) {
      const sn = this.snapPt(mm, e);
      this.draw = { tool: this.tool, a: sn, b: sn, armed: false };
      this.gest = { kind: 'shape' };
      return;
    }
    this.gest = { kind: 'tappan', last: p };
  }
  onMove(e) {
    const p = this.pt(e);
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, p);
    const mm = this.toMM(p[0], p[1]);
    const g = this.gest;
    if (this.down && dist(p, this.down.p) > 6) this.down.moved = true;
    if (g && g.kind === 'pinch' && this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = dist(a, b) / g.d0;
      const v0 = g.v0, s = Math.max(0.3, Math.min(800, v0.s * k)), mm0 = [(g.m0[0] - v0.x) / v0.s, (v0.y - g.m0[1]) / v0.s];
      this.view = { s, x: m[0] - mm0[0] * s, y: m[1] + mm0[1] * s }; this.redraw(); return;
    }
    if (!g) {
      this.hover = this.tool === 'select' || this.tab !== 'draw' ? this.hit(mm, this.tolPx(e), { axes: ['mirror', 'sym', 'coin', 'h', 'v', 'dim'].includes(this.tool) }) : this.snapPt(mm, e);
      this.cursor = mm;
      this.updateStatus(mm);
      if (this.draw && !this.draw.armed && this.draw.tool !== 'free') this.updateDraft(mm, e);
      this.redraw();
      return;
    }
    if (!this.down || !this.down.moved) return;
    if (g.kind === 'pan' || g.kind === 'tappan') { this.view.x += p[0] - g.last[0]; this.view.y += p[1] - g.last[1]; g.last = p; this.redraw(); return; }
    if (g.kind === 'box') { g.cur = mm; this.redraw(); return; }
    if (g.kind === 'photo') { const ph = this.sk.photo; ph.cx = g.c0[0] + mm[0] - g.start[0]; ph.cy = g.c0[1] + mm[1] - g.start[1]; this.redraw(); return; }
    if (g.kind === 'free') { const l = this.draw.pts[this.draw.pts.length - 1]; if (dist(l, mm) * this.view.s > 2) this.draw.pts.push(mm); this.redraw(); return; }
    if (g.kind === 'shape') { this.draw.b = this.snapPt(mm, e); this.redraw(); return; }
    if (g.kind === 'tarc') { this.draw.arcTo = this.snapPt(mm, e, new Set([this.draw.last])); this.redraw(); return; }
    if (g.kind === 'label') { this.moveLabel(g.id, mm); return; }
    if (g.kind === 'drag') this.dragTo(g, mm, e);
  }
  onUp(e, cancel) {
    this.ptrs.delete(e.pointerId);
    const g = this.gest, d = this.down;
    if (g && g.kind === 'pinch') { if (this.ptrs.size === 0) this.gest = null; return; }
    this.gest = null; this.down = null;
    if (cancel || !d) return;
    const p = this.pt(e), mm = this.toMM(p[0], p[1]);
    if (this.mode === 'calib' && !d.moved) { this.calibTap(mm); return; }
    if (g && g.kind === 'photo') { this.redraw(); return; }
    if (g && g.kind === 'box') { if (d.moved) this.boxSelect(g.start, mm, e); else this.tapSelect(null, e); return; }
    if (g && g.kind === 'pan') { if (!d.moved) this.tapSelect(null, e); return; }
    if (g && g.kind === 'label') { if (d.moved) this.endDrag(); else this.tapSelect({ id: g.id, kind: 'dim' }, e); return; }
    if (g && g.kind === 'drag') { if (d.moved) this.endDrag(); else this.tapSelect(g.h, e); return; }
    if (g && g.kind === 'free') { this.commitFree(); return; }
    if (g && g.kind === 'tarc') { if (d.moved && this.draw.arcTo) this.commitTangentArc(); return; }
    if (g && g.kind === 'shape') {
      if (d.moved) { this.draw.b = this.snapPt(mm, e); this.commitShape(); }
      else this.draw.armed = false;
      return;
    }
    if (g && g.kind === 'tappan' && !d.moved) this.tap(mm, e);
  }

  // ---------- sélection ----------
  tapSelect(h, e) {
    const add = e && (e.pointerType !== 'mouse' || e.shiftKey || e.ctrlKey || e.metaKey);
    if (!h) { if (this.sel.size) { this.sel.clear(); this.renderProps(); this.redraw(); } return; }
    if (add) { if (this.sel.has(h.id)) this.sel.delete(h.id); else this.sel.add(h.id); }
    else { this.sel.clear(); this.sel.add(h.id); }
    this.renderProps(); this.redraw();
  }
  boxSelect(a, b, e) {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const inb = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    if (!(e.shiftKey || e.ctrlKey)) this.sel.clear();
    const ids = new Set(this.ev.curves.filter((c) => c.pts.every(inb)).map((c) => c.id));
    for (const id of ids) this.sel.add(id);
    for (const q of this.sk.ents) if (q.t === 'pt' && q.solo && inb([q.x, q.y])) this.sel.add(q.id);
    this.renderProps(); this.redraw();
  }

  // ---------- glisser (avec le solveur) ----------
  dragTo(g, mm, e) {
    if (!g.started) { this.snapshot(); g.started = true; g.orig = JSON.parse(this.state()); }
    const d = [mm[0] - g.start[0], mm[1] - g.start[1]];
    const o = g.orig, h = g.h;
    const oe = (id) => o.ents.find((q) => q.id === id);
    const movePts = (ids) => { for (const id of ids) { const q = this.E(id), q0 = oe(id); if (q && q0 && q.t === 'pt') { q.x = q0.x + d[0]; q.y = q0.y + d[1]; } } };
    let drag = [];
    const e0 = this.E(h.id);
    if (h.kind === 'pt' && e0) { const sn = this.snapOn ? this.snapPt(mm, e, new Set([h.id])) : { p: mm }; e0.x = sn.grid ? mm[0] : sn.p[0]; e0.y = sn.grid ? mm[1] : sn.p[1]; drag = [h.id]; }
    else if (e0 && e0.t === 'line') { drag = [e0.a, e0.b]; movePts(drag); }
    else if (e0 && e0.t === 'arc') { drag = [e0.c, e0.a, e0.b]; movePts(drag); }
    else if (e0 && e0.t === 'circle') { drag = [e0.c]; movePts(drag); }
    else if (e0 && e0.t === 'text') { drag = [e0.p]; movePts(drag); }
    else if (e0 && e0.t === 'curve') { const q0 = oe(h.id); e0.pts = q0.pts.map((p) => [r3(p[0] + d[0]), r3(p[1] + d[1])]); }
    else if (h.kind === 'shape') { const s = this.sk.shapes.find((q) => q.id === h.id), s0 = o.shapes.find((q) => q.id === h.id); if (s && s0) { if (s.t === 'path') { s.dx = (+s0.dx || 0) + d[0]; s.dy = (+s0.dy || 0) + d[1]; } else if (typeof s0.cx === 'number' && typeof s0.cy === 'number') { s.cx = r3(s0.cx + d[0]); s.cy = r3(s0.cy + d[1]); } } }
    if (this.sel.size > 1 && this.sel.has(h.id)) {
      const all = new Set();
      for (const id of this.sel) { const q = this.E(id); if (!q) continue; if (q.t === 'pt') all.add(id); else entRefs(q).forEach((r) => all.add(r)); }
      movePts([...all]); drag = [...all];
    }
    const sol = solveSketch(this.sk, this.scope(), { drag, maxIt: 15 });
    if (sol.ok || sol.res < 1) applySolution(this.sk, sol);
    this.ev = evalSketch(this.sk, this.scope());
    this.redraw();
  }
  endDrag() { this.solve(true); this.dirty = true; this.renderProps(); }
  moveLabel(id, mm) {
    const c = this.sk.cons.find((q) => q.id === id);
    if (!c) return;
    const geo = this.dimGeo(c);
    if (!geo) return;
    if (!this.gest._snap) { this.snapshot(); this.gest._snap = true; }
    if (geo.n) { const m = geo.mid; c.off = r3((mm[0] - m[0]) * geo.n[0] + (mm[1] - m[1]) * geo.n[1]); }
    else c.lo = [r3(mm[0] - geo.anchor[0]), r3(mm[1] - geo.anchor[1])];
    this.redraw();
  }

  // ---------- outils de création ----------
  tap(mm, e) {
    const t = this.tool, tol = this.tolPx(e);
    if (t === 'line') return this.lineTap(this.snapPt(mm, e));
    if (t === 'point') { const sn = this.snapPt(mm, e); if (sn.id) return; this.commit(() => { const id = this.ptFrom(sn); this.E(id).solo = true; }, { check: false }); return; }
    if (t === 'arc') return this.arcTap(this.snapPt(mm, e));
    if (t === 'slot') return this.slotTap(this.snapPt(mm, e));
    if (['rect', 'rectc', 'circle', 'poly'].includes(t)) {
      if (this.draw && !this.draw.armed) { this.draw.b = this.snapPt(mm, e); this.commitShape(); }
      return;
    }
    if (t === 'text') {
      const sn = this.snapPt(mm, e);
      let id;
      if (this.commit(() => { const p = this.ptFrom(sn); id = eid('t'); this.sk.ents.push({ id, t: 'text', p, str: 'Texte', size: 8, font: 'sans', align: 'left', rot: 0 }); }, { check: false })) {
        this.setTool('select'); this.sel.add(id); this.renderProps();
        const ta = this.propsEl.querySelector('textarea'); if (ta) { ta.focus(); ta.select(); }
      }
      return;
    }
    const h = this.hit(mm, tol, { axes: true, noDims: true, noPts: t === 'trim' || t === 'offset' });
    if (t === 'trim') { if (!h || !['line', 'circ', 'curve'].includes(h.kind) || h.id === 'AX' || h.id === 'AY') return; this.commit(() => { if (!trimAt(this.sk, h.id, mm, this.ev.curves)) throw new Error('Rien à ajuster ici'); }, { check: false }); return; }
    if (t === 'fillet' || t === 'chamfer') {
      const hp = this.hit(mm, tol);
      let pid = hp && hp.kind === 'pt' ? hp.id : null;
      if (!pid) { let bd = 30 / this.view.s; for (const q of this.sk.ents) if (q.t === 'pt' && cornerLines(this.sk, q.id).length === 2 && dist([q.x, q.y], mm) < bd) { bd = dist([q.x, q.y], mm); pid = q.id; } }
      if (!pid) return this.api.toast('Touchez un coin entre deux lignes');
      this.commit(() => filletCorner(this.sk, pid, this.filletR, t), { msg: 'Congé impossible ici (contraintes du coin ?)' });
      return;
    }
    if (t === 'offset') {
      if (!h || h.id === 'AX' || h.id === 'AY') return;
      const k = this.kindOf(h.id), src = k === 'line' || (k === 'circ' && this.E(h.id).t === 'arc') ? chainOf(this.sk, h.id) : [h.id];
      this.commit(() => { this.sk.ents.push({ id: eid('o'), t: 'offset', src, d: this.offsetD }); }, { check: false });
      const last = this.sk.ents[this.sk.ents.length - 1];
      if (!this.ev.curves.some((c) => c.id === last.id)) { this.undo(); this.api.toast('Décalage impossible : le contour doit être fermé'); }
      return;
    }
    if (t === 'mirror') {
      if (!this.sel.size) return this.api.toast('Sélectionnez d’abord les éléments à symétriser');
      if (!h || h.kind !== 'line') return this.api.toast('Touchez une ligne servant d’axe');
      const ids = [...this.sel].filter((id) => id !== h.id);
      this.commit(() => { const made = mirrorEnts(this.sk, ids, h.id); this.sel = new Set(made); });
      this.setTool('select');
      return;
    }
    if (t === 'dim' || CNAME[t] || t === 'fix') {
      if (!h) return;
      if (this.picks.some((q) => q.id === h.id)) return;
      this.picks.push(h);
      if (t === 'dim' ? this.tryDim() : this.tryConstraint()) this.picks = [];
      this.redraw();
    }
  }
  lineTap(sn) {
    const d = this.draw;
    if (!d || !d.last) { this.snapshot(); const id = this.ptFrom(sn); this.draw = { tool: 'line', last: id, first: id, prev: null, n: 0 }; this.solve(false); return; }
    if (sn.id === d.last) { this.endChain(); return; }
    let lid;
    const b = this.ptFrom(sn);
    lid = addLine(this.sk, d.last, b);
    this.autoHV(lid);
    this.solve(true);
    d.n++;
    if (b === d.first) { this.draw = null; this.dirty = true; this.renderProps(); return; }
    d.last = b; d.prev = lid;
    this.renderProps();
  }
  endChain() {
    if (!this.draw || this.draw.tool !== 'line') return;
    const d = this.draw; this.draw = null;
    if (!d.n && d.last) { const e = this.E(d.last); if (e && !this.sk.ents.some((q) => entRefs(q).includes(d.last))) deleteIds(this.sk, [d.last]); }
    this.hideHud(); this.solve(true); this.renderProps();
  }
  cancelDraw() { if (this.draw && this.draw.tool === 'line') this.endChain(); this.draw = null; this.hideHud(); this.redraw(); }
  tangentDir() {
    const d = this.draw, pe = this.E(d.prev), S = this.P(d.last);
    if (pe.t === 'line') { const o = this.P(pe.a === d.last ? pe.b : pe.a); const v = [S[0] - o[0], S[1] - o[1]], l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l]; }
    const C = this.P(pe.c), r = [S[0] - C[0], S[1] - C[1]], l = Math.hypot(...r) || 1;
    const ccw = pe.b === d.last; // on arrive par la fin de l'arc
    return ccw ? [-r[1] / l, r[0] / l] : [r[1] / l, -r[0] / l];
  }
  tangentArcGeo(S, E, dir) {
    const nrm = [-dir[1], dir[0]], v = [S[0] - E[0], S[1] - E[1]];
    const den = 2 * (nrm[0] * v[0] + nrm[1] * v[1]);
    if (Math.abs(den) < 1e-9) return null;
    const k = -(v[0] * v[0] + v[1] * v[1]) / den;
    return { C: [S[0] + nrm[0] * k, S[1] + nrm[1] * k], left: k > 0 };
  }
  commitTangentArc() {
    const d = this.draw, S = this.P(d.last), sn = d.arcTo, E0 = sn.p;
    const g = this.tangentArcGeo(S, E0, this.tangentDir());
    d.arcTo = null;
    if (!g || dist(S, E0) < 1e-3) return;
    const ok = this.commit(() => {
      const e = this.ptFrom(sn), c = addPt(this.sk, r3(g.C[0]), r3(g.C[1]));
      const arc = g.left ? addArc(this.sk, c, d.last, e) : addArc(this.sk, c, e, d.last);
      addCon(this.sk, { t: 'tan', e1: d.prev, e2: arc });
      d.prev = arc; d.last = e; d.n++;
    });
    if (!ok) this.draw = null;
  }
  arcTap(sn) {
    const d = this.draw;
    if (!d) { this.draw = { tool: 'arc', pts: [sn] }; return; }
    d.pts.push(sn);
    if (d.pts.length < 3) return;
    const [A, B, M] = d.pts.map((q) => q.p);
    const C = circum(A, B, M);
    this.draw = null;
    if (!C) return this.api.toast('Points alignés : pas d’arc possible');
    this.commit(() => {
      const a = this.ptFrom(d.pts[0]), b = this.ptFrom(d.pts[1]), c = addPt(this.sk, r3(C[0]), r3(C[1]));
      // sens : l'arc doit passer par M
      const ang = (p) => Math.atan2(p[1] - C[1], p[0] - C[0]), n2 = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const ccw = n2(ang(M) - ang(A)) < n2(ang(B) - ang(A));
      addArc(this.sk, c, ccw ? a : b, ccw ? b : a);
    });
  }
  slotTap(sn) {
    const d = this.draw;
    if (!d) { this.draw = { tool: 'slot', pts: [sn] }; return; }
    d.pts.push(sn);
    if (d.pts.length < 3) return;
    const [A, B, W] = d.pts.map((q) => q.p);
    this.draw = null;
    const L = dist(A, B); if (L < 1e-3) return;
    const w = Math.max(0.2, 2 * Math.abs(((W[0] - A[0]) * (B[1] - A[1]) - (W[1] - A[1]) * (B[0] - A[0])) / L));
    this.commit(() => addSlot(this.sk, r3(A[0]), r3(A[1]), r3(B[0]), r3(B[1]), r3(w)));
  }
  commitShape() {
    const d = this.draw; this.draw = null; this.hideHud();
    const A = d.a.p, B = d.b.p, t = d.tool;
    if (dist(A, B) < 1e-3) return;
    this.commit(() => {
      if (t === 'rect') { const r = addRect(this.sk, r3(A[0]), r3(A[1]), r3(B[0]), r3(B[1]), d.dims || {}); this.linkCorner(r.p[0], d.a); this.linkCorner(r.p[2], d.b); }
      else if (t === 'rectc') { const dx = Math.abs(B[0] - A[0]), dy = Math.abs(B[1] - A[1]); const r = addRect(this.sk, r3(A[0] - dx), r3(A[1] - dy), r3(A[0] + dx), r3(A[1] + dy), { center: true, ...(d.dims || {}) }); this.linkCorner(r.c, d.a); }
      else if (t === 'circle') { const r = d.dims && d.dims.d ? +d.dims.d / 2 : dist(A, B); const c = addCircle(this.sk, r3(A[0]), r3(A[1]), r3(r), d.dims || {}); this.linkCorner(c.c, d.a); }
      else if (t === 'poly') { const R = d.dims && d.dims.d ? +d.dims.d / 2 : dist(A, B); const p = addPolygon(this.sk, r3(A[0]), r3(A[1]), r3(R), this.polyN, Math.atan2(B[1] - A[1], B[0] - A[0])); this.linkCorner(p.c, d.a); }
    });
  }
  // relie un point créé à l'élément aimanté (point existant, courbe, référence)
  linkCorner(pid, sn) {
    if (!sn) return;
    if (sn.id) addCon(this.sk, { t: 'coin', a: pid, b: sn.id });
    else if (sn.on) { const k = this.kindOf(sn.on); addCon(this.sk, k === 'line' ? { t: 'onl', p: pid, l: sn.on } : { t: 'onc', p: pid, c: sn.on }); }
  }
  commitFree() {
    const d = this.draw; this.draw = null;
    if (!d || d.pts.length < 3) return;
    let pts = rdp(d.pts, 1.2 / this.view.s);
    const closed = dist(pts[0], pts[pts.length - 1]) * this.view.s < 18 && pts.length > 3;
    if (closed) pts.pop();
    if (pts.length < 2) return;
    this.commit(() => this.sk.ents.push({ id: eid('v'), t: 'curve', pts: pts.map((p) => [r3(p[0]), r3(p[1])]), closed }), { check: false });
  }
  duplicate(ids) {
    if (!ids.length) return this.api.toast('Sélectionnez d’abord des éléments');
    this.commit(() => {
      const set = new Set();
      for (const id of ids) { const q = this.E(id); if (!q) continue; set.add(id); entRefs(q).forEach((r) => set.add(r)); }
      const map = new Map();
      const off = 10 / this.view.s * 3;
      for (const id of set) { const q = this.E(id); if (q && q.t === 'pt') { const n = addPt(this.sk, r3(q.x + off), r3(q.y - off), q.solo ? { solo: true } : {}); map.set(id, n); } }
      const R = (r) => map.get(r) || r;
      for (const id of set) {
        const q = this.E(id);
        if (!q || q.t === 'pt') continue;
        const n = { ...JSON.parse(JSON.stringify(q)), id: eid('d') };
        if (n.a) n.a = R(n.a); if (n.b) n.b = R(n.b); if (n.c) n.c = R(n.c); if (n.p) n.p = R(n.p);
        if (n.pts) n.pts = n.pts.map((p) => [r3(p[0] + off), r3(p[1] - off)]);
        if (n.src) n.src = n.src.map(R);
        map.set(id, n.id); this.sk.ents.push(n);
      }
      for (const c of [...this.sk.cons]) { const rs = refsOf(c); if (rs.length && rs.every((r) => map.has(r) || r === 'AX' || r === 'AY') && rs.some((r) => map.has(r)) && c.t !== 'fix') { const n = { ...c, id: eid('c') }; for (const k of ['a', 'b', 'p', 'l', 'c', 'e1', 'e2', 'l1', 'l2', 'p1', 'p2']) if (n[k]) n[k] = map.get(n[k]) || n[k]; this.sk.cons.push(n); } }
      this.sel = new Set(ids.map((id) => map.get(id)).filter(Boolean));
    });
  }

  // ---------- contraintes ----------
  tryConstraint() {
    const t = this.tool, P = this.picks, k = P.map((q) => q.kind);
    const is = (...want) => k.length === want.length && want.every((w, i) => k[i] === w);
    let c = null;
    if (t === 'coin') {
      if (is('pt', 'pt')) c = { t: 'coin', a: P[0].id, b: P[1].id };
      else if (is('pt', 'line') || is('line', 'pt')) { const [p, l] = k[0] === 'pt' ? P : [P[1], P[0]]; c = { t: 'onl', p: p.id, l: l.id }; }
      else if (is('pt', 'circ') || is('circ', 'pt')) { const [p, l] = k[0] === 'pt' ? P : [P[1], P[0]]; c = { t: 'onc', p: p.id, c: l.id }; }
      else if (P.length >= 2) return this.bad();
    } else if (t === 'h' || t === 'v') {
      if (is('line')) c = { t, l: P[0].id }; else if (is('pt', 'pt')) c = { t, a: P[0].id, b: P[1].id }; else if (P.length >= 2 || (P.length === 1 && k[0] !== 'pt')) return this.bad();
    } else if (t === 'par' || t === 'perp') { if (is('line', 'line')) c = { t, l1: P[0].id, l2: P[1].id }; else if (P.length >= 2 || k[0] !== 'line') return this.bad(); }
    else if (t === 'eq') { if (is('line', 'line') || is('circ', 'circ')) c = { t: 'eq', e1: P[0].id, e2: P[1].id }; else if (P.length >= 2) return this.bad(); }
    else if (t === 'tan') {
      if (is('line', 'circ') || is('circ', 'line') || is('circ', 'circ')) {
        c = { t: 'tan', e1: P[0].id, e2: P[1].id };
        const li = k.indexOf('line');
        if (li >= 0) { const l = P[li].id, ci = P[1 - li].id, L = this.lineEnds(l), C = this.P(this.E(ci).c); c.s = ((L[1][0] - L[0][0]) * (C[1] - L[0][1]) - (L[1][1] - L[0][1]) * (C[0] - L[0][0])) < 0 ? -1 : 1; }
        else { const a = this.E(P[0].id), b = this.E(P[1].id), d0 = dist(this.P(a.c), this.P(b.c)), ra = this.rad(a), rb = this.rad(b); c.k = Math.abs(d0 - (ra + rb)) < Math.abs(d0 - Math.abs(ra - rb)) ? 'ext' : 'int'; }
      } else if (P.length >= 2) return this.bad();
    } else if (t === 'mid') { if (is('pt', 'line') || is('line', 'pt')) { const [p, l] = k[0] === 'pt' ? P : [P[1], P[0]]; c = { t: 'mid', p: p.id, l: l.id }; } else if (P.length >= 2) return this.bad(); }
    else if (t === 'sym') { if (is('pt', 'pt', 'line')) c = { t: 'sym', p1: P[0].id, p2: P[1].id, l: P[2].id }; else if (P.length >= 3 || (P.length && k[P.length - 1] !== 'pt' && P.length < 3)) return this.bad(); }
    else if (t === 'fix') {
      if (is('pt')) {
        const id = P[0].id;
        if (id === 'O') return this.bad('L’origine est déjà fixe');
        const ex = this.sk.cons.find((q) => q.t === 'fix' && q.p === id);
        this.commit(() => { if (ex) this.sk.cons = this.sk.cons.filter((q) => q !== ex); else { const e = this.E(id); addCon(this.sk, { t: 'fix', p: id, x: e.x, y: e.y }); } }, { check: false });
        return true;
      } else if (P.length) return this.bad();
    }
    if (!c) { this.updatePickBanner(); return false; }
    this.commit(() => addCon(this.sk, c));
    return true;
  }
  bad(msg) { this.picks = []; this.api.toast(msg || 'Sélection non valable pour cette contrainte'); this.redraw(); return true; }
  updatePickBanner() { if (HINTS[this.tool]) this.setBanner(HINTS[this.tool] + (this.picks.length ? '  (' + this.picks.length + ' choisi' + (this.picks.length > 1 ? 's' : '') + ')' : ''), [['Annuler', () => this.setTool('select')]]); }
  lineEnds(id) { if (id === 'AX') return [[0, 0], [1, 0]]; if (id === 'AY') return [[0, 0], [0, 1]]; const l = this.E(id); return [this.P(l.a), this.P(l.b)]; }
  rad(e) { return e.t === 'circle' ? e.r : dist(this.P(e.c), this.P(e.a)); }
  tryDim() {
    const P = this.picks, k = P.map((q) => q.kind);
    let c = null;
    if (P.length === 1 && k[0] === 'line' && P[0].id !== 'AX' && P[0].id !== 'AY') c = { t: 'dim', k: 'len', l: P[0].id };
    else if (P.length === 1 && k[0] === 'circ') c = { t: 'dim', k: this.E(P[0].id).t === 'circle' ? 'dia' : 'rad', c: P[0].id };
    else if (P.length === 2 && k[0] === 'pt' && k[1] === 'pt') c = { t: 'dim', k: 'dist', a: P[0].id, b: P[1].id };
    else if (P.length === 2 && k.includes('pt') && k.includes('line')) { const [p, l] = k[0] === 'pt' ? P : [P[1], P[0]]; c = { t: 'dim', k: 'pld', p: p.id, l: l.id }; }
    else if (P.length === 2 && k[0] === 'line' && k[1] === 'line') {
      const [A, B] = this.lineEnds(P[0].id), [C, D] = this.lineEnds(P[1].id);
      const u = [B[0] - A[0], B[1] - A[1]], v = [D[0] - C[0], D[1] - C[1]];
      const cr = (u[0] * v[1] - u[1] * v[0]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1);
      if (Math.abs(cr) < 0.01) { const l2 = this.E(P[1].id); c = { t: 'dim', k: 'pld', p: l2 ? l2.a : 'O', l: P[0].id }; }
      else c = { t: 'dim', k: 'ang', l1: P[0].id, l2: P[1].id };
    } else if (P.length >= 2 || (P.length === 1 && k[0] === 'curve')) return this.bad('Cote impossible sur cette sélection');
    if (!c) { this.updatePickBanner(); return false; }
    const pos = new Map(this.sk.ents.filter((q) => q.t === 'pt').map((q) => [q.id, [q.x, q.y]]));
    const rad = new Map(this.sk.ents.filter((q) => q.t === 'circle').map((q) => [q.id, q.r]));
    const m = measureDim(this.sk, c, pos, rad);
    c.val = r3(m.v); if (m.s) c.s = m.s;
    let id;
    const ok = this.commit(() => { id = addCon(this.sk, c); }, { msg: 'Cote en trop : cette géométrie est déjà entièrement définie.' });
    this.picks = [];
    if (ok) { this.sel = new Set([id]); this.renderProps(); this.focusDim(id); }
    return true;
  }
  focusDim(id) { this.sel = new Set([id]); this.renderProps(); const inp = this.propsEl.querySelector('[data-dv]'); if (inp) { inp.focus(); inp.select(); } this.redraw(); }
  setDimVal(c, text) {
    const v = parseField(text);
    const num = N(v, this.scope(), NaN);
    if (!(num > 0) && c.k !== 'ang') return this.api.toast('Valeur invalide');
    this.commit(() => { c.val = v; }, { msg: 'Cette cote rend l’esquisse impossible (contradiction).' });
  }

  // ---------- panneau de propriétés ----------
  renderProps() {
    const el = this.propsEl;
    let html = '';
    const ids = [...this.sel];
    if (this.calib && this.calib.ask) html = this.calibHTML();
    else if (this.trace) html = this.traceHTML();
    else if (ids.length === 1) html = this.oneHTML(ids[0]);
    else if (ids.length > 1) {
      html = `<div class="pp-h"><b>${ids.length} éléments</b><span class="grow"></span><button class="ib danger" data-p="del" title="Supprimer">${ic('trash', 18)}</button></div>
        <div class="pp-note">Appliquez une contrainte (onglet Contraintes), une symétrie, ou glissez pour déplacer l’ensemble.</div>
        <div class="pp-btns"><button class="btn sm" data-p="cons">${ic('construction', 16)}<span>Construction</span></button><button class="btn sm" data-p="dup">${ic('copy', 16)}<span>Dupliquer</span></button></div>`;
    } else {
      const nFree = this.free ? this.free.size : 0;
      html = `<div class="pp-h"><b>Esquisse</b></div><div class="pp-note">${this.sk.ents.filter((e) => e.t !== 'pt').length + this.sk.shapes.length} élément(s), ${this.sk.cons.length} contrainte(s) et cote(s).<br>${nFree ? `<span class="tag free">${nFree} point(s) encore libre(s)</span>` : '<span class="tag ok">Entièrement contrainte</span>'}</div>`;
      if (this.sk.photo) html += this.photoHTML();
    }
    el.innerHTML = html;
    el.classList.toggle('empty', !html);
    this.bindProps();
  }
  oneHTML(id) {
    const c = this.sk.cons.find((q) => q.id === id);
    const head = (t, extra = '') => `<div class="pp-h"><b>${t}</b><span class="grow"></span>${extra}<button class="ib danger" data-p="del" title="Supprimer">${ic('trash', 18)}</button></div>`;
    if (c && c.t === 'dim') {
      const kinds = { len: 'Longueur', dist: 'Distance', dx: 'Distance horizontale', dy: 'Distance verticale', pld: 'Distance point-ligne', dia: 'Diamètre', rad: 'Rayon', ang: 'Angle (°)' };
      const val = this.scope() && N(c.val, this.scope(), NaN);
      return head('Cote : ' + kinds[c.k]) + `<label class="fld"><span>Valeur (nombre ou formule)</span><input data-dv value="${esc(fmt(c.val))}" autocomplete="off" inputmode="decimal"></label>`
        + (typeof c.val === 'string' ? `<div class="pp-note">= ${fmt(val)}</div>` : '')
        + (['dist', 'dx', 'dy'].includes(c.k) ? `<div class="seg" data-dk>${[['dist', 'Alignée'], ['dx', 'Horizontale'], ['dy', 'Verticale']].map(([k, l]) => `<button data-k="${k}" class="${c.k === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : '');
    }
    if (c) return head('Contrainte : ' + (CNAME[c.t] || c.t)) + '<div class="pp-note">Supprimez-la pour libérer la géométrie.</div>';
    const s = this.sk.shapes.find((q) => q.id === id);
    if (s) return head('Forme (version 1)') + '<div class="pp-note">Forme de l’ancienne version : glissez pour la déplacer.</div>';
    const e = this.E(id) || (id === 'O' ? { t: 'pt', x: 0, y: 0, id: 'O' } : null);
    if (!e) return '';
    const consBtn = `<button class="btn sm ${e.cons ? 'primary' : ''}" data-p="cons">${ic('construction', 16)}<span>Construction</span></button>`;
    const dimOf = (k, key, ref) => this.sk.cons.find((q) => q.t === 'dim' && q.k === k && q[key] === ref);
    const fld = (label, attr, v) => `<label><span>${label}</span><input ${attr} value="${esc(fmt(v))}" autocomplete="off" inputmode="decimal"></label>`;
    if (e.t === 'line') {
      const [A, B] = this.lineEnds(id), L = dist(A, B), ang = (Math.atan2(B[1] - A[1], B[0] - A[0]) * 180) / Math.PI;
      const dm = dimOf('len', 'l', id);
      return head('Ligne') + `<div class="pp-grid">${fld('Longueur (mm)', 'data-len', dm ? dm.val : r3(L))}<label><span>Angle</span><input disabled value="${fmt(ang, 1)}°"></label></div>`
        + `<div class="pp-btns"><button class="btn sm" data-p="h">${ic('horiz', 16)}<span>Horizontale</span></button><button class="btn sm" data-p="v">${ic('vert', 16)}<span>Verticale</span></button>${consBtn}</div>`;
    }
    if (e.t === 'circle' || e.t === 'arc') {
      const dm = dimOf(e.t === 'circle' ? 'dia' : 'rad', 'c', id), C = this.P(e.c);
      return head(e.t === 'circle' ? 'Cercle' : 'Arc') + `<div class="pp-grid">${fld(e.t === 'circle' ? 'Diamètre' : 'Rayon', 'data-rr', dm ? dm.val : r3(e.t === 'circle' ? 2 * e.r : this.rad(e)))}${fld('Centre X', 'data-cx', r3(C[0]))}${fld('Centre Y', 'data-cy', r3(C[1]))}</div><div class="pp-btns">${consBtn}</div>`;
    }
    if (e.t === 'pt') {
      const fx = this.sk.cons.some((q) => q.t === 'fix' && q.p === id);
      return head(id === 'O' ? 'Origine' : 'Point') + (id === 'O' ? '' : `<div class="pp-grid">${fld('X (depuis l’origine)', 'data-px', r3(e.x))}${fld('Y', 'data-py', r3(e.y))}</div><div class="pp-note">Modifier X ou Y ajoute une cote depuis l’origine.</div><div class="pp-btns"><button class="btn sm ${fx ? 'primary' : ''}" data-p="fix">${ic('lock', 16)}<span>${fx ? 'Fixé' : 'Fixer'}</span></button></div>`);
    }
    if (e.t === 'text') {
      return head('Texte') + `<label class="fld"><span>Texte</span><textarea data-tx rows="2">${esc(e.str)}</textarea></label>
        <div class="pp-grid">${fld('Hauteur (mm)', 'data-tsize', e.size)}${fld('Rotation (°)', 'data-trot', e.rot || 0)}</div>
        <label class="fld"><span>Police</span><select data-tfont>${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${e.font === k ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
        <div class="seg" data-talign>${[['left', 'Gauche'], ['center', 'Centre'], ['right', 'Droite']].map(([k, l]) => `<button data-k="${k}" class="${(e.align || 'left') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="pp-note">Après « Terminer », choisissez les lettres à extruder (en relief) ou à couper (gravure). La police Pochoir garde les lettres d’un seul tenant.</div>`;
    }
    if (e.t === 'offset') return head('Décalage') + `<div class="pp-grid one">${fld('Distance (mm, négatif = intérieur)', 'data-off', e.d)}</div><div class="pp-btns">${consBtn}</div>`;
    if (e.t === 'curve') return head(e.ref ? 'Contour projeté' : 'Tracé') + `<div class="pp-note">${e.pts.length} points${e.closed !== false ? ', fermé' : ''}. Glissez pour déplacer, utilisez « Ajuster » pour couper.</div><div class="pp-btns">${consBtn}</div>`;
    return head('Élément');
  }
  bindProps() {
    const el = this.propsEl, ids = [...this.sel], one = ids.length === 1 ? ids[0] : null;
    const e = one && this.E(one), c = one && this.sk.cons.find((q) => q.id === one);
    el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => this.propAction(b.dataset.p)));
    el.querySelectorAll('input[type=range]').forEach((r) => r.addEventListener('input', () => this.rangeInput(r)));
    const on = (sel, fn, ev = 'change') => { const i = el.querySelector(sel); if (i) i.addEventListener(ev, () => fn(i)); };
    const enter = (sel) => { const i = el.querySelector(sel); if (i) i.addEventListener('keydown', (k) => { if (k.key === 'Enter') { k.preventDefault(); i.blur(); } }); };
    ['[data-dv]', '[data-len]', '[data-rr]', '[data-cx]', '[data-cy]', '[data-px]', '[data-py]', '[data-tsize]', '[data-trot]', '[data-off]'].forEach(enter);
    if (c && c.t === 'dim') {
      on('[data-dv]', (i) => this.setDimVal(c, i.value));
      el.querySelectorAll('[data-dk] button').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.k; if (k === c.k) return;
        const pos = new Map(this.sk.ents.filter((q) => q.t === 'pt').map((q) => [q.id, [q.x, q.y]]));
        this.commit(() => { c.k = k; const m = measureDim(this.sk, c, pos, new Map()); c.val = r3(m.v); c.s = m.s || 1; delete c.off; });
      }));
    }
    const setDim = (k, key, ref, text, extra = {}) => {
      const v = parseField(text);
      if (!(N(v, this.scope(), NaN) > 0)) return this.api.toast('Valeur invalide');
      const ex = this.sk.cons.find((q) => q.t === 'dim' && q.k === k && q[key] === ref);
      this.commit(() => { if (ex) ex.val = v; else addCon(this.sk, { t: 'dim', k, [key]: ref, val: v, ...extra }); }, { msg: 'Impossible : cette cote contredit les contraintes existantes.' });
    };
    if (e && e.t === 'line') on('[data-len]', (i) => setDim('len', 'l', one, i.value));
    if (e && (e.t === 'circle' || e.t === 'arc')) {
      on('[data-rr]', (i) => setDim(e.t === 'circle' ? 'dia' : 'rad', 'c', one, i.value));
      const mv = (axis, i) => { const v = N(parseField(i.value), this.scope(), NaN); if (!isFinite(v)) return; this.commit(() => { const p = this.E(e.c); if (p) { p[axis] = v; } }, { check: false }); };
      on('[data-cx]', (i) => mv('x', i)); on('[data-cy]', (i) => mv('y', i));
    }
    if (e && e.t === 'pt') {
      const pd = (k, i) => {
        const v = parseField(i.value), num = N(v, this.scope(), NaN);
        if (!isFinite(num)) return;
        const ex = this.sk.cons.find((q) => q.t === 'dim' && q.k === k && q.a === 'O' && q.b === one);
        this.commit(() => { if (ex) { ex.val = typeof v === 'number' ? Math.abs(v) : v; ex.s = num < 0 ? -1 : 1; } else addCon(this.sk, { t: 'dim', k, a: 'O', b: one, val: typeof v === 'number' ? Math.abs(v) : v, s: num < 0 ? -1 : 1 }); this.E(one)[k === 'dx' ? 'x' : 'y'] = num; });
      };
      on('[data-px]', (i) => pd('dx', i)); on('[data-py]', (i) => pd('dy', i));
    }
    if (e && e.t === 'text') {
      on('[data-tx]', (i) => this.commit(() => { e.str = i.value; }, { check: false }), 'input');
      on('[data-tsize]', (i) => { const v = parseField(i.value); if (N(v, this.scope(), 0) > 0) this.commit(() => { e.size = v; }, { check: false }); });
      on('[data-trot]', (i) => this.commit(() => { e.rot = parseField(i.value); }, { check: false }));
      on('[data-tfont]', (i) => this.commit(() => { e.font = i.value; }, { check: false }));
      el.querySelectorAll('[data-talign] button').forEach((b) => b.addEventListener('click', () => { this.commit(() => { e.align = b.dataset.k; }, { check: false }); }));
    }
    if (e && e.t === 'offset') on('[data-off]', (i) => this.commit(() => { e.d = parseField(i.value); }, { check: false }));
    const ci = el.querySelector('[data-c="dist"]');
    if (ci) ci.addEventListener('keydown', (k) => { if (k.key === 'Enter') this.calibConfirm(); });
    const hc = el.querySelector('[data-t="holes"]');
    if (hc) hc.addEventListener('change', () => { this.trace.params.holes = hc.checked; this.runTrace(); });
    el.querySelectorAll('input[data-ph]').forEach((inp) => inp.addEventListener('change', () => { this.snapshot(); const v = N(parseField(inp.value), this.scope(), 0); this.sk.photo[inp.dataset.ph] = v; this.redraw(); }));
  }
  propAction(a) {
    const ids = [...this.sel], one = ids[0];
    if (a === 'del') { this.act('del'); return; }
    if (a === 'cons') { this.act('cons'); return; }
    if (a === 'dup') { this.act('dup'); return; }
    if (a === 'h' || a === 'v') { this.commit(() => { this.sk.cons = this.sk.cons.filter((q) => !((q.t === 'h' || q.t === 'v') && q.l === one)); addCon(this.sk, { t: a, l: one }); }); return; }
    if (a === 'fix') { this.picks = [{ id: one, kind: 'pt' }]; const t = this.tool; this.tool = 'fix'; this.tryConstraint(); this.tool = t; this.picks = []; this.renderProps(); return; }
    if (a === 'calib') return this.startCalib();
    if (a === 'move') { this.mode = this.mode === 'photoMove' ? null : 'photoMove'; this.setBanner(this.mode ? 'Glissez la photo pour la déplacer.' : '', this.mode ? [['Terminé', () => this.propAction('move')]] : []); this.renderProps(); return; }
    if (a === 'trace') return this.startTrace();
    if (a === 'rmphoto') { this.snapshot(); delete this.sk.photo; this.photoImg = null; this.renderProps(); this.redraw(); return; }
    if (a.startsWith('preset:')) { const i = this.propsEl.querySelector('[data-c="dist"]'); if (i) { i.value = a.slice(7).replace('.', ','); this.calibConfirm(); } return; }
    if (a === 'calib-ok') return this.calibConfirm();
    if (a === 'calib-cancel') { this.calib = null; this.mode = null; this.setBanner(''); this.renderProps(); this.redraw(); return; }
    if (a === 'trace-ok') return this.commitTrace();
    if (a === 'trace-cancel') { this.trace = null; this.renderProps(); this.redraw(); }
  }

  // ---------- saisie clavier des cotes pendant le tracé ----------
  showHud(first) {
    const t = this.tool, d = this.draw;
    const fields = t === 'line' ? [['Longueur', 'len'], ['Angle °', 'ang']] : t === 'circle' || t === 'poly' ? [['Diamètre', 'd']] : [['Largeur', 'w'], ['Hauteur', 'h']];
    this.hudEl.hidden = false;
    this.hudEl.innerHTML = fields.map(([l, k]) => `<label><span>${l}</span><input data-h="${k}" inputmode="decimal" autocomplete="off"></label>`).join('') + '<small>Entrée pour valider, Tab pour changer de champ</small>';
    const inputs = [...this.hudEl.querySelectorAll('input')];
    inputs[0].value = first || ''; inputs[0].focus();
    const cur = this.cursor ? this.toPX(this.cursor) : [this.W / 2, this.H / 2];
    this.hudEl.style.left = Math.min(this.W - 200, cur[0] + 16) + 'px'; this.hudEl.style.top = Math.min(this.H - 120, cur[1] + 16) + 'px';
    inputs.forEach((inp) => inp.addEventListener('keydown', (k) => {
      if (k.key === 'Escape') { this.hideHud(); return; }
      if (k.key !== 'Enter') return;
      k.preventDefault();
      const vals = {}; inputs.forEach((q) => { if (q.value.trim()) vals[q.dataset.h] = parseField(q.value); });
      this.hideHud();
      this.hudCommit(vals, d);
    }));
  }
  hideHud() { if (this.hudEl) { this.hudEl.hidden = true; this.hudEl.innerHTML = ''; } }
  hudCommit(v, d) {
    const sc = this.scope(), num = (x, def) => { const n = N(x, sc, NaN); return isFinite(n) ? n : def; };
    if (this.tool === 'line' && d && d.last) {
      const S = this.P(d.last), cur = this.cursor || [S[0] + 10, S[1]];
      let ang = Math.atan2(cur[1] - S[1], cur[0] - S[0]);
      if (v.ang !== undefined) ang = (num(v.ang, 0) * Math.PI) / 180;
      const L = v.len !== undefined ? num(v.len, dist(S, cur)) : dist(S, cur);
      if (!(L > 0)) return;
      const E0 = [S[0] + L * Math.cos(ang), S[1] + L * Math.sin(ang)];
      this.lineTap({ p: E0 });
      const lid = d.prev;
      if (lid) {
        if (v.len !== undefined) addCon(this.sk, { t: 'dim', k: 'len', l: lid, val: v.len });
        if (v.ang !== undefined && !this.sk.cons.some((q) => (q.t === 'h' || q.t === 'v') && q.l === lid)) { const a = num(v.ang, 0); addCon(this.sk, { t: 'dim', k: 'ang', l1: 'AX', l2: lid, val: Math.abs(a), s: a < 0 ? -1 : 1 }); }
        this.solve(true);
      }
      return;
    }
    if (d && d.a) {
      const A = d.a.p, B = d.b ? d.b.p : A;
      if (this.tool === 'circle' || this.tool === 'poly') { const D = num(v.d, 2 * dist(A, B)); d.b = { p: [A[0] + D / 2, A[1]] }; d.dims = this.tool === 'circle' ? { d: v.d } : {}; }
      else {
        const sx = B[0] >= A[0] ? 1 : -1, sy = B[1] >= A[1] ? 1 : -1, k = this.tool === 'rectc' ? 0.5 : 1;
        const w = num(v.w, Math.abs(B[0] - A[0]) / k), h = num(v.h, Math.abs(B[1] - A[1]) / k);
        d.b = { p: [A[0] + sx * w * k, A[1] + sy * h * k] }; d.dims = { w: v.w ?? r3(w), h: v.h ?? r3(h) };
      }
      this.draw = d; this.commitShape();
    }
  }
  updateDraft(mm, e) { if (this.draw && this.draw.a && !this.draw.armed) this.draw.b = this.snapPt(mm, e); }

  // ---------- photo ----------
  photoHTML() {
    const p = this.sk.photo;
    return `<div class="pp-sep"></div><div class="pp-h"><b>Photo</b><span class="grow"></span><button class="ib danger" data-p="rmphoto" title="Retirer la photo">${ic('trash', 18)}</button></div>
      <div class="pp-btns"><button class="btn sm" data-p="calib">${ic('ruler', 16)}<span>Calibrer</span></button><button class="btn sm ${this.mode === 'photoMove' ? 'primary' : ''}" data-p="move">${ic('move', 16)}<span>Déplacer</span></button><button class="btn sm" data-p="trace">${ic('wand', 16)}<span>Détourer auto</span></button></div>
      <label class="rng"><span>Opacité</span><input type="range" min="10" max="100" value="${Math.round(p.op * 100)}" data-r="op"></label>
      <div class="pp-grid"><label><span>Rotation (°)</span><input data-ph="rot" value="${fmt(p.rot || 0)}"></label><label><span>Largeur réelle (mm)</span><input data-ph="w" value="${fmt(+p.w.toFixed(1))}"></label></div>`;
  }
  rangeInput(r) {
    if (r.dataset.r === 'op') { this.sk.photo.op = +r.value / 100; this.redraw(); }
    else if (r.dataset.r === 'sens') { this.trace.params.sens = +r.value; this.runTrace(); }
    else if (r.dataset.r === 'eps') { this.trace.params.eps = +r.value / 10; this.runTrace(); }
  }
  loadPhotoImg() {
    const p = this.sk.photo;
    if (!p) { this.photoImg = null; return; }
    const src = this.srcs.get(p.k);
    if (!src) { this.photoImg = null; return; }
    const img = new Image();
    img.onload = () => { this.photoImg = img; this.redraw(); };
    img.src = src;
  }
  loadPhotoFile(file) {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const M = 1600, k = Math.min(1, M / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const src = c.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(url);
      this.snapshot();
      const key = 'p' + this.srcs.size + '_' + Date.now();
      this.srcs.set(key, src);
      const c0 = this.toMM(this.W / 2, this.H / 2);
      this.sk.photo = { k: key, cx: r3(c0[0]), cy: r3(c0[1]), w: r3((this.W / this.view.s) * 0.7), ar: c.height / c.width, rot: 0, op: 0.75 };
      this.sel.clear(); this.loadPhotoImg(); this.renderProps(); this.startCalib();
    };
    img.onerror = () => { URL.revokeObjectURL(url); this.api.toast('Image illisible'); };
    img.src = url;
  }
  startCalib() {
    if (!this.sk.photo) return;
    this.setTool('select'); this.mode = 'calib'; this.calib = { pts: [] };
    this.setBanner('Calibrage : touchez 2 points de la photo dont vous connaissez la distance réelle (ex. les deux bords d’une carte bancaire).', [['Annuler', () => this.propAction('calib-cancel')]]);
    this.renderProps(); this.redraw();
  }
  calibTap(mm) {
    const c = this.calib;
    if (!c || c.ask) return;
    c.pts.push(mm);
    if (c.pts.length === 2) { c.ask = true; this.setBanner(''); this.renderProps(); const inp = this.propsEl.querySelector('[data-c="dist"]'); if (inp) inp.focus(); }
    this.redraw();
  }
  calibHTML() {
    return `<div class="pp-h"><b>Distance réelle entre A et B</b></div>
      <div class="pp-grid one"><label><span>Distance (mm)</span><input data-c="dist" inputmode="decimal" placeholder="ex. 85,6" autocomplete="off"></label></div>
      <div class="pp-btns"><button class="btn sm" data-p="preset:85.6">Carte (85,6)</button><button class="btn sm" data-p="preset:54">Carte (54)</button><button class="btn sm" data-p="preset:297">A4 (297)</button><button class="btn sm" data-p="preset:210">A4 (210)</button></div>
      <div class="pp-btns"><button class="btn sm" data-p="calib-cancel">Annuler</button><button class="btn sm primary" data-p="calib-ok">${ic('check', 16)}<span>Appliquer</span></button></div>`;
  }
  calibConfirm() {
    const inp = this.propsEl.querySelector('[data-c="dist"]');
    const real = N(parseField(inp.value), this.scope(), 0);
    if (!(real > 0)) { inp.classList.add('bad'); return; }
    const [A, B] = this.calib.pts, cur = dist(A, B);
    if (cur < 1e-6) { this.api.toast('Les deux points sont confondus'); return; }
    this.snapshot();
    const k = real / cur, ph = this.sk.photo;
    ph.w *= k; ph.cx = A[0] + (ph.cx - A[0]) * k; ph.cy = A[1] + (ph.cy - A[1]) * k;
    this.calib = null; this.mode = null; this.setBanner(''); this.renderProps(); this.fitView();
    this.api.toast('Photo calibrée : le dessin est maintenant à l’échelle réelle');
  }
  startTrace() {
    const ph = this.sk.photo;
    if (!ph || !this.photoImg) return;
    const M = 640, im = this.photoImg, k = Math.min(1, M / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(8, Math.round(im.naturalWidth * k)); c.height = Math.max(8, Math.round(im.naturalHeight * k));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, c.width, c.height);
    const data = g.getImageData(0, 0, c.width, c.height);
    const img = { data: data.data, width: c.width, height: c.height };
    img.dist = colorDistance(img);
    this.trace = { img, params: { sens: 35, eps: 1.2, holes: true }, res: null };
    this.mode = null; this.setBanner(''); this.runTrace(); this.renderProps();
  }
  traceHTML() {
    const t = this.trace, n = t.res ? t.res.loops.length : 0;
    return `<div class="pp-h"><b>Détourage automatique</b></div>
      <div class="pp-note">L’objet doit contraster avec le fond (ex. pièce sur feuille blanche), photo prise bien à la verticale.</div>
      <label class="rng"><span>Sensibilité</span><input type="range" min="5" max="120" value="${t.params.sens}" data-r="sens"></label>
      <label class="rng"><span>Simplification</span><input type="range" min="3" max="60" value="${Math.round(t.params.eps * 10)}" data-r="eps"></label>
      <label class="chk"><input type="checkbox" data-t="holes" ${t.params.holes ? 'checked' : ''}><span>Garder les trous intérieurs</span></label>
      <div class="pp-note" data-t="count">${n ? n + ' contour(s) détecté(s)' : 'Aucun contour : augmentez la sensibilité.'}</div>
      <div class="pp-btns"><button class="btn sm" data-p="trace-cancel">Annuler</button><button class="btn sm primary" data-p="trace-ok">${ic('check', 16)}<span>Ajouter au dessin</span></button></div>`;
  }
  runTrace() {
    const t = this.trace;
    if (!t) return;
    clearTimeout(this._tt);
    this._tt = setTimeout(() => {
      t.res = traceImage(t.img, t.params);
      const cnt = this.propsEl.querySelector('[data-t="count"]'), n = t.res.loops.length;
      if (cnt) cnt.textContent = n ? n + ' contour(s) détecté(s)' : 'Aucun contour : augmentez la sensibilité.';
      this.redraw();
    }, 40);
  }
  traceToMM(pt) {
    const ph = this.sk.photo, t = this.trace, w = ph.w, h = ph.w * ph.ar;
    const u = (pt[0] / t.img.width - 0.5) * w, v = (0.5 - pt[1] / t.img.height) * h;
    const a = ((ph.rot || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    return [ph.cx + u * ca - v * sa, ph.cy + u * sa + v * ca];
  }
  commitTrace() {
    const t = this.trace;
    if (!t || !t.res || !t.res.loops.length) { this.api.toast('Rien à ajouter'); return; }
    this.commit(() => { for (const l of t.res.loops) this.sk.ents.push({ id: eid('v'), t: 'curve', closed: true, pts: l.pts.map((p) => { const m = this.traceToMM(p); return [r3(m[0]), r3(m[1])]; }) }); }, { check: false });
    this.trace = null;
    if (this.sk.photo) this.sk.photo.op = 0.35;
    this.api.toast('Contour ajouté. Pour qu’une pièce s’emboîte, ajoutez un décalage (outil Décalage, ex. 0,2 mm).');
    this.renderProps(); this.redraw();
  }

  // ---------- rendu ----------
  redraw() { if (!this.isOpen || this._rq) return; this._rq = requestAnimationFrame(() => { this._rq = 0; this.paint(); }); }
  updateStatus(mm) {
    const { m } = this.gridSteps(), nf = this.free ? this.free.size : 0;
    this.statusEl.textContent = `X ${fmt(r3(mm[0]), 2)} · Y ${fmt(r3(mm[1]), 2)} mm · grille ${m} mm · ${nf ? nf + ' point(s) libre(s)' : 'entièrement contrainte'}${this.snapOn ? '' : ' · aimant off'}`;
  }
  line(a, b) { const ctx = this.ctx, p = this.toPX(a), q = this.toPX(b); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
  poly(pts, closed) { const ctx = this.ctx; ctx.beginPath(); pts.forEach((p, i) => { const q = this.toPX(p); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); if (closed) ctx.closePath(); }
  pill(text, q, opts = {}) {
    const ctx = this.ctx;
    ctx.font = '600 12px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12, h = 20;
    ctx.fillStyle = opts.bg || this.col.pill;
    ctx.beginPath(); ctx.roundRect(q[0] - w / 2, q[1] - h / 2, w, h, 6); ctx.fill();
    if (opts.stroke) { ctx.strokeStyle = opts.stroke; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.fillStyle = opts.fg || this.col.pillText; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, q[0], q[1] + 0.5);
    return { x: q[0], y: q[1], w, h };
  }
  entColor(id, cons) {
    const c = this.col;
    if (this.sel.has(id) || this.picks.some((q) => q.id === id)) return c.sel;
    if (cons) return c.cons;
    const e = this.E(id);
    if (!e || !this.free) return c.free;
    if (e.t === 'curve') return e.ref ? c.refLine : c.done;
    const refs = e.t === 'offset' ? [] : entRefs(e);
    const free = refs.some((r) => this.free.has(r)) || (e.t === 'circle' && this.free.has(e.id));
    return free ? c.free : c.done;
  }
  paint() {
    if (!this.isOpen || !this.col) return;
    const ctx = this.ctx, c = this.col, v = this.view, W = this.W, H = this.H;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H);
    const { m, M } = this.gridSteps(), tl = this.toMM(0, 0), br = this.toMM(W, H);
    ctx.lineWidth = 1;
    for (let x = Math.floor(tl[0] / m) * m; x <= br[0]; x += m) { const px = Math.round(v.x + x * v.s) + 0.5; ctx.strokeStyle = Math.abs(x % M) < 1e-6 ? c.grid2 : c.grid; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke(); }
    for (let y = Math.floor(br[1] / m) * m; y <= tl[1]; y += m) { const py = Math.round(v.y - y * v.s) + 0.5; ctx.strokeStyle = Math.abs(y % M) < 1e-6 ? c.grid2 : c.grid; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke(); }
    ctx.lineWidth = this.hover && (this.hover.id === 'AX') ? 3 : 1.5; ctx.strokeStyle = c.ax; ctx.beginPath(); ctx.moveTo(0, Math.round(v.y) + 0.5); ctx.lineTo(W, Math.round(v.y) + 0.5); ctx.stroke();
    ctx.lineWidth = this.hover && (this.hover.id === 'AY') ? 3 : 1.5; ctx.strokeStyle = c.ay; ctx.beginPath(); ctx.moveTo(Math.round(v.x) + 0.5, 0); ctx.lineTo(Math.round(v.x) + 0.5, H); ctx.stroke();
    const ph = this.sk.photo;
    if (ph && this.photoImg) {
      ctx.save(); const [cx, cy] = this.toPX([ph.cx, ph.cy]); ctx.translate(cx, cy); ctx.rotate(-((ph.rot || 0) * Math.PI) / 180); ctx.globalAlpha = ph.op;
      ctx.drawImage(this.photoImg, (-ph.w / 2) * v.s, (-ph.w * ph.ar / 2) * v.s, ph.w * v.s, ph.w * ph.ar * v.s); ctx.restore();
    }
    ctx.fillStyle = c.ref; ctx.strokeStyle = c.refLine; ctx.lineWidth = 1;
    ctx.beginPath(); for (const l of this.ref) { l.forEach((p, i) => { const q = this.toPX(p); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); } ctx.fill('evenodd'); ctx.stroke();
    // zones fermées (profils)
    const ev = this.ev;
    if (ev) {
      try {
        const regs = ev.regions, idx = hasV2(this.sk) ? defaultRegions(regs) : regs.map((_, i) => i);
        ctx.fillStyle = c.fill;
        for (const i of idx) { const r = regs[i]; ctx.beginPath(); for (const ring of [r.outer, ...r.holes]) { ring.forEach((p, k) => { const q = this.toPX(p); k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); } ctx.fill('evenodd'); }
      } catch (e) { /* */ }
      // courbes
      for (const cv of ev.curves) {
        const col = cv.kind === 'shape' ? (this.sel.has(cv.id) ? c.sel : c.free) : this.entColor(cv.id, cv.cons);
        const hov = this.hover && this.hover.id === cv.id;
        ctx.strokeStyle = col; ctx.lineWidth = hov || this.sel.has(cv.id) ? 3 : cv.cons ? 1.2 : 2;
        ctx.setLineDash(cv.cons ? [6, 4] : []);
        this.poly(cv.pts, cv.closed); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // points
    for (const e of this.sk.ents) {
      if (e.t !== 'pt') continue;
      const q = this.toPX([e.x, e.y]), sel = this.sel.has(e.id) || this.picks.some((p) => p.id === e.id), hov = this.hover && this.hover.id === e.id;
      const fixed = e.fixed || this.sk.cons.some((k) => k.t === 'fix' && k.p === e.id);
      ctx.fillStyle = sel ? c.sel : fixed ? c.done : this.free && this.free.has(e.id) ? c.free : c.done;
      ctx.beginPath(); ctx.arc(q[0], q[1], sel || hov ? 5 : e.cons ? 2.5 : 3.2, 0, 7);
      if (e.cons) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5; ctx.stroke(); } else ctx.fill();
      if (fixed) { ctx.strokeStyle = c.done; ctx.lineWidth = 1.5; ctx.strokeRect(q[0] - 6, q[1] - 6, 12, 12); }
    }
    { const q = this.toPX([0, 0]); ctx.fillStyle = this.sel.has('O') || (this.hover && this.hover.id === 'O') ? c.sel : c.done; ctx.beginPath(); ctx.arc(q[0], q[1], 3.5, 0, 7); ctx.fill(); }
    this.paintDims();
    if (this.tab === 'constrain' || this.sel.size) this.paintGlyphs();
    this.paintDraft();
    if (this.calib) this.paintCalib();
    if (this.trace && this.trace.res) {
      ctx.lineWidth = 2;
      for (const l of this.trace.res.loops) { ctx.strokeStyle = l.hole ? '#c2403a' : '#e0913f'; ctx.fillStyle = l.hole ? 'rgba(194,64,58,.16)' : 'rgba(224,145,63,.18)'; this.poly(l.pts.map((p) => this.traceToMM(p)), true); ctx.fill(); ctx.stroke(); }
    }
    const g = this.gest;
    if (g && g.kind === 'box' && g.cur) { const a = this.toPX(g.start), b = this.toPX(g.cur); ctx.strokeStyle = c.sel; ctx.fillStyle = 'rgba(47,138,216,.1)'; ctx.lineWidth = 1; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
    // aimantation
    if (this.hover && this.hover.p && this.tool !== 'select' && this.tab === 'draw') {
      const q = this.toPX(this.hover.p); ctx.strokeStyle = this.hover.id ? '#e0913f' : this.hover.on ? c.sel : c.free; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q[0], q[1], this.hover.id ? 7 : this.hover.on ? 5 : 3, 0, 7); ctx.stroke();
    }
  }
  // géométrie d'affichage d'une cote
  dimGeo(c) {
    const P = (id) => this.P(id);
    try {
      if (['len', 'dist', 'dx', 'dy', 'pld'].includes(c.k)) {
        let A, B;
        if (c.k === 'len') [A, B] = this.lineEnds(c.l);
        else if (c.k === 'pld') { const [L1, L2] = this.lineEnds(c.l), p = P(c.p), d = [L2[0] - L1[0], L2[1] - L1[1]], t = ((p[0] - L1[0]) * d[0] + (p[1] - L1[1]) * d[1]) / ((d[0] * d[0] + d[1] * d[1]) || 1); A = [L1[0] + d[0] * t, L1[1] + d[1] * t]; B = p; }
        else { A = P(c.a); B = P(c.b); }
        let dir = [B[0] - A[0], B[1] - A[1]];
        if (c.k === 'dx') dir = [B[0] - A[0] || 1e-9, 0];
        if (c.k === 'dy') dir = [0, B[1] - A[1] || 1e-9];
        const L = Math.hypot(...dir) || 1, u = [dir[0] / L, dir[1] / L], n = [-u[1], u[0]];
        const base = c.k === 'dx' ? [[A[0], A[1]], [A[0] + dir[0], A[1]]] : c.k === 'dy' ? [[A[0], A[1]], [A[0], A[1] + dir[1]]] : [A, B];
        const mid = [(base[0][0] + base[1][0]) / 2, (base[0][1] + base[1][1]) / 2];
        const off = c.off ?? (c.k === 'pld' ? 0 : 22 / this.view.s);
        return { A, B, a2: base[0], b2: base[1], u, n, off, mid, label: [mid[0] + n[0] * off, mid[1] + n[1] * off] };
      }
      if (c.k === 'dia' || c.k === 'rad') {
        const e = this.E(c.c), C = P(e.c), r = this.rad(e);
        let ang = Math.PI / 4;
        if (e.t === 'arc') { const a0 = Math.atan2(P(e.a)[1] - C[1], P(e.a)[0] - C[0]); let sw = Math.atan2(P(e.b)[1] - C[1], P(e.b)[0] - C[0]) - a0; while (sw <= 0) sw += 2 * Math.PI; ang = a0 + sw / 2; }
        const anchor = [C[0] + r * Math.cos(ang), C[1] + r * Math.sin(ang)], lo = c.lo || [Math.cos(ang) * 14 / this.view.s, Math.sin(ang) * 14 / this.view.s];
        return { C, r, ang, anchor, label: [anchor[0] + lo[0], anchor[1] + lo[1]] };
      }
      if (c.k === 'ang') {
        const [A, B] = this.lineEnds(c.l1), [C2, D] = this.lineEnds(c.l2);
        const d1 = [B[0] - A[0], B[1] - A[1]], d2 = [D[0] - C2[0], D[1] - C2[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
        let X = [(A[0] + C2[0]) / 2, (A[1] + C2[1]) / 2];
        if (Math.abs(den) > 1e-9) { const t = ((C2[0] - A[0]) * d2[1] - (C2[1] - A[1]) * d2[0]) / den; X = [A[0] + d1[0] * t, A[1] + d1[1] * t]; }
        const a1 = Math.atan2(d1[1], d1[0]), a2 = Math.atan2(d2[1], d2[0]);
        let sw = a2 - a1; while (sw > Math.PI) sw -= 2 * Math.PI; while (sw < -Math.PI) sw += 2 * Math.PI;
        const R = 30 / this.view.s, am = a1 + sw / 2, anchor = [X[0] + R * Math.cos(am), X[1] + R * Math.sin(am)], lo = c.lo || [0, 0];
        return { X, R, a1, sw, anchor, label: [anchor[0] + lo[0], anchor[1] + lo[1]] };
      }
    } catch (e) { return null; }
    return null;
  }
  paintDims() {
    const ctx = this.ctx, col = this.col;
    this.labels = [];
    const arrow = (p, dir) => { const q = this.toPX(p), a = Math.atan2(-dir[1], dir[0]); ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] - 8 * Math.cos(a - 0.35), q[1] - 8 * Math.sin(a - 0.35)); ctx.lineTo(q[0] - 8 * Math.cos(a + 0.35), q[1] - 8 * Math.sin(a + 0.35)); ctx.closePath(); ctx.fill(); };
    for (const c of this.sk.cons) {
      if (c.t !== 'dim') continue;
      const g = this.dimGeo(c);
      if (!g) continue;
      const sel = this.sel.has(c.id), bad = this.conflict.has(c.id) || (this.badCons && this.badCons.has(c.id));
      const cc = bad ? col.bad : sel ? col.sel : col.dim;
      ctx.strokeStyle = cc; ctx.fillStyle = cc; ctx.lineWidth = 1;
      const val = N(c.val, this.scope(), NaN);
      let txt = (c.k === 'dia' ? 'Ø' : c.k === 'rad' ? 'R' : '') + fmt(val, 2) + (c.k === 'ang' ? '°' : '');
      if (typeof c.val === 'string' && !/^-?[\d.,]+$/.test(c.val)) txt = 'ƒ ' + txt;
      if (g.n) {
        const o = [g.n[0] * g.off, g.n[1] * g.off], a = [g.a2[0] + o[0], g.a2[1] + o[1]], b = [g.b2[0] + o[0], g.b2[1] + o[1]];
        if (Math.abs(g.off) > 1e-9) { this.line(g.a2, a); this.line(g.B, b); }
        this.line(a, b); arrow(a, [-g.u[0], -g.u[1]]); arrow(b, g.u);
      } else if (g.C) { const e2 = [g.C[0] + g.r * Math.cos(g.ang), g.C[1] + g.r * Math.sin(g.ang)]; this.line(c.k === 'dia' ? [g.C[0] - g.r * Math.cos(g.ang), g.C[1] - g.r * Math.sin(g.ang)] : g.C, g.label); arrow(e2, [Math.cos(g.ang), Math.sin(g.ang)]); }
      else if (g.X) { const q = this.toPX(g.X); ctx.beginPath(); ctx.arc(q[0], q[1], g.R * this.view.s, -g.a1, -(g.a1 + g.sw), g.sw > 0); ctx.stroke(); }
      const L = this.pill(txt, this.toPX(g.label), { bg: sel ? col.sel : bad ? col.bad : col.glyph, fg: sel || bad ? '#fff' : col.dim, stroke: sel ? null : col.dim });
      this.labels.push({ ...L, id: c.id, kind: 'dim' });
    }
  }
  paintGlyphs() {
    const ctx = this.ctx, col = this.col, slots = new Map();
    const anchor = (c) => {
      const lm = (id) => { const [A, B] = this.lineEnds(id); return [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; };
      if (c.l && this.kindOf(c.l) === 'line' && c.l !== 'AX' && c.l !== 'AY' && !c.p) return lm(c.l);
      if (c.l1) return lm(c.l1);
      if (c.p) return this.P(c.p);
      if (c.p1) return this.P(c.p1);
      if (c.a) return this.P(c.a);
      if (c.e1) { const e = this.E(c.e1); if (!e) return null; if (e.t === 'line') return lm(c.e1); const C = this.P(e.c); return [C[0], C[1] + this.rad(e)]; }
      return null;
    };
    for (const c of this.sk.cons) {
      if (c.t === 'dim' || !GLYPH[c.t]) continue;
      if (this.tab !== 'constrain' && !refsOf(c).some((r) => this.sel.has(r)) && !this.sel.has(c.id)) continue;
      const a = anchor(c); if (!a) continue;
      const q = this.toPX(a), key = Math.round(q[0] / 10) + ',' + Math.round(q[1] / 10), k = slots.get(key) || 0; slots.set(key, k + 1);
      const pos = [q[0] + 12 + k * 18, q[1] - 14];
      const sel = this.sel.has(c.id), bad = this.conflict.has(c.id);
      const L = this.pill(GLYPH[c.t], pos, { bg: sel ? col.sel : bad ? col.bad : col.glyph, fg: sel || bad ? '#fff' : col.text, stroke: sel ? null : col.grid2 });
      this.labels.push({ ...L, id: c.id, kind: 'con' });
    }
  }
  paintDraft() {
    const d = this.draw, ctx = this.ctx, c = this.col;
    if (!d) return;
    ctx.strokeStyle = c.sel; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    const cur = this.hover && this.hover.p ? this.hover.p : this.cursor;
    if (d.tool === 'line' && d.last && cur) {
      const S = this.P(d.last);
      if (d.arcTo && d.prev) { const g = this.tangentArcGeo(S, d.arcTo.p, this.tangentDir()); if (g) { const pts = g.left ? arcPts(g.C, S, d.arcTo.p) : arcPts(g.C, d.arcTo.p, S); this.poly(pts, false); ctx.stroke(); } }
      else if (!this.gest) { this.line(S, cur); ctx.stroke(); const L = dist(S, cur), a = (Math.atan2(cur[1] - S[1], cur[0] - S[0]) * 180) / Math.PI; ctx.setLineDash([]); this.pill(fmt(L, 2) + ' mm · ' + fmt(a, 1) + '°', [this.toPX(cur)[0], this.toPX(cur)[1] - 22]); }
    }
    if ((d.tool === 'arc' || d.tool === 'slot') && d.pts && cur) {
      const P = d.pts.map((q) => q.p);
      if (d.tool === 'arc') { if (P.length === 1) this.line(P[0], cur); else { const C = circum(P[0], P[1], cur); if (C) { const ang = (p) => Math.atan2(p[1] - C[1], p[0] - C[0]), n2 = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); const ccw = n2(ang(cur) - ang(P[0])) < n2(ang(P[1]) - ang(P[0])); this.poly(ccw ? arcPts(C, P[0], P[1]) : arcPts(C, P[1], P[0]), false); } else this.line(P[0], P[1]); } }
      else if (P.length === 1) this.line(P[0], cur);
      else { const L = dist(P[0], P[1]) || 1, w = Math.abs(((cur[0] - P[0][0]) * (P[1][1] - P[0][1]) - (cur[1] - P[0][1]) * (P[1][0] - P[0][0])) / L); const n = [-(P[1][1] - P[0][1]) / L * w, (P[1][0] - P[0][0]) / L * w]; this.poly([[P[0][0] + n[0], P[0][1] + n[1]], [P[1][0] + n[0], P[1][1] + n[1]], [P[1][0] - n[0], P[1][1] - n[1]], [P[0][0] - n[0], P[0][1] - n[1]]], true); }
      ctx.stroke();
    }
    if (d.a && d.b) {
      const A = d.a.p, B = d.b.p;
      if (d.tool === 'rect') { this.poly([A, [B[0], A[1]], B, [A[0], B[1]]], true); ctx.stroke(); ctx.setLineDash([]); this.pill(fmt(Math.abs(B[0] - A[0]), 2) + ' × ' + fmt(Math.abs(B[1] - A[1]), 2), [this.toPX(B)[0], this.toPX(B)[1] - 22]); }
      else if (d.tool === 'rectc') { const dx = B[0] - A[0], dy = B[1] - A[1]; this.poly([[A[0] - dx, A[1] - dy], [A[0] + dx, A[1] - dy], [A[0] + dx, A[1] + dy], [A[0] - dx, A[1] + dy]], true); ctx.stroke(); ctx.setLineDash([]); this.pill(fmt(Math.abs(2 * dx), 2) + ' × ' + fmt(Math.abs(2 * dy), 2), [this.toPX(B)[0], this.toPX(B)[1] - 22]); }
      else if (d.tool === 'circle' || d.tool === 'poly') {
        const r = dist(A, B), q = this.toPX(A);
        if (d.tool === 'circle') { ctx.beginPath(); ctx.arc(q[0], q[1], r * this.view.s, 0, 7); ctx.stroke(); }
        else { const a0 = Math.atan2(B[1] - A[1], B[0] - A[0]), pts = []; for (let i = 0; i < this.polyN; i++) { const a = a0 + (2 * Math.PI * i) / this.polyN; pts.push([A[0] + r * Math.cos(a), A[1] + r * Math.sin(a)]); } this.poly(pts, true); ctx.stroke(); }
        ctx.setLineDash([]); this.pill('Ø ' + fmt(2 * r, 2), [this.toPX(B)[0], this.toPX(B)[1] - 22]);
      }
    }
    if (d.tool === 'free' && d.pts) { this.poly(d.pts, false); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  paintCalib() {
    const ctx = this.ctx;
    ctx.fillStyle = '#e0913f'; ctx.strokeStyle = '#e0913f'; ctx.lineWidth = 2;
    const P = this.calib.pts.map((p) => this.toPX(p));
    P.forEach((q, i) => { ctx.beginPath(); ctx.arc(q[0], q[1], 6, 0, 7); ctx.fill(); this.pill(i ? 'B' : 'A', [q[0], q[1] - 18]); });
    if (P.length === 2) { ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); ctx.lineTo(P[1][0], P[1][1]); ctx.stroke(); }
  }
}

function circum(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
  return [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
}
