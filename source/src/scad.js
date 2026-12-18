// Scripts OpenSCAD : le vrai moteur OpenSCAD compilé en WebAssembly, téléchargé au premier usage,
// vérifié par empreinte SHA-256, gardé en cache pour marcher hors ligne, exécuté dans un Worker.

// Version figée du moteur (OpenSCAD 2026.07.26, rendu Manifold) — paquet npm @kreijstal/openscad-wasm, licence GPL-3.0-or-later
export const ENGINE = {
  version: '2026.07.26',
  base: 'https://cdn.jsdelivr.net/npm/@kreijstal/openscad-wasm@2026.7.26-build.1/',
  cache: 'fabrica-openscad-2026.7.26-1',
  js: ['openscad.js', '403ec833e352e035a5f3358d9fcf77d1a1caab0e4cbd3092c588ef11e27c1c19', 102671],
  wasm: ['openscad.wasm', '3846325c6b28bff04b861279382193a0e3c05fc0bd2f97e680be108e756ae5ad', 11112513],
  fonts: [
    ['fonts/LiberationSans-Regular.ttf', 'e5b0af421ea2bfbc1ac8d251d647268087ae82786234c57f757d1f0b90fa8b49', 350200],
    ['fonts/LiberationSans-Bold.ttf', 'd723d5a272970aedf296ef6fc628180df6074bce7769701ea9e0d222c052668c', 353936],
    ['fonts/LiberationSans-Italic.ttf', 'e27e6da1f5bbba630d635b8cc2916f84f195735865ea539687df962ae5a98e72', 355608],
    ['fonts/LiberationSans-BoldItalic.ttf', '24b7cf0d06040c9a1b16efc528dc2966a407288938dfa169ee7fe584140a3393', 349724],
  ],
};

