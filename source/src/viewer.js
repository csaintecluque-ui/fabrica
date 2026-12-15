// Vue 3D (three.js), axe Z vers le haut comme sur un plateau d'imprimante — plusieurs corps
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { planeFromNormal, local2world, world2local } from './geom.js';
import { regionContains } from './sketch/model.js';

const THEMES = {
  light: { bg: 0xefe9dc, minor: 0xd6ccb9, major: 0xbfb199, edge: 0x24303c, edgeOp: 0.55, plate: 0xe3dbc9, sel: 0xe0913f, regOn: 0xd9822b, regOff: 0x8a7f6c },
  dark: { bg: 0x1f1915, minor: 0x30271f, major: 0x44372c, edge: 0xe8eef5, edgeOp: 0.4, plate: 0x251e18, sel: 0xf0a24f, regOn: 0xf0a24f, regOff: 0xa89c88 },
};
const lighten = (hex, k) => { const c = new THREE.Color(hex); return c.lerp(new THREE.Color(0xffffff), k).getHex(); };

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.dark = false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 8000);
    this.camera.up.set(0, 0, 1);
    this.scene.add(this.camera);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.invalidate());
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.05));
    const key = new THREE.DirectionalLight(0xffffff, 1.35); key.position.set(0.5, 0.7, 1.2); this.camera.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35); fill.position.set(-1, -0.3, 0.2); this.camera.add(fill);
    this.groups = {};
    for (const k of ['plate', 'model', 'sketch', 'region', 'ghost', 'hi', 'edgesel', 'arrow', 'rot']) { this.groups[k] = new THREE.Group(); this.scene.add(this.groups[k]); }
    this.plateSize = [230, 230];
    this.items = [];
    this.raycaster = new THREE.Raycaster();
    this.lineMats = new Set();
    this.setTheme(false);
    this.setView('iso');
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    this.bindArrow();
    this.bindRot();
  }

  setTheme(dark) {
    this.dark = dark;
    this.th = THEMES[dark ? 'dark' : 'light'];
    this.scene.background = new THREE.Color(this.th.bg);
    for (const it of this.items) { it.edges.material.color.setHex(this.th.edge); it.edges.material.opacity = this.th.edgeOp; }
    this.buildPlate();
    this.invalidate();
  }
  setPlate(w, d) { this.plateSize = [w, d]; this.buildPlate(); this.invalidate(); }
  buildPlate() {
    const g = this.groups.plate;
    this.clearGroup(g);
    const [w, d] = this.plateSize;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: this.th.plate, transparent: true, opacity: 0.55, depthWrite: false }));
    quad.position.z = -0.05;
    g.add(quad);
    const minor = [], major = [];
    for (let x = -Math.floor(w / 20) * 10; x <= w / 2 + 1e-6; x += 10) (x % 50 === 0 ? major : minor).push(x, -d / 2, 0, x, d / 2, 0);
    for (let y = -Math.floor(d / 20) * 10; y <= d / 2 + 1e-6; y += 10) (y % 50 === 0 ? major : minor).push(-w / 2, y, 0, w / 2, y, 0);
    const mk = (arr, col) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col })); };
    g.add(mk(minor, this.th.minor), mk(major, this.th.major));
    const ax = (to, col) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, ...to], 3)); return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col })); };
    g.add(ax([25, 0, 0], 0xd9534f), ax([0, 25, 0], 0x4caf6a), ax([0, 0, 25], 0x4a86d8));
  }
  resize() {
    const p = this.canvas.parentElement;
    const w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    for (const m of this.lineMats) m.resolution.set(w, h);
    this.invalidate();
  }
  invalidate() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); }); }
  render() { this.renderer.render(this.scene, this.camera); }
  clearGroup(g) {
    while (g.children.length) {
      const c = g.children.pop();
      c.traverse && c.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { this.lineMats.delete(o.material); o.material.dispose(); } });
    }
  }
  fatLines(segs, color, width = 4, opts = {}) {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(segs);
    const mat = new LineMaterial({ color, linewidth: width, depthTest: opts.depthTest ?? false, transparent: true, opacity: opts.opacity ?? 1 });
    mat.resolution.set(this.canvas.clientWidth || 1, this.canvas.clientHeight || 1);
    this.lineMats.add(mat);
    const l = new LineSegments2(geo, mat);
    l.renderOrder = 10;
    return l;
  }

  meshGeometry(solid) {
    const m = solid.getMesh(), np = m.numProp, n = m.vertProperties.length / np;
    const vp = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { vp[3 * i] = m.vertProperties[np * i]; vp[3 * i + 1] = m.vertProperties[np * i + 1]; vp[3 * i + 2] = m.vertProperties[np * i + 2]; }
    const tv = Uint32Array.from(m.triVerts);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(vp, 3));
    geo.setIndex(new THREE.BufferAttribute(tv, 1));
    return { geo, vp, tv };
  }

  // bodies : [{id, solid, color, hidden, faded}]
  setBodies(bodies) {
    this.clearGroup(this.groups.model);
    this.items = [];
    this.clearHighlight();
    const box = new THREE.Box3();
    for (const b of bodies) {
      if (b.hidden || !b.solid || b.solid.isEmpty()) continue;
      const { geo, vp, tv } = this.meshGeometry(b.solid);
      const smooth = toCreasedNormals(geo, Math.PI / 5);
      const col = new THREE.Color(b.color || '#7e97b3');
      if (this.dark) col.lerp(new THREE.Color(0xffffff), 0.18);
      const mesh = new THREE.Mesh(smooth, new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, transparent: !!b.faded, opacity: b.faded ? 0.25 : 1, depthWrite: !b.faded }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), new THREE.LineBasicMaterial({ color: this.th.edge, transparent: true, opacity: b.faded ? 0.15 : this.th.edgeOp }));
      mesh.userData.body = b.id;
      this.groups.model.add(mesh, edges);
      geo.computeBoundingBox();
      box.union(geo.boundingBox);
      this.items.push({ id: b.id, mesh, edges, raw: { vp, tv }, geo, adj: null, sharp: null });
    }
    this.bounds = this.items.length ? box : null;
    this.invalidate();
  }
  // ---- sélection et déplacement direct d'une pièce ----
  selectBody(id) {
    this.selBody = id || null;
    for (const it of this.items) {
      const on = it.id === this.selBody;
      it.mesh.material.emissive = new THREE.Color(on ? this.th.sel : 0x000000);
      it.mesh.material.emissiveIntensity = on ? 0.28 : 0;
      it.edges.material.color.setHex(on ? this.th.sel : this.th.edge);
      it.edges.material.opacity = on ? 0.95 : this.th.edgeOp;
    }
    this.invalidate();
  }
  setBodyOffset(id, d) {
    for (const it of this.items) if (it.id === id) { it.mesh.position.set(d[0], d[1], d[2]); it.edges.position.set(d[0], d[1], d[2]); }
    this.invalidate();
  }
  // aperçu d'une rotation (autour de c, axe 0/1/2) ; drop : reposer sur le plateau
  previewRotate(id, axis, deg, c, drop) {
    const it = this.items.find((q) => q.id === id);
    if (!it) return;
    const ax = new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    const m = new THREE.Matrix4().makeTranslation(c[0], c[1], c[2])
      .multiply(new THREE.Matrix4().makeRotationAxis(ax, (deg * Math.PI) / 180))
      .multiply(new THREE.Matrix4().makeTranslation(-c[0], -c[1], -c[2]));
    if (drop) {
      const pos = it.geo.attributes.position, v = new THREE.Vector3();
      let mz = Infinity;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); if (v.z < mz) mz = v.z; }
      m.premultiply(new THREE.Matrix4().makeTranslation(0, 0, -mz));
    }
    for (const o of [it.mesh, it.edges]) { o.matrixAutoUpdate = false; o.matrix.copy(m); o.matrixWorldNeedsUpdate = true; }
    this.invalidate();
  }
  // anneaux de rotation : spec {center, radius, onDrag(axis, deg, free), onEnd(axis, deg)}
  setRotGizmo(spec) {
    this.clearGroup(this.groups.rot);
    this.rot = spec || null;
    this.rotHits = [];
    if (!spec) { this.invalidate(); return; }
    const R = spec.radius, tube = Math.max(0.25, this.sceneScale() * 0.0045), cols = [0xd8483f, 0x3f9b4a, 0x3a7bd5];
    const css = ['#d8483f', '#3f9b4a', '#3a7bd5'], k = Math.SQRT1_2;
    // étiquette posée sur chaque anneau, du côté visible en vue iso
    const lab = [[0, -0.87 * R, 0.5 * R], [0.5 * R, 0, 0.87 * R], [k * R, -k * R, 0]];
    const texts = spec.labels || ['X', 'Y', 'Z'];
    for (let a = 0; a < 3; a++) {
      const g = new THREE.Group();
      g.userData.axis = a;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 10, 120), new THREE.MeshBasicMaterial({ color: cols[a], depthTest: false, transparent: true, opacity: 0.92 }));
      const hit = new THREE.Mesh(new THREE.TorusGeometry(R, tube * 6, 6, 64), new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.axis = a;
      g.add(ring, hit);
      if (a === 0) g.rotation.y = Math.PI / 2; else if (a === 1) g.rotation.x = Math.PI / 2;
      g.position.set(...spec.center);
      g.traverse((o) => { o.renderOrder = 21; });
      this.groups.rot.add(g);
      this.rotHits.push(hit);
      ring.userData.axis = a; ring.userData.ring = true;
      const sp = this.makeLabel(texts[a], css[a]);
      sp.position.set(spec.center[0] + lab[a][0], spec.center[1] + lab[a][1], spec.center[2] + lab[a][2]);
      sp.userData.axis = a; sp.renderOrder = 22;
      this.groups.rot.add(sp);
      this.rotHits.push(sp);
    }
    this.invalidate();
  }
  makeLabel(text, color) {
    const dpr = 2, fs = 26 * dpr, pad = 14 * dpr, cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    ctx.font = `600 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + 2 * pad, h = fs + 2 * pad * 0.75;
    cv.width = w; cv.height = h;
    ctx.font = `600 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillStyle = color;
    const r = h / 2; ctx.beginPath(); ctx.moveTo(r, 0); ctx.arcTo(w, 0, w, h, r); ctx.arcTo(w, h, 0, h, r); ctx.arcTo(0, h, 0, 0, r); ctx.arcTo(0, 0, w, 0, r); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(text, pad, h / 2 + dpr);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true });
    const sp = new THREE.Sprite(mat);
    const sh = 0.036; sp.scale.set((sh * w) / h, sh, 1);
    sp.center.set(0.5, 0.5);
    return sp;
  }
  // met en avant un anneau (null = tous)
  rotFocus(axis) {
    for (const o of this.groups.rot.children) {
      const on = axis === null || o.userData.axis === axis;
      o.traverse((q) => { if (q.material && q.material.visible !== false) q.material.opacity = on ? (q.isSprite ? 1 : 0.95) : 0.22; });
    }
    this.invalidate();
  }
  rotAngle(axis, cx, cy) {
    const c = new THREE.Vector3(...this.rot.center), ax = new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    const u1 = new THREE.Vector3(axis === 1 ? 0 : axis === 0 ? 0 : 1, axis === 0 ? 1 : 0, axis === 1 ? 1 : 0); // X:(0,1,0) Y:(0,0,1) Z:(1,0,0)
    const u2 = ax.clone().cross(u1);
    const ray = this.ray(cx, cy);
    const den = ray.direction.dot(ax);
    if (Math.abs(den) > 0.2) {
      const t = c.clone().sub(ray.origin).dot(ax) / den;
      const v = ray.origin.clone().addScaledVector(ray.direction, t).sub(c);
      return Math.atan2(v.dot(u2), v.dot(u1));
    }
    // anneau vu par la tranche : angle à l'écran
    const r = this.canvas.getBoundingClientRect(), q = c.clone().project(this.camera);
    const px = r.left + ((q.x + 1) / 2) * r.width, py = r.top + ((1 - q.y) / 2) * r.height;
    const sign = this.camera.position.clone().sub(c).dot(ax) >= 0 ? 1 : -1;
    return sign * Math.atan2(-(cy - py), cx - px);
  }
  bindRot() {
    const cv = this.canvas;
    let drag = null;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.rot || !this.rotHits.length) return;
      this.ray(e.clientX, e.clientY);
      const h = this.raycaster.intersectObjects(this.rotHits, false)[0];
      if (!h) return;
      e.stopImmediatePropagation(); e.preventDefault();
      this.controls.enabled = false;
      cv.setPointerCapture(e.pointerId);
      const axis = h.object.userData.axis;
      drag = { id: e.pointerId, axis, a0: this.rotAngle(axis, e.clientX, e.clientY), acc: 0, last: null, deg: 0 };
      drag.last = drag.a0;
      this.dragging = true;
      this.groups.rot.children.forEach((g) => { g.visible = g.userData.axis === axis; });
      this.rotFocus(axis);
      cv.style.cursor = 'grabbing';
      this.rot.onHover && this.rot.onHover(axis);
      this.invalidate();
    }, true);
    let hover = null;
    cv.addEventListener('pointermove', (e) => {
      if (!drag && this.rot && this.rotHits.length && e.pointerType === 'mouse' && !e.buttons) {
        this.ray(e.clientX, e.clientY);
        const h = this.raycaster.intersectObjects(this.rotHits, false)[0], ax = h ? h.object.userData.axis : null;
        if (ax !== hover) { hover = ax; this.rotFocus(ax); cv.style.cursor = ax === null ? '' : 'grab'; this.rot.onHover && this.rot.onHover(ax); }
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      e.stopImmediatePropagation();
      const a = this.rotAngle(drag.axis, e.clientX, e.clientY);
      let d = a - drag.last;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      drag.acc += d; drag.last = a;
      const raw = (drag.acc * 180) / Math.PI, st = e.shiftKey ? 1 : 15;
      const deg = Math.round(raw / st) * st;
      if (deg !== drag.deg) { drag.deg = deg; this.rot.onDrag && this.rot.onDrag(drag.axis, deg); }
    }, true);
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      this.controls.enabled = true;
      setTimeout(() => { this.dragging = false; }, 0);
      cv.style.cursor = '';
      if (this.rot) { this.groups.rot.children.forEach((g) => { g.visible = true; }); this.rotFocus(null); this.rot.onEnd && this.rot.onEnd(d.axis, d.deg); }
    };
    cv.addEventListener('pointerup', end, true);
    cv.addEventListener('pointercancel', end, true);
    cv.addEventListener('pointerleave', () => { if (!drag && hover !== null) { hover = null; this.rotFocus(null); cv.style.cursor = ''; this.rot && this.rot.onHover && this.rot.onHover(null); } });
  }
  bodyBounds(id) {
    const it = this.items.find((q) => q.id === id);
    if (!it) return null;
    it.geo.computeBoundingBox();
    const b = it.geo.boundingBox;
    return { min: b.min.toArray(), max: b.max.toArray() };
  }
  hitBody(cx, cy) {
    this.ray(cx, cy);
    const hit = this.raycaster.intersectObjects(this.items.map((i) => i.mesh), false)[0];
    if (!hit) return null;
    const it = this.items.find((i) => i.mesh === hit.object);
    return { body: it.id, point: hit.point.toArray() };
  }
  planeHit(cx, cy, z) {
    const ray = this.ray(cx, cy);
    if (Math.abs(ray.direction.z) < 1e-6) return null;
    const t = (z - ray.origin.z) / ray.direction.z;
    if (t < 0) return null;
    return ray.origin.clone().addScaledVector(ray.direction, t).toArray();
  }
  setSolid(solid) { this.setBodies(solid ? [{ id: 'main', solid }] : []); }
  // image d'aperçu (PNG transparent) de quelques solides
  thumbnail(parts, w = 240, h = 180) {
    if (!this._tr) {
      this._tr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      this._tr.setPixelRatio(1); this._tr.setSize(w, h); this._tr.setClearColor(0x000000, 0);
    }
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, w / h, 0.1, 1e5);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(0.5, 0.7, 1.2); cam.add(key); sc.add(cam);
    const box = new THREE.Box3(), junk = [];
    for (const [solid, color] of parts) {
      const { geo } = this.meshGeometry(solid);
      const smooth = toCreasedNormals(geo, Math.PI / 5);
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#7e97b3'), roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const eg = new THREE.EdgesGeometry(geo, 28), em = new THREE.LineBasicMaterial({ color: 0x1d2430, transparent: true, opacity: 0.35 });
      sc.add(new THREE.Mesh(smooth, mat), new THREE.LineSegments(eg, em));
      geo.computeBoundingBox(); box.union(geo.boundingBox);
      junk.push(geo, smooth, mat, eg, em);
    }
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(1, box.getSize(new THREE.Vector3()).length() / 2);
    const dir = new THREE.Vector3(0.9, -1.25, 0.85).normalize();
    cam.up.set(0, 0, 1);
    cam.position.copy(c).addScaledVector(dir, (r / Math.sin((14 * Math.PI) / 180)) * 0.92);
    cam.lookAt(c);
    this._tr.render(sc, cam);
    let url = this._tr.domElement.toDataURL('image/webp', 0.88);
    if (!url.startsWith('data:image/webp')) url = this._tr.domElement.toDataURL('image/png');
    junk.forEach((o) => o.dispose());
    return url;
  }

  setGhost(solid, color) {
    this.clearGroup(this.groups.ghost);
    if (solid && !solid.isEmpty()) {
      const { geo } = this.meshGeometry(solid);
      const smooth = toCreasedNormals(geo, Math.PI / 5);
      this.groups.ghost.add(new THREE.Mesh(smooth, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.38, depthWrite: false })));
      this.groups.ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })));
      geo.dispose();
    }
    this.invalidate();
  }

  // list : [{plane, polys, color, closed?}]
  setSketches(list) {
    this.clearGroup(this.groups.sketch);
    for (const it of list) for (const loop of it.polys) {
      const pts = loop.pts ? loop.pts : loop;
      const closed = loop.closed !== undefined ? loop.closed : true;
      const v = pts.map((p) => new THREE.Vector3(...local2world(it.plane, p[0], p[1], 0.03)));
      const geo = new THREE.BufferGeometry().setFromPoints(v);
      const mat = new THREE.LineBasicMaterial({ color: it.color, depthTest: false, transparent: true, opacity: loop.cons ? 0.45 : 0.95 });
      const l = closed ? new THREE.LineLoop(geo, mat) : new THREE.Line(geo, mat);
      l.renderOrder = 5;
      this.groups.sketch.add(l);
    }
    this.invalidate();
  }

  // ---- zones d'esquisse à extruder ----
  setRegions(spec) {
    this.clearGroup(this.groups.region);
    this.regionSpec = spec || null;
    if (!spec) { this.invalidate(); return; }
    const { plane, regs, sel } = spec;
    regs.forEach((r, i) => {
      const on = sel.has(i);
      const contour = r.outer.map((p) => new THREE.Vector2(p[0], p[1]));
      const holes = r.holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
      let faces;
      try { faces = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { return; }
      const all = [...contour, ...holes.flat()];
      const pos = [];
      for (const f of faces) for (const k of f) pos.push(...local2world(plane, all[k].x, all[k].y, 0.06));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: on ? this.th.regOn : this.th.regOff, transparent: true, opacity: on ? 0.55 : 0.16, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
      m.renderOrder = 6;
      this.groups.region.add(m);
      const segs = [];
      for (const ring of [r.outer, ...r.holes]) for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length]; segs.push(...local2world(plane, a[0], a[1], 0.07), ...local2world(plane, b[0], b[1], 0.07)); }
      this.groups.region.add(this.fatLines(segs, on ? this.th.regOn : this.th.regOff, on ? 2.5 : 1.5, { opacity: on ? 1 : 0.7 }));
    });
    this.invalidate();
  }
  pickRegion(cx, cy) {
    const s = this.regionSpec;
    if (!s) return -1;
    const ray = this.ray(cx, cy), pl = s.plane;
    const n = new THREE.Vector3(...pl.n), o = new THREE.Vector3(...pl.o);
    const den = n.dot(ray.direction);
    if (Math.abs(den) < 1e-9) return -1;
    const t = o.clone().sub(ray.origin).dot(n) / den;
    if (t < 0) return -1;
    const p = ray.origin.clone().addScaledVector(ray.direction, t).toArray();
    const l = world2local(pl, p);
    let best = -1, ba = Infinity;
    s.regs.forEach((r, i) => { if (regionContains(r, [l[0], l[1]]) && Math.abs(r.area) < ba) { ba = Math.abs(r.area); best = i; } });
    return best;
  }

  ray(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  // ---- sélection de faces ----
  buildAdjacency(it) {
    const { tv } = it.raw;
    const nt = tv.length / 3, edge = new Map(), N = 1 << 24;
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
      const a = tv[3 * t + k], b = tv[3 * t + ((k + 1) % 3)], key = a < b ? a * N + b : b * N + a;
      const arr = edge.get(key); if (arr) arr.push(t); else edge.set(key, [t]);
    }
    it.adj = { edge, N };
  }
  triNormal(it, t) {
    const { vp, tv } = it.raw;
    const a = tv[3 * t] * 3, b = tv[3 * t + 1] * 3, c = tv[3 * t + 2] * 3;
    const ux = vp[b] - vp[a], uy = vp[b + 1] - vp[a + 1], uz = vp[b + 2] - vp[a + 2], vx = vp[c] - vp[a], vy = vp[c + 1] - vp[a + 1], vz = vp[c + 2] - vp[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  }
  pick(cx, cy) {
    if (!this.items.length) return null;
    this.ray(cx, cy);
    const hit = this.raycaster.intersectObjects(this.items.filter((i) => i.mesh.material.opacity > 0.5).map((i) => i.mesh), false)[0];
    if (!hit) return null;
    const it = this.items.find((i) => i.mesh === hit.object);
    if (!it.adj) this.buildAdjacency(it);
    const { vp, tv } = it.raw, { edge, N } = it.adj;
    const t0 = hit.faceIndex, n0 = this.triNormal(it, t0), p0 = tv[3 * t0] * 3;
    const d0 = n0[0] * vp[p0] + n0[1] * vp[p0 + 1] + n0[2] * vp[p0 + 2];
    const seen = new Set([t0]), queue = [t0];
    const onPlane = (t) => { for (let k = 0; k < 3; k++) { const i = tv[3 * t + k] * 3; if (Math.abs(n0[0] * vp[i] + n0[1] * vp[i + 1] + n0[2] * vp[i + 2] - d0) > 0.01) return false; } return true; };
    while (queue.length) {
      const t = queue.pop();
      for (let k = 0; k < 3; k++) {
        const a = tv[3 * t + k], b = tv[3 * t + ((k + 1) % 3)];
        for (const q of edge.get(a < b ? a * N + b : b * N + a) || []) {
          if (seen.has(q)) continue;
          const nq = this.triNormal(it, q);
          if (nq[0] * n0[0] + nq[1] * n0[1] + nq[2] * n0[2] > 0.9999 && onPlane(q)) { seen.add(q); queue.push(q); }
        }
      }
    }
    const pt = hit.point.toArray();
    // planéité réelle : une face courbe ne donne qu'un triangle
    return { plane: planeFromNormal(n0, pt), tris: [...seen], point: pt, body: it.id, normal: n0, planar: seen.size > 1 || true };
  }
  highlight(tris, color, bodyId) {
    this.clearHighlight();
    this.addHighlight(tris, color, bodyId);
  }
  addHighlight(tris, color, bodyId) {
    const it = bodyId ? this.items.find((i) => i.id === bodyId) : this.items[0];
    if (!tris || !tris.length || !it) return;
    const { vp, tv } = it.raw, pos = [];
    for (const t of tris) { const n = this.triNormal(it, t); for (let k = 0; k < 3; k++) { const i = tv[3 * t + k] * 3; pos.push(vp[i] + n[0] * 0.04, vp[i + 1] + n[1] * 0.04, vp[i + 2] + n[2] * 0.04); } }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.groups.hi.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: color ?? this.th.sel, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })));
    this.invalidate();
  }
  clearHighlight() { this.clearGroup(this.groups.hi); this.invalidate(); }

  // ---- sélection d'arêtes ----
  sharpEdges(it) {
    if (!it.sharp) {
      const eg = new THREE.EdgesGeometry(it.geo, 11);
      it.sharp = eg.attributes.position.array.slice();
      eg.dispose();
    }
    return it.sharp;
  }
  pickEdge(cx, cy, tolPx = 14) {
    const r = this.canvas.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    const proj = (x, y, z, out) => { out.set(x, y, z).project(this.camera); return [(out.x + 1) / 2 * r.width, (1 - out.y) / 2 * r.height, out.z]; };
    // profondeur visible : on évite les arêtes cachées derrière la pièce
    this.ray(cx, cy);
    const hit = this.raycaster.intersectObjects(this.items.map((i) => i.mesh), false)[0];
    const hitD = hit ? hit.distance : Infinity;
    let best = null, bd = tolPx;
    for (const it of this.items) {
      const s = this.sharpEdges(it);
      for (let i = 0; i < s.length; i += 6) {
        const A = proj(s[i], s[i + 1], s[i + 2], v), B = proj(s[i + 3], s[i + 4], s[i + 5], w);
        if (A[2] > 1 || B[2] > 1) continue;
        const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((px - A[0]) * dx + (py - A[1]) * dy) / L2));
        const d = Math.hypot(A[0] + dx * t - px, A[1] + dy * t - py);
        if (d >= bd) continue;
        const P = [s[i] + (s[i + 3] - s[i]) * t, s[i + 1] + (s[i + 4] - s[i + 1]) * t, s[i + 2] + (s[i + 5] - s[i + 2]) * t];
        const dist = this.camera.position.distanceTo(new THREE.Vector3(...P));
        if (dist > hitD + Math.max(0.5, hitD * 0.01)) continue;
        bd = d;
        const D = [s[i + 3] - s[i], s[i + 4] - s[i + 1], s[i + 5] - s[i + 2]], l = Math.hypot(...D) || 1;
        best = { body: it.id, p: [(s[i] + s[i + 3]) / 2, (s[i + 1] + s[i + 4]) / 2, (s[i + 2] + s[i + 5]) / 2], d: D.map((q) => q / l), a: [s[i], s[i + 1], s[i + 2]], b: [s[i + 3], s[i + 4], s[i + 5]] };
      }
    }
    return best;
  }
  // segs : [[A,B], ...]
  setEdgeSel(groups) {
    this.clearGroup(this.groups.edgesel);
    for (const g of groups || []) {
      const arr = [];
      for (const [a, b] of g.segs) arr.push(...a, ...b);
      if (arr.length) this.groups.edgesel.add(this.fatLines(arr, g.color ?? this.th.sel, g.width ?? 4, { opacity: g.opacity ?? 1 }));
    }
    this.invalidate();
  }

  // ---- flèche à tirer ----
  setArrow(spec) {
    this.clearGroup(this.groups.arrow);
    this.arrow = spec || null;
    if (!spec) { this.invalidate(); return; }
    const size = this.sceneScale() * 0.06 * (spec.big || 1);
    const dir = new THREE.Vector3(...spec.dir).normalize();
    const base = new THREE.Vector3(...spec.origin);
    const tip = base.clone().addScaledVector(dir, spec.value);
    const g = new THREE.Group();
    const col = 0x3a7bd5;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.06, size * 0.06, size * 0.9, 10), new THREE.MeshBasicMaterial({ color: col, depthTest: false }));
    shaft.position.y = size * 0.45;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(size * 0.2, size * 0.45, 18), new THREE.MeshBasicMaterial({ color: col, depthTest: false }));
    cone.position.y = size * 1.1;
    const hitZone = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.35, size * 0.35, size * 1.5, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hitZone.position.y = size * 0.7;
    g.add(shaft, cone, hitZone);
    g.position.copy(tip);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.traverse((o) => { o.renderOrder = 20; });
    this.groups.arrow.add(g);
    const ln = this.fatLines([...base.toArray(), ...tip.toArray()], col, 1.5, { opacity: 0.8 });
    this.groups.arrow.add(ln);
    this.arrowHit = hitZone;
    this.invalidate();
  }
  sceneScale() {
    const b = this.bounds;
    const s = b ? b.getSize(new THREE.Vector3()).length() : 60;
    const dist = this.camera.position.distanceTo(this.controls.target);
    return Math.max(8, Math.min(s, dist * 0.6));
  }
  bindArrow() {
    const cv = this.canvas;
    let drag = null;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.arrow || !this.arrowHit) return;
      this.ray(e.clientX, e.clientY);
      if (!this.raycaster.intersectObject(this.arrowHit, false).length) return;
      e.stopImmediatePropagation(); e.preventDefault();
      this.controls.enabled = false;
      cv.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, v0: this.arrow.value, t0: this.axisParam(e.clientX, e.clientY) };
      this.dragging = true;
    }, true);
    cv.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopImmediatePropagation();
      const t = this.axisParam(e.clientX, e.clientY);
      if (t == null) return;
      let v = drag.v0 + (t - drag.t0);
      const st = this.arrow.step || 0.5;
      v = Math.round(v / st) * st;
      if (this.arrow.min != null) v = Math.max(this.arrow.min, v);
      if (v !== this.arrow.value) { this.arrow.value = v; this.setArrow(this.arrow); this.arrow.onDrag && this.arrow.onDrag(v); }
    }, true);
    const end = (e) => { if (!drag || e.pointerId !== drag.id) return; drag = null; this.controls.enabled = true; setTimeout(() => { this.dragging = false; }, 0); this.arrow && this.arrow.onEnd && this.arrow.onEnd(this.arrow.value); };
    cv.addEventListener('pointerup', end, true);
    cv.addEventListener('pointercancel', end, true);
  }
  // paramètre du point de l'axe de la flèche le plus proche du rayon souris
  axisParam(cx, cy) {
    const ray = this.ray(cx, cy).clone();
    const o = new THREE.Vector3(...this.arrow.origin), d = new THREE.Vector3(...this.arrow.dir).normalize();
    const w0 = o.clone().sub(ray.origin), a = d.dot(d), b = d.dot(ray.direction), c = ray.direction.dot(ray.direction);
    const dd = d.dot(w0), e = ray.direction.dot(w0), den = a * c - b * b;
    if (Math.abs(den) < 1e-9) return null;
    return (b * e - c * dd) / den;
  }

  // ---- vues ----
  fit(dir) {
    const box = this.bounds && !this.bounds.isEmpty() ? this.bounds : new THREE.Box3(new THREE.Vector3(-40, -40, 0), new THREE.Vector3(40, 40, 30));
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 15);
    const dist = (r / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.05;
    const d = new THREE.Vector3(...(dir || this.dir || [1, -1.15, 0.85])).normalize();
    this.camera.position.copy(c).addScaledVector(d, dist);
    this.controls.target.copy(c);
    this.camera.near = Math.max(0.5, dist / 200);
    this.camera.far = dist * 40;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }
  setView(name) {
    const dirs = { iso: [1, -1.15, 0.85], top: [0, -0.0005, 1], front: [0, -1, 0.0005], right: [1, 0, 0.0005], back: [0, 1, 0.0005], left: [-1, 0, 0.0005], bottom: [0, -0.0005, -1] };
    this.dir = dirs[name] || dirs.iso;
    this.fit(this.dir);
  }
  // vue perpendiculaire à un plan (normale vers la caméra)
  lookAtPlane(pl) { this.fit([pl.n[0] + 0.0005, pl.n[1] - 0.0005, pl.n[2] + 0.0005]); }
}
