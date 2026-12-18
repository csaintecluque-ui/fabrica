// Faux moteur OpenSCAD pour les tests de Fabrica : même interface qu'Emscripten (instantiateWasm, FS, callMain)
function boxTris(L, W, H, x0 = 0) {
  const v = [[0, 0, 0], [L, 0, 0], [L, W, 0], [0, W, 0], [0, 0, H], [L, 0, H], [L, W, H], [0, W, H]].map(([x, y, z]) => [x + x0, y, z]);
  return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]].map((t) => t.map((i) => v[i]));
}
function stl(tris) {
  const buf = new ArrayBuffer(84 + tris.length * 50), dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => { const o = 84 + i * 50 + 12; t.forEach((p, k) => p.forEach((c, j) => dv.setFloat32(o + (k * 3 + j) * 4, c, true))); });
  return new Uint8Array(buf);
}
export default async function OpenSCAD(M = {}) {
  await new Promise((res, rej) => M.instantiateWasm({ a: {} }, (inst) => (inst instanceof WebAssembly.Instance ? res(inst) : rej(new Error('pas une instance')))));
  const files = new Map(), out = M.print || console.log, err = M.printErr || console.error;
  const FS = {
    mkdir(p) { if (files.has(p)) throw new Error('EEXIST'); files.set(p, 'dir'); },
    writeFile(p, d) { files.set(p, typeof d === 'string' ? new TextEncoder().encode(d) : d); },
    readFile(p) { if (!files.has(p) || files.get(p) === 'dir') throw new Error('ENOENT'); return files.get(p); },
  };
  function callMain(args) {
    const code = new TextDecoder().decode(files.get(args[0]));
    const o = args[args.indexOf('-o') + 1];
    const fmt = (args.find((a) => a.startsWith('--export-format=')) || '').split('=')[1];
    const defs = {};
    for (let i = 0; i < args.length; i++) if (args[i] === '-D') { const j = args[i + 1].indexOf('='); defs[args[i + 1].slice(0, j)] = args[i + 1].slice(j + 1); }
    self.__lastDefs = defs;
    if (/ERREUR_SYNTAXE/.test(code)) { err('ERROR: Parser error in file "/input.scad", line 4: syntax error'); err("Can't parse file '/input.scad'!"); return 1; }
    if (/LENT/.test(code) && fmt !== 'param') { const t = Date.now(); while (Date.now() - t < 8000) { /* calcul long */ } }
    if (fmt === 'param') {
      const parameters = [];
      for (const line of code.split('\n')) {
        if (/^\s*module/.test(line)) break;
        const m = /^(\w+)\s*=\s*([\d.]+);\s*\/\/\s*\[(\d+):(\d+)\]/.exec(line);
        if (m) parameters.push({ name: m[1], caption: 'Cote ' + m[1], group: 'Dimensions', initial: +m[2], min: +m[3], max: +m[4], type: 'number' });
        const s = /^(\w+)\s*=\s*"(\w+)";\s*\/\/\s*\[([\w, ]+)\]/.exec(line);
        if (s) parameters.push({ name: s[1], caption: 'Choix ' + s[1], group: 'Style', initial: s[2], type: 'string', options: s[3].split(',').map((x) => ({ name: x.trim().toUpperCase(), value: x.trim() })) });
        const b = /^(\w+)\s*=\s*(true|false);/.exec(line);
        if (b) parameters.push({ name: b[1], caption: 'Option ' + b[1], group: 'Style', initial: b[2] === 'true', type: 'boolean' });
      }
      parameters.push({ name: 'interne', group: 'Hidden', initial: 1, type: 'number' });
      FS.writeFile(o, JSON.stringify({ parameters, title: 'test' }));
      return 0;
    }
    const val = (k, d) => (k in defs ? +defs[k] : +((new RegExp('^' + k + '\\s*=\\s*([\\d.]+)', 'm').exec(code) || [0, d])[1]));
    const L = val('largeur', 20), W = val('profondeur', 10), H = val('hauteur', 5);
    if (/text\(/.test(code)) out('ECHO: "polices : ' + [...files.keys()].filter((k) => k.startsWith('/fonts/')).length + '"');
    let tris = boxTris(L, W, H);
    if (/DEUX_PIECES/.test(code)) tris = tris.concat(boxTris(10, 10, 10, L + 10));
    FS.writeFile(o, stl(tris));
    out('ECHO: "rendu ' + L + 'x' + W + 'x' + H + ' style=' + (defs.style || '-') + ' trous=' + (defs.trous || '-') + '"');
    err('WARNING: avertissement de test');
    return 0;
  }
  return Object.assign(M, { FS, callMain });
}