// ---------- code du Worker (autonome : transformé en texte, ne doit rien utiliser de l'extérieur) ----------
export function scadWorkerMain(E) {
  let factory = null, wasmMod = null, fontFiles = null;
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha = async (buf) => hex(await crypto.subtle.digest('SHA-256', buf));
  async function get(name, hash, size, onProg) {
    const url = E.base + name;
    let cache = null, buf = null;
    try { cache = await caches.open(E.cache); } catch (e) { cache = null; }
    if (cache) {
      try { const r = await cache.match(url); if (r) buf = await r.arrayBuffer(); } catch (e) { buf = null; }
      if (buf && (await sha(buf)) !== hash) buf = null; // cache abîmé : on retélécharge
      if (buf) return buf;
    }
    let r;
    try { r = await fetch(url, { mode: 'cors', credentials: 'omit' }); }
    catch (e) { throw new Error('Téléchargement du moteur OpenSCAD impossible : il faut une connexion internet la première fois.'); }
    if (!r.ok) throw new Error('Téléchargement du moteur OpenSCAD refusé (erreur ' + r.status + ').');
    if (onProg && r.body && r.body.getReader) {
      const rd = r.body.getReader(), parts = [];
      let n = 0, last = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value); n += value.length;
        const now = Date.now();
        if (now - last > 150) { last = now; onProg(n, size); }
      }
      const all = new Uint8Array(n);
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      buf = all.buffer;
    } else buf = await r.arrayBuffer();
    if ((await sha(buf)) !== hash) throw new Error('Le moteur OpenSCAD téléchargé ne correspond pas à la version attendue : refusé par sécurité.');
    if (cache) { try { await cache.put(url, new Response(buf.slice(0))); } catch (e) { /* stockage plein : tant pis */ } }
    return buf;
  }
  async function load(post) {
    if (factory) return;
    if (!(self.crypto && crypto.subtle)) throw new Error('Ce navigateur ne permet pas de vérifier le moteur OpenSCAD (ouvrez Fabrica depuis son adresse https).');
    try { for (const k of await caches.keys()) if (k.startsWith('fabrica-openscad') && k !== E.cache) await caches.delete(k); } catch (e) { /* */ }
    const wasm = await get(E.wasm[0], E.wasm[1], E.wasm[2], (n, t) => post({ type: 'progress', stage: 'download', loaded: n, total: t }));
    const js = await get(E.js[0], E.js[1], E.js[2]);
    post({ type: 'progress', stage: 'compile' });
    wasmMod = await WebAssembly.compile(wasm);
    const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
    try { factory = (await import(url)).default; } finally { URL.revokeObjectURL(url); }
  }
  async function fonts() {
    if (!fontFiles) fontFiles = await Promise.all(E.fonts.map(([n, h, s]) => get(n, h, s).then((b) => [n.split('/').pop(), new Uint8Array(b)])));
    return fontFiles;
  }
  // une exécution = une instance neuve du moteur (comme la ligne de commande openscad)
  async function engine(code, args, out, fontList) {
    const log = [];
    let fail;
    const failed = new Promise((_, ko) => { fail = ko; });
    const inst = await Promise.race([failed, factory({
      noInitialRun: true,
      print: (s) => log.push(String(s)),
      printErr: (s) => log.push(String(s)),
      instantiateWasm: (imports, ok) => { WebAssembly.instantiate(wasmMod, imports).then(ok, fail); return {}; },
    })]);
    if (fontList) { try { inst.FS.mkdir('/fonts'); } catch (e) { /* existe */ } for (const [n, b] of fontList) inst.FS.writeFile('/fonts/' + n, b); }
    inst.FS.writeFile('/input.scad', code);
    let rc;
    try { rc = inst.callMain(['/input.scad', '-o', out, ...args]); }
    catch (e) { rc = -1; log.push('ERROR: ' + String((e && e.message) || e)); }
    let data = null;
    try { data = inst.FS.readFile(out); } catch (e) { data = null; }
    return { rc, data, log };
  }
  const lit = (v) => (typeof v === 'number' ? (isFinite(v) ? String(v) : '0') : typeof v === 'boolean' ? String(v) : Array.isArray(v) ? '[' + v.map(lit).join(',') + ']' : JSON.stringify(String(v)));
  let chain = Promise.resolve();
  self.onmessage = (ev) => { chain = chain.then(() => job(ev.data)); };
  async function job(m) {
    const t0 = Date.now();
    const post = (msg, tr) => self.postMessage({ id: m.id, ...msg }, tr || []);
    try {
      await load(post);
      const code = String(m.code || '');
      let params = null, plog = [];
      if (m.wantParams) {
        post({ type: 'progress', stage: 'params' });
        try {
          const r = await engine(code, ['--export-format=param'], '/params.json', null);
          plog = r.log;
          if (r.data) params = JSON.parse(new TextDecoder().decode(r.data));
        } catch (e) { params = null; }
      }
      const known = params && Array.isArray(params.parameters) ? new Set(params.parameters.map((p) => p.name)) : null;
      const defs = [];
      for (const [k, v] of Object.entries(m.vals || {})) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && v != null && (!known || known.has(k))) defs.push('-D', k + '=' + lit(v));
      const fontList = /\b(text|textmetrics|fontmetrics)\s*\(/.test(code) ? await fonts() : null;
      post({ type: 'progress', stage: 'render' });
      const r = await engine(code, ['--export-format=binstl', ...defs], '/out.stl', fontList);
      const stl = r.data && r.data.length > 84 ? r.data.slice().buffer : null;
      post({ type: 'done', stl, params, log: r.log, plog, rc: r.rc, ms: Date.now() - t0 }, stl ? [stl] : []);
    } catch (e) {
      post({ type: 'error', message: String((e && e.message) || e) });
    }
  }
}

