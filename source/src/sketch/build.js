// Création d'entités d'esquisse v2 (avec contraintes et cotes usuelles)
let _n = 1;
export const eid = (p) => p + Date.now().toString(36).slice(-5) + (_n++).toString(36);

export function ensure(sk) { if (!sk.ents) sk.ents = []; if (!sk.cons) sk.cons = []; sk.v = 2; return sk; }
export function addPt(sk, x, y, extra = {}) { const id = eid('p'); sk.ents.push({ id, t: 'pt', x, y, ...extra }); return id; }
export function addLine(sk, a, b, extra = {}) { const id = eid('l'); sk.ents.push({ id, t: 'line', a, b, ...extra }); return id; }
export function addCon(sk, c) { const id = eid('c'); sk.cons.push({ id, ...c }); return id; }
const fmtv = (v) => +(+v).toFixed(3);

// Rectangle par deux coins : 4 lignes, horizontales/verticales, cotes largeur/hauteur
export function addRect(sk, x0, y0, x1, y1, { dims = true, w, h, center = false } = {}) {
  ensure(sk);
  const p = [addPt(sk, x0, y0), addPt(sk, x1, y0), addPt(sk, x1, y1), addPt(sk, x0, y1)];
  const l = [addLine(sk, p[0], p[1]), addLine(sk, p[1], p[2]), addLine(sk, p[2], p[3]), addLine(sk, p[3], p[0])];
  addCon(sk, { t: 'h', l: l[0] }); addCon(sk, { t: 'h', l: l[2] }); addCon(sk, { t: 'v', l: l[1] }); addCon(sk, { t: 'v', l: l[3] });
  if (dims) {
    addCon(sk, { t: 'dim', k: 'len', l: l[0], val: w ?? fmtv(Math.abs(x1 - x0)), off: -6 });
    addCon(sk, { t: 'dim', k: 'len', l: l[1], val: h ?? fmtv(Math.abs(y1 - y0)), off: -6 });
  }
  let c = null;
  if (center) {
    c = addPt(sk, (x0 + x1) / 2, (y0 + y1) / 2, { cons: true });
    const dg = addLine(sk, p[0], p[2], { cons: true });
    addCon(sk, { t: 'mid', p: c, l: dg });
  }
  return { p, l, c };
}

export function addCircle(sk, cx, cy, r, { dims = true, d } = {}) {
  ensure(sk);
  const c = addPt(sk, cx, cy);
  const id = eid('k');
  sk.ents.push({ id, t: 'circle', c, r });
  if (dims) addCon(sk, { t: 'dim', k: 'dia', c: id, val: d ?? fmtv(2 * r) });
  return { c, id };
}

// Arc par centre, début, fin (sens trigonométrique)
export function addArc(sk, c, a, b, extra = {}) { const id = eid('a'); sk.ents.push({ id, t: 'arc', c, a, b, ...extra }); return id; }

// Fente : deux centres, largeur
export function addSlot(sk, x0, y0, x1, y1, w, { dims = true } = {}) {
  ensure(sk);
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, r = w / 2;
  const c1 = addPt(sk, x0, y0), c2 = addPt(sk, x1, y1);
  const p1 = addPt(sk, x0 - nx * r, y0 - ny * r), p2 = addPt(sk, x1 - nx * r, y1 - ny * r), p3 = addPt(sk, x1 + nx * r, y1 + ny * r), p4 = addPt(sk, x0 + nx * r, y0 + ny * r);
  const l1 = addLine(sk, p1, p2), l2 = addLine(sk, p3, p4);
  const a2 = addArc(sk, c2, p2, p3), a1 = addArc(sk, c1, p4, p1);
  const ax = addLine(sk, c1, c2, { cons: true });
  addCon(sk, { t: 'tan', e1: l1, e2: a2 }); addCon(sk, { t: 'tan', e1: l2, e2: a2 }); addCon(sk, { t: 'tan', e1: l2, e2: a1 }); addCon(sk, { t: 'tan', e1: l1, e2: a1 });
  addCon(sk, { t: 'eq', e1: a1, e2: a2 });
  addCon(sk, { t: 'par', l1: l1, l2: ax });
  if (dims) { addCon(sk, { t: 'dim', k: 'len', l: ax, val: fmtv(L) }); addCon(sk, { t: 'dim', k: 'rad', c: a1, val: fmtv(r) }); }
  if (Math.abs(dy) < 1e-9) addCon(sk, { t: 'h', l: ax }); else if (Math.abs(dx) < 1e-9) addCon(sk, { t: 'v', l: ax });
  return { c1, c2, ax };
}

// Polygone régulier inscrit (cercle de construction)
export function addPolygon(sk, cx, cy, R, n, rot = 0, { dims = true } = {}) {
  ensure(sk);
  n = Math.max(3, Math.min(64, Math.round(n)));
  const c = addPt(sk, cx, cy);
  const circ = eid('k');
  sk.ents.push({ id: circ, t: 'circle', c, r: R, cons: true });
  const pts = [];
  for (let i = 0; i < n; i++) { const a = rot + (2 * Math.PI * i) / n; pts.push(addPt(sk, cx + R * Math.cos(a), cy + R * Math.sin(a))); }
  const ls = pts.map((p, i) => addLine(sk, p, pts[(i + 1) % n]));
  for (const p of pts) addCon(sk, { t: 'onc', p, c: circ });
  for (let i = 1; i < n; i++) addCon(sk, { t: 'eq', e1: ls[0], e2: ls[i] });
  if (dims) addCon(sk, { t: 'dim', k: 'dia', c: circ, val: fmtv(2 * R) });
  return { c, circ, ls };
}
