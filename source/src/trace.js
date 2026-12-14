// Détourage automatique d'une photo : objet vs fond -> contours (polylignes)
// Entrée : {data, width, height} (RGBA). Sortie : boucles en pixels.

function median(arr) {
  const a = Float32Array.from(arr).sort();
  return a[a.length >> 1];
}

function boxBlur(src, w, h, r) {
  if (r <= 0) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / k;
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// Distance de couleur au fond (médiane des bords), 0..255
export function colorDistance(img) {
  const { data, width: w, height: h } = img;
  const bw = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const R = [], G = [], B = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < bw || y < bw || x >= w - bw || y >= h - bw) {
        const i = (y * w + x) * 4;
        R.push(data[i]); G.push(data[i + 1]); B.push(data[i + 2]);
      }
    }
  }
  const br = median(R), bg = median(G), bb = median(B);
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const dr = data[i * 4] - br, dg = data[i * 4 + 1] - bg, db = data[i * 4 + 2] - bb;
    d[i] = Math.sqrt(dr * dr + dg * dg + db * db) / 1.732;
  }
  return boxBlur(d, w, h, 2);
}

// Marching squares -> boucles fermées
function contours(mask, w, h) {
  const W = w + 2, H = h + 2; // marge vide de 1 pixel
  const m = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[(y + 1) * W + x + 1] = mask[y * w + x];
  const segA = [], segB = [];
  const key = (X, Y) => Y * (2 * W + 4) + X;
  const T = (x, y) => key(2 * x + 1, 2 * y), Rr = (x, y) => key(2 * x + 2, 2 * y + 1), Bt = (x, y) => key(2 * x + 1, 2 * y + 2), L = (x, y) => key(2 * x, 2 * y + 1);
  const add = (a, b) => { segA.push(a); segB.push(b); };
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const c = (m[y * W + x] << 3) | (m[y * W + x + 1] << 2) | (m[(y + 1) * W + x + 1] << 1) | m[(y + 1) * W + x];
      switch (c) {
        case 1: add(L(x, y), Bt(x, y)); break;
        case 2: add(Bt(x, y), Rr(x, y)); break;
        case 3: add(L(x, y), Rr(x, y)); break;
        case 4: add(T(x, y), Rr(x, y)); break;
        case 5: add(T(x, y), L(x, y)); add(Bt(x, y), Rr(x, y)); break;
        case 6: add(T(x, y), Bt(x, y)); break;
        case 7: add(T(x, y), L(x, y)); break;
        case 8: add(T(x, y), L(x, y)); break;
        case 9: add(T(x, y), Bt(x, y)); break;
        case 10: add(T(x, y), Rr(x, y)); add(L(x, y), Bt(x, y)); break;
        case 11: add(T(x, y), Rr(x, y)); break;
        case 12: add(L(x, y), Rr(x, y)); break;
        case 13: add(Bt(x, y), Rr(x, y)); break;
        case 14: add(L(x, y), Bt(x, y)); break;
        default: break;
      }
    }
  }
  const adj = new Map();
  const push = (k, s) => { const a = adj.get(k); if (a) a.push(s); else adj.set(k, [s]); };
  for (let s = 0; s < segA.length; s++) { push(segA[s], s); push(segB[s], s); }
  const used = new Uint8Array(segA.length), kw = 2 * W + 4, loops = [];
  const dec = (k) => [((k % kw) / 2 - 1 + 0.5 - 0.5) , (Math.floor(k / kw) / 2 - 1)];
  for (let s0 = 0; s0 < segA.length; s0++) {
    if (used[s0]) continue;
    const pts = [];
    let s = s0, cur = segA[s0];
    used[s] = 1;
    pts.push(cur);
    cur = segB[s];
    let guard = 0;
    while (cur !== segA[s0] && guard++ < 5e6) {
      pts.push(cur);
      const nx = adj.get(cur);
      let nxt = -1;
      if (nx) for (const q of nx) if (!used[q]) { nxt = q; break; }
      if (nxt < 0) break;
      used[nxt] = 1;
      cur = segA[nxt] === cur ? segB[nxt] : segA[nxt];
      s = nxt;
    }
    if (pts.length >= 4) loops.push(pts.map((k) => { const X = k % kw, Y = Math.floor(k / kw); return [X / 2 - 1 + 0.5, Y / 2 - 1 + 0.5]; }));
  }
  return loops;
}

const area = (p) => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[(i + 1) % n]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };

function pip(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let dmax = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > eps && idx > 0) { keep[idx] = 1; st.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function simplifyClosed(pts, eps) {
  // coupe au point le plus éloigné du premier pour un résultat stable
  let far = 0, dm = -1;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > dm) { dm = d; far = i; } }
  const a = pts.slice(0, far + 1), b = pts.slice(far).concat([pts[0]]);
  const sa = rdp(a, eps), sb = rdp(b, eps);
  return sa.slice(0, -1).concat(sb.slice(0, -1));
}

// opts : sens (seuil 3..150), eps (px), holes (bool), minArea (px²)
export function traceImage(img, opts = {}) {
  const { sens = 40, eps = 1.5, holes = true } = opts;
  const { width: w, height: h } = img;
  const minArea = opts.minArea ?? Math.max(30, w * h * 0.0004);
  const dist = img.dist || colorDistance(img);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = dist[i] > sens ? 1 : 0;
  let loops = contours(mask, w, h).filter((l) => Math.abs(area(l)) >= minArea);
  loops.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  const info = loops.map((l) => ({ pts: l, a: Math.abs(area(l)) }));
  for (let i = 0; i < info.length; i++) {
    let depth = 0;
    for (let j = 0; j < i; j++) if (pip(info[i].pts[0], info[j].pts)) depth++;
    info[i].hole = depth % 2 === 1;
  }
  const out = [];
  for (const it of info) {
    if (it.hole && !holes) continue;
    const s = simplifyClosed(it.pts, eps);
    if (s.length >= 3) out.push({ pts: s, hole: it.hole });
  }
  return { loops: out, w, h, dist };
}