// ---------- côté appli ----------
let worker = null, seq = 0, busy = null, next = null, makeWorker = null, engineConf = ENGINE;
// pour les tests : remplacer le Worker, ou les fichiers du moteur (adresse et empreintes)
export function setScadWorkerFactory(fn) { scadStop(); makeWorker = fn; }
export function setScadEngine(conf) { scadStop(); engineConf = conf ? { ...ENGINE, ...conf } : ENGINE; }
function spawn() {
  if (makeWorker) return makeWorker();
  const src = '(' + scadWorkerMain.toString() + ')(' + JSON.stringify(engineConf) + ');';
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const w = new Worker(url, { type: 'module', name: 'openscad' });
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return w;
}
const tagged = (msg, k) => Object.assign(new Error(msg), { [k]: true });
function start(j) {
  if (!worker) {
    try { worker = spawn(); }
    catch (e) { j.reject(new Error('Ce navigateur ne peut pas lancer le moteur OpenSCAD (' + e.message + ')')); return; }
    worker.onmessage = onMsg;
    worker.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const cur = busy;
      kill();
      if (cur) cur.reject(new Error('Le moteur OpenSCAD s’est arrêté' + (e && e.message ? ' : ' + e.message : '') + '.'));
      if (next) { const n = next; next = null; start(n); }
    };
  }
  j.id = ++seq; busy = j;
  worker.postMessage({ id: j.id, code: j.code, vals: j.vals || {}, wantParams: !!j.wantParams });
}
function onMsg(e) {
  const m = e.data || {};
  if (!busy || m.id !== busy.id) return;
  if (m.type === 'progress') { if (busy.onProgress) busy.onProgress(m); return; }
  const j = busy;
  busy = null;
  if (m.type === 'done') j.resolve(m); else j.reject(new Error(m.message || 'Erreur du moteur OpenSCAD'));
  if (next) { const n = next; next = null; start(n); }
}
function kill() { busy = null; if (worker) { worker.terminate(); worker = null; } }
// lance un calcul ; si un calcul tourne, celui-ci attend et remplace le précédent en attente
export function scadRun(job, onProgress) {
  return new Promise((resolve, reject) => {
    const j = { ...job, resolve, reject, onProgress };
    if (busy) { if (next) next.reject(tagged('Remplacé par un calcul plus récent', 'superseded')); next = j; return; }
    start(j);
  });
}
export function scadStop() {
  const j = busy, n = next;
  next = null; kill();
  if (j) j.reject(tagged('Calcul arrêté', 'stopped'));
  if (n) n.reject(tagged('Calcul arrêté', 'stopped'));
}
export const scadBusy = () => !!busy || !!next;

// ---------- paramètres (Customizer d'OpenSCAD) ----------
// format commun : { name, caption, group, type: 'number'|'string'|'bool'|'vector', init, min, max, step, options: [[valeur, libellé]] }
export function normParams(json) {
  const list = json && Array.isArray(json.parameters) ? json.parameters : [];
  return list.filter((p) => p && typeof p.name === 'string' && p.group !== 'Hidden').map((p) => {
    const init = p.initial;
    const type = Array.isArray(init) ? 'vector' : typeof init === 'boolean' || p.type === 'boolean' ? 'bool' : typeof init === 'number' || p.type === 'number' ? 'number' : 'string';
    const q = { name: p.name, caption: String(p.caption || '').trim(), group: p.group && p.group !== 'Parameters' ? String(p.group) : '', type, init };
    if (Array.isArray(p.options) && p.options.length) q.options = p.options.map((o) => [o.value, String(o.name ?? o.value)]);
    for (const k of ['min', 'max', 'step']) if (typeof p[k] === 'number' && isFinite(p[k])) q[k] = p[k];
    return q;
  });
}

// analyse de secours, en JS, si le moteur ne sait pas exporter les paramètres
export function fallbackParams(code) {
  const out = [], seen = new Set();
  let group = '', prevComment = '';
  for (const raw of String(code || '').split(/\r?\n/)) {
    const line = raw.trim();
    const g = /^\/\*\s*\[([^\]]+)\]\s*\*\/$/.exec(line);
    if (g) { group = g[1].trim(); prevComment = ''; continue; }
    if (/^(module|function)\b/.test(line)) break;
    const cm = /^\/\/\s*(.*)$/.exec(line);
    if (cm) { prevComment = cm[1]; continue; }
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*;\s*(?:\/\/\s*(.*))?$/.exec(line);
    if (!m) { if (line) prevComment = ''; continue; }
    const [, name, val, tail] = m;
    const caption = prevComment; prevComment = '';
    if (group.toLowerCase() === 'hidden' || seen.has(name)) continue;
    let init, type;
    if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(val)) { init = +val; type = 'number'; }
    else if (/^"([^"\\]|\\.)*"$/.test(val)) { try { init = JSON.parse(val); } catch (e) { init = val.slice(1, -1); } type = 'string'; }
    else if (val === 'true' || val === 'false') { init = val === 'true'; type = 'bool'; }
    else if (/^\[\s*-?[\d.]+(\s*,\s*-?[\d.]+)*\s*\]$/.test(val)) { init = val.slice(1, -1).split(',').map(Number); type = 'vector'; }
    else continue; // expression calculée : pas un réglage
    const p = { name, caption, group, type, init };
    const spec = tail && /^\[(.*)\]/.exec(tail.trim());
    if (spec && type === 'number') {
      const parts = spec[1].split(':').map((s) => s.trim());
      if (parts.length >= 2 && parts.every((s) => /^-?\d*\.?\d+$/.test(s))) {
        p.min = +parts[0]; p.max = +parts[parts.length - 1]; if (parts.length === 3) p.step = +parts[1];
      } else if (parts.length === 1 && /^-?\d*\.?\d+$/.test(parts[0])) { p.min = 0; p.max = +parts[0]; } // « [50] » : curseur de 0 à 50
      else p.options = spec[1].split(',').map((s) => { const [v, l] = s.split(':').map((x) => x.trim()); return [+v, l || v]; }).filter(([v]) => isFinite(v));
    } else if (spec && type === 'string') p.options = spec[1].split(',').map((s) => { const [v, l] = s.split(':').map((x) => x.trim()); return [v, l || v]; }).filter(([v]) => v !== '');
    if (p.options && !p.options.length) delete p.options;
    if (!p.caption && tail && !spec) p.caption = tail.trim();
    seen.add(name); out.push(p);
  }
  return out;
}

// texte saisi -> valeur typée pour un paramètre
export function parseParamValue(p, text) {
  if (p.type === 'bool') return !!text;
  if (p.type === 'string') return String(text);
  if (p.type === 'vector') {
    // « 10; 2,5; 3 » (affichage de Fabrica) ou « [10, 2.5, 3] » (écriture OpenSCAD)
    const s = String(text).replace(/[[\]]/g, '').trim();
    const toks = (s.includes(';') ? s.split(';') : s.split(/[,\s]+/)).map((t) => t.trim()).filter(Boolean);
    const v = toks.map((t) => +t.replace(',', '.'));
    return v.length && v.every(isFinite) ? v : null;
  }
  const n = +String(text).trim().replace(',', '.');
  return isFinite(n) && String(text).trim() !== '' ? n : null;
}

// ---------- messages d'OpenSCAD -> explications ----------
// lignes sans intérêt que le moteur affiche à chaque fois
const NOISE = /Could not initialize localization|Fontconfig error: Cannot load default config/;
export const scadCleanLog = (log = []) => log.map(String).filter((l) => !NOISE.test(l));
export function scadDiagnose(log = []) {
  const lines = scadCleanLog(log);
  const isErr = (l) => /^(ERROR|ABORT|TRACE)\b|Parser error|Aborted\(|^Current top level object is (empty|not a 3D)|^Can't parse file/i.test(l);
  const isWarn = (l) => /^WARNING\b/i.test(l);
  const errors = lines.filter(isErr);
  const warnings = lines.filter(isWarn);
  const problems = lines.filter((l) => isErr(l) || isWarn(l)); // dans l'ordre, pour l'affichage et pour l'IA
  const lineNums = [...new Set(lines.filter((l) => isErr(l) || /Can't (open|find)|unknown/i.test(l)).map((l) => /line\s+(\d+)/i.exec(l)).filter(Boolean).map((m) => +m[1]))];
  const all = lines.join('\n');
  let hint = '';
  if (/Parser error|syntax error/i.test(all)) hint = 'Erreur de syntaxe' + (lineNums.length ? ' ligne ' + lineNums[0] : '') + ' : il manque sans doute un « ; », une parenthèse ou une accolade (l’erreur peut être juste avant).';
  else if (/Can't (open|find) (include|library|input)|Can't open library|Can't find include/i.test(all)) hint = 'Le script utilise une bibliothèque externe (include / use) absente ici : demandez à l’IA une version sans bibliothèque.';
  else if (/Recursion detected/i.test(all)) hint = 'Le script tourne en boucle (fonction ou module qui s’appelle sans fin).';
  else if (/Assertion .* failed/i.test(all)) hint = 'Une vérification du script a échoué (assert) : une valeur n’est pas acceptée.';
  else if (/Aborted\(|out of memory|Cannot enlarge memory|OOM/i.test(all)) hint = 'Calcul trop lourd pour la mémoire de l’appareil : baissez $fn ou simplifiez la pièce.';
  else if (/top level object is not a 3D object|top level object is a 2D object/i.test(all)) hint = 'Le script ne produit qu’une forme 2D : il faut l’extruder (linear_extrude) pour l’imprimer.';
  else if (/Ignoring unknown (module|function)/i.test(all) && /top level object is empty/i.test(all)) hint = 'Le script appelle un module ou une fonction qui n’existe pas' + (lineNums.length ? ' (ligne ' + lineNums[0] + ')' : '') + '.';
  else if (/top level object is empty|No top level geometry|Nothing to render/i.test(all)) hint = 'Le script ne produit aucune forme : la pièce est vide.';
  return { errors, warnings, problems, lineNums, hint, lines };
}

// ---------- consigne à donner à l'IA ----------
export function scadPrompt({ desc = '', plate = { w: 230, d: 230 } } = {}) {
  const W = Math.round(plate.w || 230), D = Math.round(plate.d || 230);
  return `Écris un script OpenSCAD pour l'objet décrit à la fin, à imprimer en 3D. Il sera exécuté tel quel par OpenSCAD ${ENGINE.version} (rendu Manifold), dans l'application Fabrica.

Règles à respecter :
- Réponds avec le script complet dans un seul bloc de code, sans explication autour.
- Unités en millimètres, axe Z vers le haut. La pièce repose sur le plateau (z = 0) dans sa meilleure orientation d'impression : grande face plane en bas, surplombs de 45° au plus si possible.
- Toutes les dimensions réglables sont des variables en tête de fichier, avant le premier module ou la première fonction, avec un commentaire de description sur la ligne au-dessus et la plage dans le style du Customizer d'OpenSCAD, par exemple :
  /* [Dimensions] */
  // Largeur extérieure (mm)
  largeur = 60; // [20:1:200]
  // Forme des coins
  coins = "ronds"; // [ronds, droits]
  Noms de variables en français sans accents. Les autres valeurs sont calculées à partir de ces variables. Les variables internes vont après /* [Hidden] */.
- OpenSCAD standard uniquement : aucune bibliothèque (pas de include ni use : BOSL2, MCAD…), pas d'import() de fichier.
- Le résultat est un solide 3D fermé (une forme 2D seule doit être extrudée). $fn entre 48 et 96 pour les cercles.
- Imprimante : plateau de ${W} × ${D} mm, buse 0,4 mm, PLA. Parois d'au moins 1,2 mm, jeu de 0,2 à 0,3 mm entre pièces qui s'emboîtent, trous majorés de 0,2 à 0,3 mm.
- S'il faut plusieurs pièces (une boîte et son couvercle, par exemple), place-les côte à côte sur le plateau avec 10 mm d'écart, chacune dans son orientation d'impression.

Objet à réaliser :
${desc.trim() || '(décrivez ici la pièce : usage, dimensions importantes, fixations…)'}`;
}

// petit exemple paramétrique
export const SCAD_EXAMPLE = `// Pot à crayons hexagonal torsadé
/* [Dimensions] */
// Largeur entre deux côtés plats (mm)
largeur = 60; // [30:1:120]
// Hauteur (mm)
hauteur = 90; // [30:1:200]
// Épaisseur des parois (mm)
paroi = 2; // [1.2:0.2:5]
// Épaisseur du fond (mm)
fond = 2.4; // [1:0.2:5]
// Torsion sur toute la hauteur (degrés)
torsion = 40; // [0:5:120]

/* [Hidden] */
r = largeur / 2 / cos(30);

module hexagone(rayon) {
  circle(r = rayon, $fn = 6);
}

difference() {
  linear_extrude(height = hauteur, twist = torsion, slices = 48)
    hexagone(r);
  translate([0, 0, fond])
    rotate([0, 0, -torsion * fond / hauteur])
      linear_extrude(height = hauteur, twist = torsion, slices = 48)
        hexagone(r - paroi / cos(30));
}
`;
