// Fabrica v2 — application : historique paramétrique, corps multiples, esquisses contraintes, export 3MF/STL
import { initGeom, rebuild, buildTool, sliceAtPlane, solidStats, basePlane, newDoc, uid, faceLoops, BODY_COLORS } from './geom.js';
import { evalSketch, chosenRegions, selItem, resolveSelection } from './sketch/model.js';
import { edgeChainsForPick } from './fillet.js';
import { toSTL, to3MF } from './export.js';
import { exampleDoc } from './example.js';
import { Viewer } from './viewer.js';
import { Sketcher } from './sketcher.js';
import { ic } from './icons.js';
import { N, parseField } from './expr.js';
import { local2world } from './geom.js';
import { GENS, GEN_CATS, genDefaults, genFieldOn, buildGen } from './gens.js';
import { parseSTL, parse3MF, packMesh } from './importers.js';
import { scadRun, scadStop, scadBusy, setScadWorkerFactory, normParams, fallbackParams, parseParamValue, scadDiagnose, scadCleanLog, scadPrompt, SCAD_EXAMPLE, ENGINE, setScadEngine } from './scad.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 2) => (typeof v === 'number' && isFinite(v) ? String(+v.toFixed(d)).replace('.', ',') : String(v ?? ''));
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } } };
const TYPE_ICON = { sketch: 'sketch', fillet: 'fillet3', chamfer: 'chamfer3', shell: 'shell', mirror: 'mirror3', pattern: 'pattern', move: 'move', gen: 'magic', import: 'import', scad: 'code', loft: 'loft', sweep: 'sweep', smooth: 'roundall', combine: 'merge', remove: 'trash' };
const featIcon = (f) => (f.type === 'extrude' ? (f.kind === 'revolve' ? 'revolve' : f.src === 'face' ? 'pull' : f.src === 'hole' ? 'hole' : 'extrude') : f.type === 'fillet' ? (f.kind === 'chamfer' ? 'chamfer3' : 'fillet3') : TYPE_ICON[f.type] || 'cube');

async function main() {
  await initGeom();
  const viewer = new Viewer($('#gl'));
  let doc = newDoc();
  let res = null;
  let selId = null, mode = 'model', pickAction = null, dlg = null, editing = null, prevRes = null, welcomeOff = false;
  let selBody = null, clip = null, bdrag = null, zdrag = 0, rotMode = false, rotSnap = null;
  const ROT = [{ k: 'rx', lab: '↻ Avant / arrière', btn: 'Avant / arrière', col: '#d8483f', name: 'rouge', what: 'basculer la pièce vers l’avant ou l’arrière (autour de X)' },
    { k: 'ry', lab: '↻ Gauche / droite', btn: 'Gauche / droite', col: '#3f9b4a', name: 'vert', what: 'basculer la pièce vers la gauche ou la droite (autour de Y)' },
    { k: 'rz', lab: '↻ À plat', btn: 'À plat', col: '#3a7bd5', name: 'bleu', what: 'tourner la pièce à plat sur le plateau (autour de Z)' }];
  const undoStack = [], redoStack = [];
  let saveTimer = 0, quotaWarned = false;

  // ---------- utilitaires ----------
  let toastT = 0;
  function toast(msg, ms = 3600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
  function setHint(text, buttons = []) {
    const h = $('#hint');
    if (!text) { h.hidden = true; h.innerHTML = ''; return; }
    h.hidden = false; h.innerHTML = '';
    const s = document.createElement('span'); s.textContent = text; h.appendChild(s);
    buttons.forEach(([label, fn]) => { const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = label; b.onclick = fn; h.appendChild(b); });
  }
  const closePops = () => $$('.pop').forEach((p) => p.remove());
  const bodyName = (id) => { if (id === '*') return 'Tous les corps'; const b = res && res.bodies.find((q) => q.id === id); return b ? b.name : '—'; };

  // ---------- historique ----------
  function syncUndo() { $('#bUndo').disabled = !undoStack.length; $('#bRedo').disabled = !redoStack.length; }
  function pushUndo() { undoStack.push(JSON.stringify(doc)); if (undoStack.length > 80) undoStack.shift(); redoStack.length = 0; syncUndo(); }
  function undo() { if (!undoStack.length || mode !== 'model') return; redoStack.push(JSON.stringify(doc)); doc = JSON.parse(undoStack.pop()); selId = null; refresh(); }
  function redo() { if (!redoStack.length || mode !== 'model') return; undoStack.push(JSON.stringify(doc)); doc = JSON.parse(redoStack.pop()); selId = null; refresh(); }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (!LS.set('fabrica:doc', JSON.stringify(doc)) && !quotaWarned) { quotaWarned = true; toast('Sauvegarde automatique impossible (photo trop lourde ?). Pensez à « Enregistrer le projet ».', 6000); } }, 500);
  }

  // ---------- reconstruction ----------
  function refresh(opts = {}) {
    if (res) res.dispose();
    res = rebuild(doc);
    viewer.setPlate(doc.plate.w, doc.plate.d);
    viewer.setBodies(res.bodies);
    viewer.setGhost(null); viewer.setRegions(null); viewer.setArrow(null); viewer.setEdgeSel(null);
    updateSketchLines();
    renderTimeline(); renderSide(); renderStat(); updateWelcome(); syncUndo();
    applyBodySel();
    $('#docName').value = doc.name;
    if (opts.fit) viewer.fit();
    scheduleSave();
  }
  function sketchCurves(sk, scope) {
    try { return evalSketch(sk, scope).curves.map((c) => ({ pts: c.pts, closed: c.closed, cons: c.cons })); } catch (e) { return []; }
  }
  function updateSketchLines(extra) {
    const used = new Set(doc.features.filter((f) => !f.hidden && ['extrude', 'loft', 'sweep'].includes(f.type)).flatMap((f) => (f.type === 'loft' ? f.sketches || [] : f.type === 'sweep' ? [f.profile, f.path] : [f.sketch])));
    const list = [];
    for (const sk of doc.features) {
      if (sk.type !== 'sketch' || sk.hidden) continue;
      if (used.has(sk.id) && sk.id !== selId && sk.id !== extra) continue;
      list.push({ plane: sk.plane, polys: sketchCurves(sk, res.scope), color: sk.id === selId ? 0xe0913f : 0xc9804f });
    }
    viewer.setSketches(list);
  }

  // ---------- frise ----------
  function renderTimeline() {
    const el = $('#timeline');
    if (!doc.features.length) { el.innerHTML = '<span class="empty">Historique vide : commencez par une esquisse</span>'; return; }
    el.innerHTML = doc.features.filter((f) => !f.auto).map((f, i) => {
      const st = res.status[f.id], bad = st && st.ok === false;
      return (i ? '<span class="arrow">›</span>' : '') + `<button class="chip ${f.id === selId ? 'sel' : ''} ${f.hidden ? 'off' : ''} ${bad ? 'err' : ''}" data-id="${f.id}" title="${esc(bad ? st.msg : f.name)}">${ic(bad ? 'warn' : featIcon(f), 16)}<span>${esc(f.name)}</span></button>`;
    }).join('');
    const sel = $('.chip.sel', el); if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function featPop(id, anchor) {
    closePops();
    const f = doc.features.find((x) => x.id === id);
    if (!f) return;
    selId = id; renderTimeline(); updateSketchLines();
    const st = res.status[id];
    const items = [['pencil', f.type === 'sketch' ? 'Modifier l’esquisse' : 'Modifier', () => (f.type === 'sketch' ? beginSketch(null, id) : editFeature(id))]];
    if (f.type === 'sketch') { items.push(['extrude', 'Extruder cette esquisse', () => openExtrude('extrude', null, id)]); items.push(['revolve', 'Révolution', () => openExtrude('revolve', null, id)]); }
    items.push([f.hidden ? 'eye' : 'eyeoff', f.hidden ? 'Réactiver' : f.type === 'sketch' ? 'Masquer' : 'Désactiver', () => { pushUndo(); f.hidden = !f.hidden; refresh(); }]);
    items.push(['trash', 'Supprimer', () => deleteFeature(id)]);
    const pop = document.createElement('div'); pop.className = 'pop';
    if (st && (st.msg || st.warn)) { const m = document.createElement('div'); m.className = 'msg'; m.textContent = st.msg || st.warn; pop.appendChild(m); }
    items.forEach(([icon, label, fn]) => { const b = document.createElement('button'); b.innerHTML = ic(icon, 18) + '<span>' + label + '</span>'; b.onclick = () => { closePops(); fn(); }; pop.appendChild(b); });
    $('#stage').appendChild(pop);
    const a2 = $('#timeline .chip[data-id="' + id + '"]') || anchor;
    const r = a2.getBoundingClientRect(), sr = $('#stage').getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(sr.width - 220, r.left - sr.left)) + 'px';
    pop.style.bottom = (sr.bottom - r.top + 6) + 'px';
  }
  function deleteFeature(id) {
    const f = doc.features.find((x) => x.id === id);
    if (!f) return;
    const deps = doc.features.filter((x) => (f.type === 'sketch' && ((x.type === 'extrude' && x.sketch === id) || (x.type === 'loft' && (x.sketches || []).includes(id)) || (x.type === 'sweep' && (x.profile === id || x.path === id)))) || (x.src && x.src.feat === id));
    if (deps.length && !confirm('Utilisé par : ' + deps.map((d) => d.name).join(', ') + '. Les supprimer aussi ?')) return;
    pushUndo();
    const gone = new Set([id, ...deps.map((d) => d.id)]);
    // une extrusion de face / de trou emporte son esquisse automatique
    for (const x of [f, ...deps]) if (x.type === 'extrude' && (x.src === 'face' || x.src === 'hole')) gone.add(x.sketch);
    doc.features = doc.features.filter((x) => !gone.has(x.id));
    selId = null; refresh();
  }

  // ---------- statistiques, panneau ----------
  function renderStat() {
    const el = $('#stat'), vis = res.bodies.filter((b) => !b.hidden);
    if (!vis.length) { el.hidden = true; return; }
    const st = solidStats(res.solid);
    if (!st) { el.hidden = true; return; }
    const g = (vis.reduce((s, b) => s + b.solid.volume(), 0) / 1000) * 1.24;
    const warns = [];
    if (st.size[0] > doc.plate.w + 0.01 || st.size[1] > doc.plate.d + 0.01) warns.push('dépasse le plateau');
    if (vis.length === 1 && Math.abs(st.bb.min[2]) > 0.01) warns.push('Z min = ' + fmt(st.bb.min[2], 1) + ' mm');
    el.hidden = false; el.classList.toggle('warn', warns.length > 0);
    el.innerHTML = `<b>${fmt(st.size[0], 1)} × ${fmt(st.size[1], 1)} × ${fmt(st.size[2], 1)} mm</b><span>${vis.length > 1 ? vis.length + ' pièces · ' : ''}≈ ${fmt(g, 0)} g (PLA plein)</span>` + (warns.length ? `<span class="w">${ic('warn', 15)}${warns.join(' · ')}</span>` : '');
  }
  function renderSide() {
    const errs = res.paramErrors || {};
    const bodies = res.bodies;
    $('#side').innerHTML = `
      <section><h3>${ic('sliders', 16)} Paramètres</h3>
        <div class="note" style="margin-bottom:8px">Nommez des valeurs (ex. <b>largeur</b>) puis utilisez-les dans n’importe quelle cote : <b>largeur/2 + 3</b>.</div>
        ${doc.params.map((p, i) => `<div class="tbl"><input type="text" data-pn="${i}" value="${esc(p.name)}" placeholder="nom" autocomplete="off"><input type="text" data-pv="${i}" value="${esc(p.value)}" placeholder="valeur ou formule" autocomplete="off" class="${errs[p.name] ? 'bad' : ''}" title="${esc(errs[p.name] || '')}"><button class="ib danger" data-pd="${i}" title="Supprimer">${ic('trash', 16)}</button></div>`).join('')}
        <button class="btn sm" id="addParam">${ic('plus', 16)}<span>Ajouter un paramètre</span></button>
      </section>
      <section><h3>${ic('body', 16)} Pièces (corps)</h3>
        ${bodies.length ? bodies.map((b) => `<div class="brow"><button class="dot" data-bc="${b.id}" style="background:${b.color}" title="Changer la couleur"></button><input data-bn="${b.id}" value="${esc(b.name)}" autocomplete="off"><span class="bv">${fmt(b.solid.volume() / 1000 * 1.24, 1)} g</span><button class="ib" data-bh="${b.id}" title="${b.hidden ? 'Afficher' : 'Masquer'}">${ic(b.hidden ? 'eyeoff' : 'eye', 16)}</button></div>`).join('') : '<div class="note">Aucune pièce pour l’instant.</div>'}
        ${bodies.length > 1 ? '<div class="note">Chaque pièce devient un objet séparé dans le fichier 3MF.</div>' : ''}
      </section>
      <section><h3>${ic('panel', 16)} Plateau d’impression</h3>
        <div class="row2"><label class="fld"><span>Largeur (mm)</span><input type="text" id="plateW" value="${doc.plate.w}"></label><label class="fld"><span>Profondeur (mm)</span><input type="text" id="plateD" value="${doc.plate.d}"></label></div>
      </section>
      <section><h3>${ic('download', 16)} Export</h3>
        <div class="stack"><button class="btn primary" id="exp3mf">${ic('download', 18)}<span>Exporter en 3MF (OrcaSlicer)</span></button>
        <label class="chk"><input type="checkbox" id="arrange" ${doc.arrange === false ? '' : 'checked'}><span>Répartir les pièces sur le plateau</span></label>
        <button class="btn" id="expStl">${ic('download', 18)}<span>Exporter en STL</span></button>
        <button class="btn" id="saveProj">${ic('file', 18)}<span>Enregistrer le projet (.json)</span></button>
        <button class="btn" id="openProj">${ic('folder', 18)}<span>Ouvrir un projet…</span></button></div>
        <div class="note" style="margin-top:8px">Sauvegarde automatique dans ce navigateur à chaque modification.</div>
      </section>`;
    $$('#side input[data-pn]').forEach((i) => i.addEventListener('change', () => editParam(+i.dataset.pn, 'name', i.value)));
    $$('#side input[data-pv]').forEach((i) => i.addEventListener('change', () => editParam(+i.dataset.pv, 'value', i.value)));
    $$('#side [data-pd]').forEach((b) => b.addEventListener('click', () => { pushUndo(); doc.params.splice(+b.dataset.pd, 1); refresh(); }));
    $('#addParam').onclick = () => { pushUndo(); let n = 1; while (doc.params.some((p) => p.name === 'p' + n)) n++; doc.params.push({ name: 'p' + n, value: '10' }); refresh(); };
    const meta = (id) => { doc.bodies = doc.bodies || {}; return (doc.bodies[id] = doc.bodies[id] || {}); };
    $$('#side [data-bn]').forEach((i) => i.addEventListener('change', () => { pushUndo(); meta(i.dataset.bn).name = i.value.trim() || undefined; refresh(); }));
    $$('#side [data-bh]').forEach((b) => b.addEventListener('click', () => { pushUndo(); const m = meta(b.dataset.bh); m.hidden = !m.hidden; refresh(); }));
    $$('#side [data-bc]').forEach((b) => b.addEventListener('click', () => { pushUndo(); const m = meta(b.dataset.bc), cur = res.bodies.find((q) => q.id === b.dataset.bc).color; m.color = BODY_COLORS[(BODY_COLORS.indexOf(cur) + 1) % BODY_COLORS.length]; refresh(); }));
    const plate = () => { const w = parseFloat(String($('#plateW').value).replace(',', '.')), d = parseFloat(String($('#plateD').value).replace(',', '.')); if (w > 20 && d > 20) { pushUndo(); doc.plate = { w, d }; refresh(); } };
    $('#plateW').onchange = plate; $('#plateD').onchange = plate;
    $('#arrange').onchange = (e) => { doc.arrange = e.target.checked; scheduleSave(); };
    $('#exp3mf').onclick = export3MF; $('#expStl').onclick = exportSTL;
    $('#saveProj').onclick = saveProject; $('#openProj').onclick = () => $('#fileProj').click();
  }
  function editParam(i, key, text) {
    const p = doc.params[i]; if (!p) return;
    const v = String(text).trim();
    if (key === 'name') {
      if (!/^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ_0-9]*$/.test(v) || /^(pi|sqrt|abs|min|max|round|floor|ceil|sin|cos|tan)$/i.test(v)) { toast('Nom invalide : lettres, chiffres et _ (sans espace, ne commence pas par un chiffre)'); renderSide(); return; }
      if (doc.params.some((q, j) => j !== i && q.name === v)) { toast('Ce nom existe déjà'); renderSide(); return; }
    }
    pushUndo(); p[key] = v; refresh();
  }
  function updateWelcome() { const w = $('#welcome'); if (w.dataset.forced === '1') { w.hidden = false; return; } w.hidden = !(doc.features.length === 0 && !welcomeOff && mode === 'model'); }

  // ---------- sélection dans la vue 3D ----------
  const PICK_HINT = {
    sketch: 'Où dessiner ? Touchez une face de la pièce, ou choisissez un plan de base.',
    hole: 'Touchez la face à percer.', pull: 'Touchez la face plane à tirer ou enfoncer.',
    fillet: 'Touchez une arête à arrondir.', chamfer: 'Touchez une arête à chanfreiner.', shell: 'Touchez la face à ouvrir (ex. le dessus d’une boîte).',
  };
  function enterPick(action) {
    if (mode !== 'model') return;
    closePops(); hideFaceMenu();
    if (action !== 'sketch' && !res.bodies.length) { toast('Il faut d’abord une pièce : esquisse puis extrusion.'); return; }
    mode = 'pick'; pickAction = action;
    const btns = action === 'sketch' ? [['Plateau (dessus)', () => beginSketch(basePlane('xy'))], ['Face avant', () => beginSketch(basePlane('xz'))], ['Côté droit', () => beginSketch(basePlane('yz'))], ['Plan en hauteur…', askHeight]] : [];
    if (action === 'shell') btns.push(['Coque fermée', () => { exitPick(); openShell(null, null); }]);
    setHint(PICK_HINT[action], [...btns, ['Annuler', exitPick]]);
  }
  function askHeight() {
    const h = $('#hint');
    h.innerHTML = '<span>Hauteur du plan (mm) :</span><input id="hgt" inputmode="decimal" value="20" style="width:70px;border-radius:8px;border:0;padding:4px 6px;font:inherit"><button class="btn sm" id="hgtOk">Dessiner</button><button class="btn sm" id="hgtNo">Annuler</button>';
    const go = () => { const v = N(parseField($('#hgt').value), res.scope, NaN); if (!isFinite(v)) { toast('Hauteur invalide'); return; } const pl = basePlane('xy'); pl.o = [0, 0, v]; beginSketch(pl); };
    $('#hgtOk').onclick = go; $('#hgtNo').onclick = exitPick;
    $('#hgt').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    $('#hgt').focus(); $('#hgt').select();
  }
  function exitPick() { mode = 'model'; pickAction = null; setHint(''); viewer.clearHighlight(); viewer.setEdgeSel(null); updateWelcome(); applyBodySel(); }

  // ---------- esquisses ----------
  function beginSketch(plane, existingId, bodyId) {
    closePops(); hideFaceMenu(); viewer.clearHighlight(); setHint('');
    let sk, ref;
    if (existingId) {
      sk = clone(doc.features.find((f) => f.id === existingId));
      const r = rebuild(doc, { stopBefore: existingId });
      ref = r.solid ? sliceAtPlane(r.solid, sk.plane) : [];
      r.dispose();
    } else {
      sk = { id: uid('s'), type: 'sketch', name: 'Esquisse ' + (doc.counters.sketch + 1), plane, shapes: [], ents: [], cons: [], v: 2, body: bodyId || undefined };
      ref = res.solid ? sliceAtPlane(res.solid, plane) : [];
    }
    editing = { id: existingId || null, old: existingId ? clone(sk) : null };
    mode = 'sketch'; pickAction = null; applyBodySel();
    $('#sk').hidden = false; $('#welcome').hidden = true;
    sketcher.open(sk, { reference: ref, hint: existingId ? undefined : 'Dessinez avec les outils du haut. Touchez une cote pour la modifier.' });
  }
  function onSketchFinish(r) {
    $('#sk').hidden = true; mode = 'model';
    const ed = editing; editing = null;
    if (!r) { refresh(); return; }
    const isNew = !ed.id;
    if (isNew && !(r.ents || []).some((e) => e.t !== 'pt') && !(r.shapes || []).length) { refresh(); return; }
    pushUndo();
    if (isNew) { doc.counters.sketch++; r.name = 'Esquisse ' + doc.counters.sketch; doc.features.push(r); }
    else {
      const i = doc.features.findIndex((f) => f.id === ed.id); r.name = doc.features[i].name; doc.features[i] = r;
      // recaler les zones choisies des extrusions qui utilisent cette esquisse
      const scope = res.scope;
      for (const f of doc.features) if (f.type === 'extrude' && f.sketch === r.id && f.regions) {
        try { const regs = evalSketch(r, scope).regions; const idx = resolveSelection(regs, f.regions); if (idx.length) f.regions = idx.map((k) => selItem(regs[k])); } catch (e) { /* */ }
      }
    }
    selId = r.id;
    refresh();
    if (isNew) openExtrude('extrude', null, r.id);
  }

  // ---------- dialogues ----------
  function editFeature(id) {
    const f = doc.features.find((x) => x.id === id);
    if (!f) return;
    if (f.type === 'extrude') return f.src === 'face' ? openPull(null, f.id) : f.src === 'hole' ? openHoleEdit(f) : openExtrude(f.kind, f.id);
    if (f.type === 'fillet') return openFillet(f.kind, null, f.id);
    if (f.type === 'shell') return openShell(null, f.id);
    if (f.type === 'mirror') return openMirror(f.id);
    if (f.type === 'pattern') return openPattern(f.id);
    if (f.type === 'move') return openMove(f.id);
    if (f.type === 'gen') return openGen(f.kind, f.id);
    if (f.type === 'import') return openImport(f.id);
    if (f.type === 'scad') return openScad(f.id);
    if (f.type === 'loft') return openLoft(f.id);
    if (f.type === 'sweep') return openSweep(f.id);
    if (f.type === 'smooth') return openSmooth(f.id);
  }
  // état de base pour une fonction modifiée : la pièce juste avant elle
  function baseRes(featId) { return featId ? rebuild(doc, { stopBefore: featId }) : null; }
  function startDialog(d) {
    closePops(); hideFaceMenu();
    if (mode === 'pick') exitPick();
    if (mode !== 'model') return false;
    dlg = d; mode = 'dialog'; updateWelcome(); applyBodySel();
    renderDlg(); preview();
    return true;
  }
  function counterName(k, label) { doc.counters[k] = (doc.counters[k] || 0) + 1; return label + ' ' + doc.counters[k]; }

  // extrusion / révolution
  function openExtrude(kind, featId, sketchId) {
    let f;
    if (featId) f = clone(doc.features.find((x) => x.id === featId));
    else {
      const sks = doc.features.filter((x) => x.type === 'sketch');
      if (!sks.length) { toast('Dessinez d’abord une esquisse (bouton « Esquisse »).'); return; }
      const used = new Set(doc.features.filter((x) => x.type === 'extrude').map((x) => x.sketch));
      const sid = sketchId || (selId && sks.find((s) => s.id === selId) && selId) || (sks.filter((s) => !used.has(s.id)).pop() || sks[sks.length - 1]).id;
      const sk = sks.find((s) => s.id === sid);
      const left = leftoverRegions(sk);
      f = { id: uid('e'), type: 'extrude', name: '', kind, sketch: sid, regions: left, mode: res.bodies.length ? 'join' : 'join', body: sk.body || res.active || undefined, dist: 10, sym: false, rev: false, through: false, scale: 100, angle: 360, axis: 'V' };
    }
    startDialog({ type: 'extrude', f, isNew: !featId });
  }
  // zones d'une esquisse pas encore utilisées par une extrusion (null = choix automatique)
  function leftoverRegions(sk) {
    const prev = doc.features.filter((x) => x.type === 'extrude' && x.sketch === sk.id && !x.hidden);
    if (!prev.length) return null;
    try {
      const used = new Set();
      let regs = null;
      for (const x of prev) { const ch = chosenRegions(sk, res.scope, x.regions); regs = ch.regs; ch.idx.forEach((i) => used.add(i)); }
      const rest = regs.map((_, i) => i).filter((i) => !used.has(i));
      return rest.length ? rest.map((i) => selItem(regs[i])) : null;
    } catch (e) { return null; }
  }
  function openHoleEdit(f) { startDialog({ type: 'hole', f: clone(f), isNew: false, sk: clone(doc.features.find((x) => x.id === f.sketch)) }); }
  function openHole(hit) {
    const p = hit.plane; p.o = p.o.map((v) => Math.round(v * 1000) / 1000);
    const skId = uid('s');
    const sk = { id: skId, type: 'sketch', name: '', plane: p, shapes: [], ents: [{ id: 'hc', t: 'pt', x: 0, y: 0 }, { id: 'hk', t: 'circle', c: 'hc', r: 2.5 }], cons: [{ id: 'hd', t: 'dim', k: 'dia', c: 'hk', val: 5 }], v: 2, auto: true };
    const f = { id: uid('e'), type: 'extrude', name: '', kind: 'extrude', src: 'hole', sketch: skId, mode: 'cut', body: hit.body, dist: 10, rev: true, through: true, scale: 100 };
    startDialog({ type: 'hole', f, sk, isNew: true });
  }
  function openPull(hit, featId) {
    let f, sk;
    if (featId) { f = clone(doc.features.find((x) => x.id === featId)); sk = clone(doc.features.find((x) => x.id === f.sketch)); }
    else {
      const b = res.bodies.find((q) => q.id === hit.body);
      const fl = faceLoops(b.solid, { p: hit.point, n: hit.normal });
      if (!fl || !fl.loops.length) { toast('Face non plane : impossible de la tirer'); return; }
      const skId = uid('s');
      sk = { id: skId, type: 'sketch', name: '', plane: fl.pl, shapes: [], ents: fl.loops.map((l, i) => ({ id: 'fc' + i, t: 'curve', closed: true, ref: true, pts: l.map((p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]) })), cons: [], v: 2, auto: true };
      f = { id: uid('e'), type: 'extrude', name: '', kind: 'extrude', src: 'face', sketch: skId, mode: 'auto', body: hit.body, dist: 5, scale: 100 };
    }
    startDialog({ type: 'pull', f, sk, isNew: !featId });
  }
  function openFillet(kind, hit, featId) {
    let f;
    if (featId) f = clone(doc.features.find((x) => x.id === featId));
    else { f = { id: uid('r'), type: 'fillet', kind, name: '', r: kind === 'chamfer' ? 1 : 2, edges: [], body: hit ? hit.body : res.active }; if (hit) f.edges.push({ p: hit.p.map((v) => +v.toFixed(4)), d: hit.d.map((v) => +v.toFixed(5)) }); }
    startDialog({ type: 'fillet', f, isNew: !featId, base: baseRes(featId) });
  }
  function openShell(hit, featId) {
    let f;
    if (featId) f = clone(doc.features.find((x) => x.id === featId));
    else { f = { id: uid('c'), type: 'shell', name: '', t: 2, faces: [], body: hit ? hit.body : res.active }; if (hit) f.faces.push({ p: hit.point.map((v) => +v.toFixed(4)), n: hit.normal.map((v) => +v.toFixed(6)) }); }
    startDialog({ type: 'shell', f, isNew: !featId });
  }
  function lastToolFeature() { const l = doc.features.filter((x) => x.type === 'extrude' && !x.hidden).pop(); return l ? l.id : null; }
  function openMirror(featId) {
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('m'), type: 'mirror', name: '', src: { body: res.active }, plane: { o: [0, 0, 0], n: [1, 0, 0] }, offset: 0, mode: 'join' };
    if (!featId && !res.bodies.length) { toast('Il faut d’abord une pièce.'); return; }
    startDialog({ type: 'mirror', f, isNew: !featId });
  }
  function openPattern(featId) {
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('n'), type: 'pattern', name: '', kind: 'lin', src: lastToolFeature() ? { feat: lastToolFeature() } : { body: res.active }, n: 3, d: 20, dir: 'x', n2: 1, d2: 20, dir2: 'y', axis: 'z', cx: 0, cy: 0, cz: 0, angle: 360, mode: 'join' };
    if (!featId && !res.bodies.length) { toast('Il faut d’abord une pièce.'); return; }
    startDialog({ type: 'pattern', f, isNew: !featId });
  }
  function openMove(featId) {
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('v'), type: 'move', name: '', body: res.active, tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, drop: true, copy: false };
    if (!featId && !res.bodies.length) { toast('Il faut d’abord une pièce.'); return; }
    startDialog({ type: 'move', f, isNew: !featId });
  }

  // assistants
  function openGenPicker() {
    if (mode === 'pick') exitPick();
    if (mode !== 'model') return;
    closePops(); hideFaceMenu();
    dlg = { type: 'genpick', f: {} }; mode = 'dialog'; updateWelcome();
    renderDlg();
  }
  function openGen(kind, featId) {
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('g'), type: 'gen', name: '', kind, p: genDefaults(kind), at: [0, 0, 0] };
    if (dlg && dlg.type === 'genpick') { dlg = null; mode = 'model'; }
    startDialog({ type: 'gen', f, isNew: !featId });
  }
  // photo -> niveaux de gris réduits (stockés dans le projet)
  async function imageToGray(file, max) {
    let bmp;
    try { bmp = await createImageBitmap(file); }
    catch (e) {
      bmp = await new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error('format non reconnu')); im.src = URL.createObjectURL(file); });
    }
    const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(2, Math.round(bmp.width * sc)), h = Math.max(2, Math.round(bmp.height * sc));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    let bin = '';
    for (let i = 0; i < w * h; i++) bin += String.fromCharCode(Math.round(0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]));
    return { w, h, d: btoa(bin) };
  }
  function syncGenFields() {
    if (!dlg || dlg.type !== 'gen') return;
    const g = GENS[dlg.f.kind], p = { ...genDefaults(dlg.f.kind), ...dlg.f.p };
    for (const fl of g.fields) { const el = $(`#dlg [data-gf="${fl[0]}"]`); if (el) el.hidden = !genFieldOn(fl, p, g.fields); }
  }
  // vignettes 3D des assistants (calculées une fois, gardées dans le navigateur)
  const THUMB_V = 'fabrica-thumbs-2';
  try { localStorage.removeItem('fabrica-thumbs-1'); } catch (e) { /* */ }
  const thumbs = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(THUMB_V) || '{}'); } catch (e) { return {}; } })()));
  let thumbBusy = false;
  function loadThumbs() {
    if (thumbBusy) return;
    const todo = Object.keys(GENS).filter((k) => !thumbs.has(k));
    if (!todo.length) return;
    thumbBusy = true;
    const next = () => {
      const k = todo.shift();
      if (!k || !dlg || dlg.type !== 'genpick') { thumbBusy = false; return; }
      let parts = [];
      try {
        parts = buildGen(k, genDefaults(k), {});
        const url = viewer.thumbnail(parts.map(([, s], i) => [s, BODY_COLORS[(i + (k.length % 3)) % BODY_COLORS.length]]));
        thumbs.set(k, url);
        try { localStorage.setItem(THUMB_V, JSON.stringify(Object.fromEntries(thumbs))); } catch (e) { /* plein */ }
        const t = $(`#dlg [data-gen="${k}"] .gimg`);
        if (t) t.innerHTML = `<img src="${url}" alt="">`;
      } catch (e) { thumbs.set(k, ''); }
      finally { parts.forEach(([, s]) => s.delete()); }
      setTimeout(next, 16);
    };
    setTimeout(next, 60);
  }
  // import STL / 3MF
  async function importFile(file) {
    try {
      const buf = await file.arrayBuffer();
      const objs = /\.3mf$/i.test(file.name) ? parse3MF(buf) : parseSTL(buf);
      const base = file.name.replace(/\.(stl|3mf)$/i, '');
      pushUndo();
      const ids = [];
      for (const o of objs) {
        const f = { id: uid('i'), type: 'import', name: 'Import ' + ((doc.counters.import = (doc.counters.import || 0) + 1)), label: objs.length > 1 ? (o.name || base) : base, file: file.name, mesh: packMesh(o.verts, o.tris), scale: 100, center: true };
        doc.features.push(f); ids.push(f.id);
      }
      selId = ids[ids.length - 1];
      refresh({ fit: true });
      const bad = ids.find((id) => res.status[id] && res.status[id].ok === false);
      if (bad) toast(res.status[bad].msg, 9000);
      else toast(objs.length > 1 ? objs.length + ' pièces importées' : 'Pièce importée : vous pouvez la percer, la couper, lui ajouter des formes…');
      if (JSON.stringify(doc).length > 4e6) toast('Fichier lourd : pensez à « Enregistrer le projet », la sauvegarde automatique peut échouer.', 7000);
    } catch (e) { toast('Import impossible : ' + e.message, 8000); }
  }
  function openImport(featId) { startDialog({ type: 'import', f: clone(doc.features.find((x) => x.id === featId)), isNew: false }); }
  // ---------- script OpenSCAD ----------
  let scadTimer = 0, scadTick = 0, scadPending = false;
  function openScad(featId) {
    let f;
    if (featId) f = clone(doc.features.find((x) => x.id === featId));
    else {
      let draft = {};
      try { draft = JSON.parse(LS.get('fabrica:scad-draft') || '{}') || {}; } catch (e) { draft = {}; }
      f = { id: uid('c'), type: 'scad', name: '', label: 'Script', desc: draft.desc || '', code: draft.code || '', vals: {}, params: [], mesh: null, center: true, split: false, at: [0, 0, 0] };
    }
    const d = { type: 'scad', f, isNew: !featId, run: null, paramsCode: featId ? f.code : null };
    if (startDialog(d) && !featId && f.code.trim()) scadGenerate(true);
  }
  function scadSaveDraft() { const d = dlg; if (d && d.type === 'scad' && d.isNew) LS.set('fabrica:scad-draft', JSON.stringify({ desc: d.f.desc || '', code: d.f.code || '' })); }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* repli ci-dessous */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  const scadVal = (f, p) => { const v = f.vals && f.vals[p.name]; return v === undefined || v === null ? p.init : v; };
  const vecTxt = (v) => (Array.isArray(v) ? v.map((x) => fmt(x, 4)).join('; ') : String(v ?? ''));
  function scadParamsHTML(f) {
    const ps = f.params || [];
    if (!ps.length) return '';
    let h = `<div class="scad-ph"><b>Réglages du script</b><span class="grow"></span>${Object.keys(f.vals || {}).length ? '<button class="btn xs" data-sa="reset">Valeurs d’origine</button>' : ''}</div><div class="genform scad-params">`;
    let group = '';
    for (const p of ps) {
      if (p.group && p.group !== group) { group = p.group; h += `<div class="scad-group">${esc(group)}</div>`; }
      const v = scadVal(f, p), lab = `<span title="${esc(p.name)}">${esc(p.caption || p.name)}</span>`, k = esc(p.name);
      if (p.options) h += `<label class="fld">${lab}<select data-sp="${k}">${p.options.map(([o, l]) => `<option value="${esc(o)}" ${String(o) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
      else if (p.type === 'bool') h += `<label class="chk scad-bool"><input type="checkbox" data-sp="${k}" ${v ? 'checked' : ''}>${lab}</label>`;
      else if (p.type === 'number' && isFinite(p.min) && isFinite(p.max) && p.max > p.min) {
        const step = p.step || (Number.isInteger(p.min) && Number.isInteger(p.max) && Number.isInteger(+v) ? 1 : (p.max - p.min) / 100);
        h += `<div class="fld wide">${lab}<div class="scad-rng"><input type="range" data-spr="${k}" min="${p.min}" max="${p.max}" step="${step}" value="${+v}"><input type="text" data-sp="${k}" value="${esc(fmt(+v, 4))}" inputmode="decimal" autocomplete="off"></div></div>`;
      } else if (p.type === 'number') h += `<label class="fld">${lab}<input type="text" data-sp="${k}" value="${esc(fmt(+v, 4))}" inputmode="decimal" autocomplete="off"></label>`;
      else if (p.type === 'vector') h += `<label class="fld">${lab}<input type="text" data-sp="${k}" value="${esc(vecTxt(v))}" autocomplete="off" placeholder="x; y; z"></label>`;
      else h += `<label class="fld wide">${lab}<input type="text" data-sp="${k}" value="${esc(v)}" autocomplete="off"></label>`;
    }
    return h + '</div>';
  }
  function scadStatusHTML(d) {
    const r = d.run, f = d.f;
    const line = (h) => `<div class="scad-line">${h}</div>`;
    if (!r) return line(f.mesh ? `${ic('check', 16)}<span>Pièce prête. Modifiez le script ou les réglages : elle se recalcule.</span>` : `<span>Collez un script puis touchez « Générer ».</span>`);
    if (r.state === 'busy') {
      const sec = Math.floor((Date.now() - r.t0) / 1000);
      const txt = r.stage === 'download' ? 'Téléchargement du moteur OpenSCAD (une seule fois) : ' + (r.total ? Math.min(100, Math.round((100 * r.loaded) / r.total)) + ' %' : (r.loaded / 1048576).toFixed(1) + ' Mo')
        : r.stage === 'compile' ? 'Préparation du moteur OpenSCAD…' : r.stage === 'params' ? 'Lecture des réglages du script…' : 'Calcul de la pièce' + (sec >= 1 ? ' — ' + sec + ' s' : '…');
      return line(`<span class="spin"></span><span data-st>${txt}</span><button class="btn xs" data-sa="stop">${ic('stop', 14)}<span>Arrêter</span></button>`);
    }
    if (r.state === 'stopped') return line(`<span>Calcul arrêté. Simplifiez le script (moins de $fn, moins d’éléments) puis relancez.</span>`);
    if (r.state === 'ok') {
      const w = r.warnings && r.warnings.length;
      return line(`${ic('check', 16)}<span>Pièce générée en ${fmt(Math.max(0.1, r.ms / 1000), 1)} s — ${Math.round(r.tris).toLocaleString('fr-FR')} triangles${w ? ` — ${w} avertissement${w > 1 ? 's' : ''}` : ''}</span>`) + scadLogHTML(r.log);
    }
    const errs = (r.errors || []).slice(0, 4);
    return `<div class="scad-errh">${ic('warn', 16)}<b>${esc(r.hint || 'Le script n’a pas pu être exécuté.')}</b></div>`
      + (errs.length ? `<pre class="scad-err">${esc(errs.join('\n'))}</pre>` : '')
      + `<div class="scad-row">${(r.lineNums || []).length ? `<button class="btn xs" data-sa="goto" data-line="${r.lineNums[0]}">Voir la ligne ${r.lineNums[0]}</button>` : ''}${r.errors && r.errors.length ? `<button class="btn xs" data-sa="copyerr">${ic('copy', 14)}<span>Copier l’erreur pour l’IA</span></button>` : ''}</div>` + scadLogHTML(r.log);
  }
  const scadLogHTML = (log) => (log && log.length ? `<details class="scad-log"><summary>Messages d’OpenSCAD (${log.length})</summary><pre>${esc(log.join('\n'))}</pre></details>` : '');
  function scadDialogHTML(d) {
    const f = d.f, share = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
    return `<div class="scad" id="scadBox">`
      + `<div class="scad-step"><div class="scad-sh"><b>1</b><span>Décrivez la pièce pour une IA (Claude, ChatGPT…)</span></div>`
      + `<textarea class="scad-desc" data-sd rows="3" placeholder="Ex. : support mural pour 3 tournevis, trous de 8 mm, fixé par 2 vis de 4 mm">${esc(f.desc || '')}</textarea>`
      + `<div class="scad-row"><button class="btn sm" data-sa="prompt">${ic('copy', 16)}<span>Copier la consigne pour l’IA</span></button>${share ? `<button class="btn sm" data-sa="share">${ic('share', 16)}<span>Envoyer…</span></button>` : ''}</div></div>`
      + `<div class="scad-step"><div class="scad-sh"><b>2</b><span>Collez le script qu’elle vous renvoie</span></div>`
      + `<textarea class="scad-code" data-sc rows="10" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" placeholder="// script OpenSCAD">${esc(f.code || '')}</textarea>`
      + `<div class="scad-row"><button class="btn sm" data-sa="paste">${ic('paste', 16)}<span>Coller</span></button><button class="btn sm" data-sa="file">${ic('folder', 16)}<span>Fichier .scad</span></button><button class="btn sm" data-sa="example">Exemple</button><span class="grow"></span><button class="btn sm primary" data-sa="run" ${d.run && d.run.state === 'busy' ? 'disabled' : ''}>${ic('play', 16)}<span>Générer</span></button></div></div>`
      + `<div class="scad-status ${d.run ? d.run.state : 'idle'}" id="scadStatus">${scadStatusHTML(d)}</div>`
      + `<div id="scadParams">${scadParamsHTML(f)}</div>`
      + `<details class="scad-opts" ${d.optsOpen ? 'open' : ''}><summary>Nom et placement</summary><label class="fld"><span>Nom de la pièce</span><input type="text" data-k="label" value="${esc(f.label || '')}"></label>`
      + chkH('center', 'Centrer et poser sur le plateau', f.center !== false) + chkH('split', 'Faire une pièce de chaque morceau détaché (ex. boîte et couvercle)', !!f.split) + `</details>`
      + `<div class="note">Moteur : OpenSCAD ${ENGINE.version}, téléchargé une fois (≈ 11 Mo) puis utilisable hors ligne. Le script reste modifiable : touchez la pièce dans l’historique.</div>`
      + `</div>`;
  }
  function updateScadStatus() {
    const d = dlg;
    if (!d || d.type !== 'scad') return;
    const el = $('#scadStatus');
    if (el) {
      const open = !!$('details.scad-log[open]', el);
      el.className = 'scad-status ' + (d.run ? d.run.state : 'idle');
      el.innerHTML = scadStatusHTML(d);
      if (open) { const det = $('details.scad-log', el); if (det) det.open = true; }
    }
    const rb = $('#dlg [data-sa="run"]');
    if (rb) rb.disabled = !!(d.run && d.run.state === 'busy');
    const ok = $('#dlg [data-d="ok"]');
    if (ok) ok.disabled = !!(d.run && d.run.state === 'busy') || !d.f.mesh;
    clearInterval(scadTick);
    if (d.run && d.run.state === 'busy') scadTick = setInterval(() => { const s = $('#scadStatus [data-st]'); if (!dlg || dlg !== d || !d.run || d.run.state !== 'busy') { clearInterval(scadTick); return; } if (s && d.run.stage === 'render') s.textContent = 'Calcul de la pièce — ' + Math.floor((Date.now() - d.run.t0) / 1000) + ' s'; }, 500);
  }
  function renderScadParams() { const el = $('#scadParams'); if (el && dlg && dlg.type === 'scad') el.innerHTML = scadParamsHTML(dlg.f); }
  function scadSoon(full, ms = 450) { clearTimeout(scadTimer); scadPending = true; scadTimer = setTimeout(() => scadGenerate(full), ms); }
  async function scadGenerate(full) {
    clearTimeout(scadTimer); scadPending = false;
    const d = dlg;
    if (!d || d.type !== 'scad') return;
    const f = d.f, code = String(f.code || '');
    if (!code.trim()) { d.run = { state: 'error', hint: 'Collez d’abord un script OpenSCAD dans la zone 2.' }; updateScadStatus(); return; }
    const wantParams = !!full || code !== d.paramsCode;
    const names = wantParams ? null : new Set((f.params || []).map((p) => p.name));
    const vals = {};
    for (const [k, v] of Object.entries(f.vals || {})) if (v !== null && v !== undefined && (!names || names.has(k))) vals[k] = v;
    d.run = { state: 'busy', stage: 'start', t0: Date.now() };
    updateScadStatus();
    let m;
    try {
      m = await scadRun({ code, vals, wantParams }, (p) => {
        if (dlg !== d || !d.run || d.run.state !== 'busy') return;
        d.run.stage = p.stage; d.run.loaded = p.loaded; d.run.total = p.total;
        if (p.stage !== 'download' || !$('#scadStatus [data-st]')) updateScadStatus();
        else $('#scadStatus [data-st]').textContent = 'Téléchargement du moteur OpenSCAD (une seule fois) : ' + (p.total ? Math.min(100, Math.round((100 * p.loaded) / p.total)) + ' %' : (p.loaded / 1048576).toFixed(1) + ' Mo');
      });
    } catch (e) {
      if (e.superseded || dlg !== d) return;
      d.run = e.stopped ? { state: 'stopped' } : { state: 'error', hint: e.message };
      updateScadStatus();
      return;
    }
    if (dlg !== d) return;
    if (wantParams) {
      let ps = m.params ? normParams(m.params) : [];
      if (!ps.length) ps = fallbackParams(code); // moteur muet : lecture simple des variables en tête de fichier
      f.params = ps; d.paramsCode = code;
      const keep = new Set(ps.map((p) => p.name));
      for (const k of Object.keys(f.vals || {})) if (!keep.has(k)) delete f.vals[k];
      renderScadParams();
      // nom de la pièce : première ligne de commentaire du script
      const c1 = /^\s*\/\/\s*(.+)/.exec(code);
      if (c1 && (!f.label || f.label === 'Script' || f.autoLabel)) { f.label = c1[1].trim().slice(0, 48); f.autoLabel = true; const li = $('#dlg input[data-k="label"]'); if (li) li.value = f.label; }
    }
    const diag = scadDiagnose(m.log || []), log = scadCleanLog(m.log || []);
    if (!m.stl) {
      d.run = { state: 'error', ...diag, errors: diag.problems, hint: diag.hint || (diag.errors.length ? 'OpenSCAD signale une erreur dans le script.' : 'Le script n’a produit aucune pièce.'), log };
      updateScadStatus();
      return;
    }
    let o;
    try { o = parseSTL(m.stl)[0]; }
    catch (e) { d.run = { state: 'error', hint: 'Résultat illisible : ' + e.message, log }; updateScadStatus(); return; }
    if (!o || !o.tris.length) { d.run = { state: 'error', hint: 'Le script ne produit aucune forme : la pièce est vide.', log }; updateScadStatus(); return; }
    const first = !f.mesh;
    f.mesh = packMesh(o.verts, o.tris);
    d.run = { state: 'ok', ms: m.ms, tris: o.tris.length / 3, warnings: diag.warnings, log };
    updateScadStatus();
    preview();
    if (first) viewer.fit();
  }
  function scadGotoLine(n) {
    const ta = $('#dlg [data-sc]');
    if (!ta) return;
    const lines = ta.value.split('\n');
    n = Math.max(1, Math.min(lines.length, n));
    let a = 0;
    for (let i = 0; i < n - 1; i++) a += lines[i].length + 1;
    ta.focus();
    ta.setSelectionRange(a, a + lines[n - 1].length);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 18;
    ta.scrollTop = Math.max(0, (n - 3) * lh);
  }
  function scadSetCode(code) {
    const d = dlg; if (!d || d.type !== 'scad') return;
    // extrait le bloc de code si l'IA a répondu avec du texte autour
    const fence = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(code);
    d.f.code = (fence ? fence[1] : code).replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';
    d.f.vals = {};
    const ta = $('#dlg [data-sc]'); if (ta) ta.value = d.f.code;
    scadSaveDraft();
    scadGenerate(true);
  }
  function bindScad(el) {
    const d = dlg, f = d.f, box = $('#scadBox', el);
    const desc = $('[data-sd]', box), code = $('[data-sc]', box);
    desc.addEventListener('input', () => { f.desc = desc.value; scadSaveDraft(); });
    code.addEventListener('input', (e) => {
      f.code = code.value; scadSaveDraft();
      if (e.inputType === 'insertFromPaste' && code.value.length > 20) { const v = code.value; if (/```/.test(v)) scadSetCode(v); else { f.vals = {}; scadSoon(true, 150); } }
    });
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const a = code.selectionStart, b = code.selectionEnd; code.setRangeText('  ', a, b, 'end'); f.code = code.value; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); scadGenerate(false); }
    });
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-sa]');
      if (!b) return;
      const a = b.dataset.sa;
      if (a === 'prompt') { const ok = await copyText(scadPrompt({ desc: f.desc, plate: doc.plate })); toast(ok ? 'Consigne copiée : collez-la dans votre IA, puis rapportez son script en zone 2.' : 'Copie impossible : sélectionnez le texte à la main.', 4500); }
      else if (a === 'share') { try { await navigator.share({ text: scadPrompt({ desc: f.desc, plate: doc.plate }) }); } catch (er) { /* annulé */ } }
      else if (a === 'paste') {
        let t = '';
        try { t = await navigator.clipboard.readText(); } catch (er) { t = ''; }
        if (t && t.trim()) scadSetCode(t);
        else { code.focus(); toast('Collez le script dans la zone 2 (appui long puis « Coller », ou Ctrl+V).', 4500); }
      } else if (a === 'file') {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.scad,.txt,text/plain';
        inp.onchange = async () => { const file = inp.files && inp.files[0]; if (!file) return; try { scadSetCode(await file.text()); if (!f.label || f.label === 'Script' || f.autoLabel) { f.label = file.name.replace(/\.(scad|txt)$/i, ''); const li = $('#dlg input[data-k="label"]'); if (li) li.value = f.label; } } catch (er) { toast('Fichier illisible : ' + er.message, 5000); } };
        inp.click();
      } else if (a === 'example') {
        if (f.code.trim() && f.code !== SCAD_EXAMPLE && !confirm('Remplacer le script actuel par l’exemple ?')) return;
        scadSetCode(SCAD_EXAMPLE);
      } else if (a === 'run') scadGenerate(true);
      else if (a === 'stop') scadStop();
      else if (a === 'reset') { f.vals = {}; renderScadParams(); scadGenerate(false); }
      else if (a === 'goto') scadGotoLine(+b.dataset.line);
      else if (a === 'copyerr') {
        const r = d.run || {};
        const txt = 'Ton script OpenSCAD donne cette erreur dans OpenSCAD ' + ENGINE.version + ' :\n' + (r.errors || []).join('\n') + '\nCorrige-le en respectant les mêmes règles et renvoie le script complet.';
        const ok = await copyText(txt);
        toast(ok ? 'Erreur copiée : collez-la à votre IA.' : 'Copie impossible.', 3500);
      }
    });
    const onParam = (inp, fromRange) => {
      const name = fromRange ? inp.dataset.spr : inp.dataset.sp;
      const p = (f.params || []).find((q) => q.name === name);
      if (!p) return;
      let v;
      if (inp.type === 'checkbox') v = inp.checked;
      else if (inp.tagName === 'SELECT') { const o = p.options.find(([x]) => String(x) === inp.value); v = o ? o[0] : inp.value; }
      else v = fromRange ? +inp.value : parseParamValue(p, inp.value);
      const field = inp.tagName === 'INPUT' && inp.type === 'text' ? inp : null;
      if (v === null) { if (field) field.classList.add('bad'); return; }
      if (field) field.classList.remove('bad');
      if (fromRange) { const t = $(`#scadParams input[data-sp="${CSS.escape(name)}"]`); if (t) t.value = fmt(v, 4); }
      else if (inp.type === 'text') { const rg = $(`#scadParams input[data-spr="${CSS.escape(name)}"]`); if (rg) rg.value = v; }
      f.vals = f.vals || {};
      if (JSON.stringify(v) === JSON.stringify(p.init)) delete f.vals[name]; else f.vals[name] = v;
      scadSoon(false, fromRange ? 250 : 450);
    };
    const pbox = $('#scadParams', box);
    pbox.addEventListener('input', (e) => { const t = e.target; if (t.matches('input[data-spr]')) onParam(t, true); else if (t.matches('input[type=text][data-sp]')) onParam(t, false); });
    pbox.addEventListener('change', (e) => { const t = e.target; if (t.matches('select[data-sp], input[type=checkbox][data-sp]')) onParam(t, false); });
    const opts = $('details.scad-opts', box); if (opts) opts.addEventListener('toggle', () => { d.optsOpen = opts.open; });
    const lab = $('input[data-k="label"]', box); if (lab) lab.addEventListener('input', () => { f.autoLabel = false; });
    updateScadStatus();
  }
  function userSketches(exclude) { return doc.features.filter((x) => x.type === 'sketch' && !x.auto && x.id !== exclude); }
  function openLoft(featId) {
    const sks = userSketches();
    if (!featId && sks.length < 2) { toast('Le lissage relie au moins deux esquisses : par exemple une sur le plateau et une sur un « Plan en hauteur ».', 7000); return; }
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('l'), type: 'loft', name: '', sketches: sks.slice(-2).map((x) => x.id), mode: 'new', smooth: true, body: res.active || undefined };
    startDialog({ type: 'loft', f, isNew: !featId });
  }
  function openSweep(featId) {
    const sks = userSketches();
    if (!featId && sks.length < 2) { toast('Le balayage demande deux esquisses : un profil fermé et un chemin (lignes, arcs…).', 7000); return; }
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('w'), type: 'sweep', name: '', profile: sks[sks.length - 1].id, path: sks[sks.length - 2].id, mode: 'new', body: res.active || undefined };
    startDialog({ type: 'sweep', f, isNew: !featId });
  }
  function openSmooth(featId) {
    if (!featId && !res.bodies.length) { toast('Il faut d’abord une pièce.'); return; }
    const f = featId ? clone(doc.features.find((x) => x.id === featId)) : { id: uid('a'), type: 'smooth', name: '', r: 1, inner: false, kind: 'fillet', body: res.active };
    startDialog({ type: 'smooth', f, isNew: !featId });
  }

  // construction de formulaires
  const segH = (k, v, opts) => `<div class="seg" data-seg="${k}">${opts.map(([o, l]) => `<button data-v="${o}" class="${v === o ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const numH = (k, label, v, extra = '') => `<label class="fld"><span>${label}</span><input type="text" data-k="${k}" value="${esc(fmt(v, 4))}" inputmode="decimal" autocomplete="off" ${extra}></label>`;
  const chkH = (k, label, v) => `<label class="chk"><input type="checkbox" data-c="${k}" ${v ? 'checked' : ''}><span>${label}</span></label>`;
  const bodyOpts = (v, withAll) => res.bodies.map((b) => `<option value="${b.id}" ${v === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('') + (withAll ? `<option value="*" ${v === '*' ? 'selected' : ''}>Tous les corps</option>` : '');
  const bodySel = (k, v, label = 'Pièce (corps)', withAll) => res.bodies.length ? `<label class="fld"><span>${label}</span><select data-k="${k}">${bodyOpts(v, withAll)}</select></label>` : '';
  function srcSel(f) {
    const feats = doc.features.filter((x) => x.type === 'extrude' && x.id !== f.id && !x.hidden);
    const cur = f.src && f.src.feat ? 'f:' + f.src.feat : 'b:' + (f.src && f.src.body);
    return `<label class="fld"><span>Que copier ?</span><select data-src>${res.bodies.map((b) => `<option value="b:${b.id}" ${cur === 'b:' + b.id ? 'selected' : ''}>Pièce entière : ${esc(b.name)}</option>`).join('')}${feats.map((x) => `<option value="f:${x.id}" ${cur === 'f:' + x.id ? 'selected' : ''}>Fonction : ${esc(x.name)}</option>`).join('')}</select></label>`;
  }

  function renderDlg() {
    const el = $('#dlg'), d = dlg, f = d.f;
    el.hidden = false;
    el.classList.toggle('wide', d.type === 'genpick' || d.type === 'scad');
    const head = (icon, title) => `<div class="dlg-h">${ic(icon)}<span>${title}</span><span class="grow"></span><button class="ib" data-d="x">${ic('close')}</button></div>`;
    const foot = (ok = 'OK') => `<div class="dlg-err" id="dlgErr" hidden></div><div class="dlg-btns"><button class="btn" data-d="x">Annuler</button><button class="btn primary" data-d="ok">${ic('check', 18)}<span>${ok}</span></button></div>`;
    let h = '';
    if (d.type === 'extrude') {
      const rev = f.kind === 'revolve', sks = doc.features.filter((x) => x.type === 'sketch' && !x.auto);
      const sk = doc.features.find((x) => x.id === f.sketch);
      const lines = sk && sk.ents ? sk.ents.filter((e) => e.t === 'line') : [];
      h = head(rev ? 'revolve' : 'extrude', rev ? 'Révolution' : 'Extrusion')
        + `<label class="fld"><span>Esquisse</span><select data-k="sketch">${sks.map((s) => `<option value="${s.id}" ${s.id === f.sketch ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>`
        + `<div class="zones"><span>${ic('cube', 15)} Zones : <b id="zcount"></b> — touchez-les dans la vue (orange = extrudé). Pour une autre hauteur, validez puis extrudez le reste.</span><span class="grow"></span><button class="btn xs" data-z="all">Tout</button><button class="btn xs" data-z="auto">Auto</button></div>`
        + segH('mode', f.mode, [['join', 'Ajouter'], ['cut', 'Couper'], ['intersect', 'Intersect.'], ['new', 'Nouvelle pièce']])
        + (f.mode !== 'new' && res.bodies.length > 1 ? bodySel('body', f.body, f.mode === 'cut' ? 'Pièce à couper' : 'Pièce', f.mode === 'cut') : '')
        + (rev ? numH('angle', 'Angle (°)', f.angle) + `<label class="fld"><span>Axe de rotation</span><select data-k="axis"><option value="V" ${f.axis === 'V' ? 'selected' : ''}>Axe vertical (vert) de l’esquisse</option><option value="H" ${f.axis === 'H' ? 'selected' : ''}>Axe horizontal (rouge) de l’esquisse</option>${lines.map((l, i) => `<option value="${l.id}" ${f.axis === l.id ? 'selected' : ''}>Ligne ${i + 1}${l.cons ? ' (construction)' : ''}</option>`).join('')}</select></label>`
          : numH('dist', 'Distance (mm) — ou tirez la flèche bleue', f.dist, f.through ? 'disabled' : '')
            + `<div class="chkrow">${chkH('sym', 'Symétrique', f.sym)}${chkH('rev', 'Inverser', f.rev)}${f.mode === 'cut' ? chkH('through', 'Traversant', f.through) : ''}</div>`
            + `<details><summary>Options</summary>${numH('scale', 'Échelle du haut (%) : 100 = droit, moins = conique', f.scale)}</details>`)
        + foot();
    } else if (d.type === 'hole') {
      const dim = d.sk.cons.find((c) => c.k === 'dia');
      h = head('hole', 'Trou') + numH('_dia', 'Diamètre (mm)', dim.val) + chkH('through', 'Traversant', f.through) + (f.through ? '' : numH('dist', 'Profondeur (mm)', f.dist))
        + '<div class="note">Pour le placer à la cote exacte, modifiez ensuite l’esquisse du trou et cotez son centre.</div>' + foot('Percer');
    } else if (d.type === 'pull') {
      h = head('pull', 'Tirer une face') + numH('dist', 'Distance (mm) — négatif = enfoncer', f.dist) + segH('mode', f.mode, [['auto', 'Auto'], ['join', 'Ajouter'], ['cut', 'Couper'], ['new', 'Nouvelle pièce']])
        + '<div class="note">Tirez la flèche bleue : vers l’extérieur ajoute de la matière, vers l’intérieur en retire.</div>' + foot();
    } else if (d.type === 'fillet') {
      const ch = f.kind === 'chamfer';
      h = head(ch ? 'chamfer3' : 'fillet3', ch ? 'Chanfrein' : 'Congé') + numH('r', ch ? 'Distance (mm)' : 'Rayon (mm)', f.r)
        + `<div class="zones"><span>Arêtes : <b>${f.edges.length}</b> — touchez-en d’autres (les arêtes tangentes suivent)</span><span class="grow"></span>${f.edges.length ? '<button class="btn xs" data-e="clear">Effacer</button>' : ''}</div>` + foot();
    } else if (d.type === 'shell') {
      h = head('shell', 'Coque') + numH('t', 'Épaisseur de paroi (mm)', f.t) + (res.bodies.length > 1 ? bodySel('body', f.body) : '')
        + `<div class="zones"><span>Faces ouvertes : <b>${f.faces.length}</b> — touchez une face pour l’ajouter</span><span class="grow"></span>${f.faces.length ? '<button class="btn xs" data-e="clear">Effacer</button>' : ''}</div>`
        + '<div class="note">Sans face ouverte, la pièce devient creuse et fermée.</div>' + foot();
    } else if (d.type === 'mirror') {
      const pk = planeKey(f.plane);
      h = head('mirror3', 'Miroir') + srcSel(f) + `<label class="fld"><span>Plan de symétrie</span></label>` + segH('_plane', pk, [['yz', 'Gauche/droite (X)'], ['xz', 'Avant/arrière (Y)'], ['xy', 'Haut/bas (Z)'], ['face', 'Une face…']])
        + (pk !== 'face' ? numH('offset', 'Décalage du plan (mm)', f.offset || 0) : '<div class="note">Plan : la face touchée.</div>')
        + (f.src && f.src.body ? segH('mode', f.mode, [['join', 'Fusionner'], ['new', 'Nouvelle pièce']]) : '') + foot();
    } else if (d.type === 'pattern') {
      const circ = f.kind === 'circ';
      h = head('pattern', 'Réseau') + srcSel(f) + segH('kind', f.kind, [['lin', 'Linéaire'], ['circ', 'Circulaire']])
        + (circ ? `<div class="row2">${numH('n', 'Nombre', f.n)}${numH('angle', 'Angle total (°)', f.angle)}</div>` + `<label class="fld"><span>Axe</span></label>` + segH('axis', f.axis, [['x', 'X'], ['y', 'Y'], ['z', 'Z (vertical)']]) + `<div class="row3">${numH('cx', 'Centre X', f.cx)}${numH('cy', 'Centre Y', f.cy)}${numH('cz', 'Centre Z', f.cz)}</div>`
          : `<div class="row2">${numH('n', 'Nombre', f.n)}${numH('d', 'Pas (mm)', f.d)}</div>` + segH('dir', f.dir, [['x', 'Selon X'], ['y', 'Selon Y'], ['z', 'Selon Z']]) + `<details ${+f.n2 > 1 ? 'open' : ''}><summary>2ᵉ direction (grille)</summary><div class="row2">${numH('n2', 'Nombre', f.n2)}${numH('d2', 'Pas (mm)', f.d2)}</div>${segH('dir2', f.dir2, [['x', 'Selon X'], ['y', 'Selon Y'], ['z', 'Selon Z']])}</details>`)
        + (f.src && f.src.body ? segH('mode', f.mode, [['join', 'Fusionner'], ['new', 'Pièces séparées']]) : '') + foot();
    } else if (d.type === 'move') {
      h = head('move', 'Déplacer / orienter') + bodySel('body', f.body)
        + `<div class="row3">${numH('tx', 'X (mm)', f.tx)}${numH('ty', 'Y (mm)', f.ty)}${numH('tz', 'Z (mm)', f.tz)}</div>`
        + `<div class="row3">${numH('rx', 'Rot. X (°)', f.rx)}${numH('ry', 'Rot. Y (°)', f.ry)}${numH('rz', 'Rot. Z (°)', f.rz)}</div>`
        + `<div class="zones"><span>${f.face ? 'Posée à plat sur une face' : 'Poser à plat : touchez la face qui ira sur le plateau'}</span><span class="grow"></span>${f.face ? '<button class="btn xs" data-e="clear">Annuler</button>' : ''}</div>`
        + `<div class="chkrow">${chkH('drop', 'Poser sur le plateau (Z=0)', f.drop)}${chkH('copy', 'Garder l’original (copie)', f.copy)}</div>` + foot();
    } else if (d.type === 'genpick') {
      const tile = (k) => { const g = GENS[k], th = thumbs.get(k); return `<button class="gtile" data-gen="${k}" data-q="${esc((g.label + ' ' + g.desc).toLowerCase())}"><span class="gimg">${th ? `<img src="${th}" alt="">` : ic(g.icon, 30)}</span><b>${g.label}</b><small>${g.desc}</small></button>`; };
      h = head('magic', 'Assistants') + `<input type="search" class="gsearch" data-gs placeholder="Rechercher : vis, ressort, boîte, texte…" autocomplete="off">`
        + GEN_CATS.map(([c, cl]) => `<div class="gcat" data-gc="${c}"><h4>${cl}</h4><div class="gentiles">${Object.keys(GENS).filter((k) => GENS[k].cat === c).map(tile).join('')}</div></div>`).join('')
        + '<div class="note">La pièce créée reste modifiable : touchez-la dans l’historique pour changer ses cotes. Vous pouvez ensuite la déplacer, la percer, la fusionner avec vos autres pièces…</div>';
    } else if (d.type === 'gen') {
      const g = GENS[f.kind];
      h = head('magic', g.label) + (g.note ? `<div class="note">${g.note}</div>` : '') + '<div class="genform">' + g.fields.map(([k, label, dv, opts]) => {
        const v = f.p[k] ?? dv;
        if (opts === 'image') return `<div class="fld wide imgfld" data-gf="${k}"><span>${label}</span><div class="imgrow">${v && v.d ? `<canvas data-imgprev="${k}"></canvas>` : '<em>Image d’exemple</em>'}<button class="btn sm" data-imgpick="${k}">${ic('import', 16)}<span>${v && v.d ? 'Changer' : 'Choisir une photo…'}</span></button>${v && v.d ? `<button class="btn sm" data-imgclear="${k}">Retirer</button>` : ''}</div></div>`;
        if (opts === 'text') return `<label class="fld wide" data-gf="${k}"><span>${label}</span><input type="text" data-gk="${k}" data-str value="${esc(v)}" autocomplete="off"></label>`;
        if (opts && typeof dv === 'string') return `<label class="fld" data-gf="${k}"><span>${label}</span><select data-gk="${k}">${opts.map(([o, l]) => `<option value="${o}" ${String(v) === String(o) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
        if (opts) return `<label class="fld" data-gf="${k}"><span>${label}</span><select data-gk="${k}" data-num>${opts.map(([o, l]) => `<option value="${o}" ${+v === +o ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
        return `<label class="fld" data-gf="${k}"><span>${label}</span><input type="text" data-gk="${k}" value="${esc(fmt(v, 4))}" inputmode="decimal" autocomplete="off"></label>`;
      }).join('') + '</div>' + foot(d.isNew ? 'Créer' : 'OK');
    } else if (d.type === 'scad') {
      h = head('code', 'Script OpenSCAD') + scadDialogHTML(d) + foot(d.isNew ? 'Créer' : 'OK');
    } else if (d.type === 'import') {
      h = head('import', 'Pièce importée') + `<div class="note">${esc(f.file || '')}</div><label class="fld"><span>Nom</span><input type="text" data-k="label" value="${esc(f.label || '')}"></label>` + numH('scale', 'Échelle (%)', f.scale)
        + chkH('center', 'Centrer et poser sur le plateau', f.center !== false) + foot();
    } else if (d.type === 'loft' || d.type === 'sweep') {
      const sks = userSketches(), opt = (v) => sks.map((x) => `<option value="${x.id}" ${x.id === v ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
      const modes = segH('mode', f.mode, [['new', 'Nouvelle pièce'], ['join', 'Ajouter'], ['cut', 'Couper']]) + (f.mode !== 'new' && res.bodies.length > 1 ? bodySel('body', f.body) : '');
      if (d.type === 'loft') {
        h = head('loft', 'Lissage') + '<div class="note">Relie des contours fermés dessinés à différentes hauteurs (ex. un carré en bas, un cercle en haut).</div>'
          + f.sketches.map((id, i) => `<div class="lsrow"><label class="fld"><span>Section ${i + 1}</span><select data-ls="${i}">${opt(id)}</select></label>${f.sketches.length > 2 ? `<button class="ib danger" data-lx="${i}" title="Retirer">${ic('trash', 16)}</button>` : ''}</div>`).join('')
          + `<button class="btn sm" data-la>${ic('plus', 16)}<span>Ajouter une section</span></button>` + modes + (f.sketches.length > 2 ? chkH('smooth', 'Transitions arrondies', f.smooth !== false) : '') + foot();
      } else {
        h = head('sweep', 'Balayage') + '<div class="note">Fait glisser un contour fermé (profil) le long d’un trait (chemin). Dessinez le profil sur un plan perpendiculaire au début du chemin, autour de son point de départ.</div>'
          + `<label class="fld"><span>Profil (contour fermé)</span><select data-k="profile">${opt(f.profile)}</select></label><label class="fld"><span>Chemin</span><select data-k="path">${opt(f.path)}</select></label>` + modes + foot();
      }
    } else if (d.type === 'smooth') {
      h = head('roundall', 'Arrondir toute la pièce') + (res.bodies.length > 1 ? bodySel('body', f.body) : '') + segH('kind', f.kind || 'fillet', [['fillet', 'Arrondi'], ['chamfer', 'Chanfrein']])
        + numH('r', (f.kind === 'chamfer' ? 'Distance' : 'Rayon') + ' (mm)', f.r) + chkH('inner', 'Aussi les angles creux', f.inner)
        + '<div class="note">Toutes les arêtes vives d’un coup. Pour quelques arêtes seulement, utilisez Congé.</div>' + foot();
    }
    el.innerHTML = h;
    bindDlg();
    updateZoneCount();
  }
  function planeKey(pl) { if (pl.face) return 'face'; const n = pl.n; if (Math.abs(n[0]) > 0.99) return 'yz'; if (Math.abs(n[1]) > 0.99) return 'xz'; if (Math.abs(n[2]) > 0.99) return 'xy'; return 'face'; }
  function bindDlg() {
    const el = $('#dlg'), d = dlg, f = d.f;
    $$('[data-d]', el).forEach((b) => b.addEventListener('click', () => (b.dataset.d === 'ok' ? dlgOK() : dlgCancel())));
    $$('select[data-k]', el).forEach((s) => s.addEventListener('change', () => { f[s.dataset.k] = s.value; if (s.dataset.k === 'sketch') f.regions = null; renderDlg(); preview(); }));
    $$('input[data-k]', el).forEach((i) => i.addEventListener('input', () => {
      const k = i.dataset.k, v = parseField(i.value);
      if (k === '_dia') { const dim = d.sk.cons.find((c) => c.k === 'dia'); dim.val = v; }
      else f[k] = v;
      previewSoon();
    }));
    $$('input[data-c]', el).forEach((i) => i.addEventListener('change', () => { f[i.dataset.c] = i.checked; if (i.dataset.c === 'through') f.rev = f.through ? false : f.rev; renderDlg(); preview(); }));
    $$('[data-seg] button', el).forEach((b) => b.addEventListener('click', () => {
      const k = b.closest('[data-seg]').dataset.seg, v = b.dataset.v;
      if (k === '_plane') { f.plane = v === 'face' ? { face: true, o: f.plane.o, n: f.plane.n } : { o: [0, 0, 0], n: v === 'yz' ? [1, 0, 0] : v === 'xz' ? [0, 1, 0] : [0, 0, 1] }; if (v === 'face') toast('Touchez la face qui servira de miroir'); }
      else { f[k] = v; if (k === 'mode' && v !== 'cut') f.through = false; if (k === 'mode' && v === 'new') delete f.body; else if (k === 'mode' && !f.body) f.body = res.active; }
      renderDlg(); preview();
    }));
    $$('[data-gen]', el).forEach((b) => b.addEventListener('click', () => openGen(b.dataset.gen)));
    if (d.type === 'scad') bindScad(el);
    $$('[data-gk]', el).forEach((i) => i.addEventListener(i.tagName === 'SELECT' ? 'change' : 'input', () => { f.p[i.dataset.gk] = i.hasAttribute('data-str') ? i.value : i.tagName === 'SELECT' ? (i.hasAttribute('data-num') ? +i.value : i.value) : parseField(i.value); syncGenFields(); previewSoon(); }));
    syncGenFields();
    $$('[data-imgpick]', el).forEach((b) => b.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        try { f.p[b.dataset.imgpick] = await imageToGray(file, 420); renderDlg(); previewSoon(); }
        catch (e) { toast('Image illisible : ' + e.message, 6000); }
      };
      inp.click();
    }));
    $$('[data-imgclear]', el).forEach((b) => b.addEventListener('click', () => { f.p[b.dataset.imgclear] = null; renderDlg(); previewSoon(); }));
    $$('[data-imgprev]', el).forEach((cv) => {
      const im = f.p[cv.dataset.imgprev];
      if (!im || !im.d) return;
      const bin = atob(im.d), sc = Math.min(1, 96 / Math.max(im.w, im.h));
      const tmp = document.createElement('canvas'); tmp.width = im.w; tmp.height = im.h;
      const ctx = tmp.getContext('2d'), id = ctx.createImageData(im.w, im.h);
      for (let i = 0; i < im.w * im.h; i++) { const g = bin.charCodeAt(i); id.data[4 * i] = id.data[4 * i + 1] = id.data[4 * i + 2] = g; id.data[4 * i + 3] = 255; }
      ctx.putImageData(id, 0, 0);
      cv.width = Math.round(im.w * sc); cv.height = Math.round(im.h * sc);
      cv.getContext('2d').drawImage(tmp, 0, 0, cv.width, cv.height);
    });
    const gs = $('[data-gs]', el);
    if (gs) {
      gs.addEventListener('input', () => {
        const q = gs.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        $$('.gtile', el).forEach((t) => { t.hidden = !!q && !t.dataset.q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q); });
        $$('.gcat', el).forEach((c) => { c.hidden = !$$('.gtile', c).some((t) => !t.hidden); });
      });
      if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => gs.focus(), 30);
      loadThumbs();
    }
    $$('[data-ls]', el).forEach((sl) => sl.addEventListener('change', () => { f.sketches[+sl.dataset.ls] = sl.value; preview(); }));
    $$('[data-lx]', el).forEach((b) => b.addEventListener('click', () => { f.sketches.splice(+b.dataset.lx, 1); renderDlg(); preview(); }));
    const la = $('[data-la]', el);
    if (la) la.addEventListener('click', () => { const s2 = userSketches().find((x) => !f.sketches.includes(x.id)); if (!s2) { toast('Dessinez d’abord une autre esquisse (par ex. sur un « Plan en hauteur »)'); return; } f.sketches.push(s2.id); renderDlg(); preview(); });
    const src = $('[data-src]', el);
    if (src) src.addEventListener('change', () => { const [t, id] = src.value.split(':'); f.src = t === 'f' ? { feat: id } : { body: id }; renderDlg(); preview(); });
    $$('[data-z]', el).forEach((b) => b.addEventListener('click', () => {
      const sk = doc.features.find((x) => x.id === f.sketch);
      if (b.dataset.z === 'auto') f.regions = null;
      else { const regs = evalSketch(sk, res.scope).regions; f.regions = regs.map(selItem); }
      preview();
    }));
    $$('[data-e]', el).forEach((b) => b.addEventListener('click', () => { if (d.type === 'move') delete f.face; else if (d.type === 'fillet') f.edges = []; else f.faces = []; renderDlg(); preview(); }));
    const first = $('input[data-k]', el); if (first && d.isNew && d.type !== 'scad' && matchMedia('(pointer: fine)').matches) { first.focus(); first.select(); }
  }
  function updateZoneCount() {
    const z = $('#zcount'); if (!z || !dlg || dlg.type !== 'extrude') return;
    const sk = doc.features.find((x) => x.id === dlg.f.sketch);
    try { const { regs, idx } = chosenRegions(sk, res.scope, dlg.f.regions); z.textContent = idx.length + ' / ' + regs.length + (dlg.f.regions ? '' : ' (auto)'); } catch (e) { z.textContent = '?'; }
  }

  // aperçu : document temporaire
  function draftDoc() {
    const d = dlg, d2 = clone(doc), f = clone(d.f);
    if (d.sk) { const i = d2.features.findIndex((x) => x.id === d.sk.id); if (i >= 0) d2.features[i] = clone(d.sk); else d2.features.push(clone(d.sk)); }
    const i = d2.features.findIndex((x) => x.id === f.id);
    if (i >= 0) d2.features[i] = f; else d2.features.push(f);
    return d2;
  }
  let prevTimer = 0;
  function previewSoon() { clearTimeout(prevTimer); prevTimer = setTimeout(preview, dlg && dlg.type === 'shell' ? 300 : 90); }
  function preview() {
    clearTimeout(prevTimer);
    if (!dlg || dlg.type === 'genpick') return;
    const d = dlg, f = d.f;
    const d2 = draftDoc();
    if (prevRes) prevRes.dispose();
    prevRes = rebuild(d2);
    viewer.setBodies(prevRes.bodies);
    let err = prevRes.status[f.id] && prevRes.status[f.id].ok === false ? prevRes.status[f.id].msg : '';
    if (!err && prevRes.status[f.id] && prevRes.status[f.id].warn) err = prevRes.status[f.id].warn;
    if (d.type === 'scad' && !f.mesh) err = '';
    viewer.setGhost(null); viewer.setRegions(null); viewer.setArrow(null); viewer.setEdgeSel(null);
    const sk = (d.sk && d.sk.id === f.sketch) ? d.sk : doc.features.find((x) => x.id === f.sketch);
    if ((d.type === 'extrude' || d.type === 'pull' || d.type === 'hole') && sk) {
      // fantôme de l'outil et flèche
      try {
        const tf = f.through ? { ...f, through: false, dist: Math.max(30, solidStats(res.solid) ? Math.hypot(...solidStats(res.solid).size) + 4 : 30), rev: false, sym: true } : f;
        const tool = buildTool(sk, tf, prevRes.scope);
        const md = f.mode === 'auto' ? (N(f.dist, prevRes.scope, 1) >= 0 ? 'join' : 'cut') : f.mode;
        if (tool) { viewer.setGhost(tool, md === 'cut' ? 0xd64545 : md === 'intersect' ? 0xd6a13a : md === 'new' ? 0x3a7bd5 : 0x3c9d5d); tool.delete(); }
      } catch (e) { err = err || e.message; }
      if (d.type === 'extrude') {
        try {
          const { regs, idx } = chosenRegions(sk, prevRes.scope, f.regions);
          viewer.setRegions({ plane: sk.plane, regs, sel: new Set(idx) });
          if (f.kind !== 'revolve' && !f.through && idx.length) {
            let cx = 0, cy = 0; idx.forEach((i) => { cx += regs[i].seed[0]; cy += regs[i].seed[1]; }); cx /= idx.length; cy /= idx.length;
            const n = sk.plane.n.map((v) => (f.rev ? -v : v)), dv = N(f.dist, prevRes.scope, 10);
            viewer.setArrow({ origin: local2world(sk.plane, cx, cy), dir: n, value: f.sym ? dv / 2 : dv, step: 0.5, onDrag: (v) => { f.dist = f.sym ? v * 2 : v; const i = $('#dlg input[data-k="dist"]'); if (i) i.value = fmt(f.dist); previewSoon(); } });
          }
        } catch (e) { err = err || e.message; }
      } else if (d.type === 'pull') {
        const o = sk.plane.o, dv = N(f.dist, prevRes.scope, 5);
        viewer.setArrow({ origin: o, dir: sk.plane.n, value: dv, step: 0.5, onDrag: (v) => { f.dist = v; const i = $('#dlg input[data-k="dist"]'); if (i) i.value = fmt(v); previewSoon(); } });
      }
    }
    if (d.type === 'fillet') showEdgeSel();
    updateZoneCount();
    const el = $('#dlgErr'); if (el) { el.hidden = !err; el.textContent = err; }
    const ok = $('#dlg [data-d="ok"]'); if (ok) ok.disabled = !!(prevRes.status[f.id] && prevRes.status[f.id].ok === false);
  }
  function filletBase() {
    const d = dlg;
    if (!d.base) d.base = rebuild(draftDoc(), { stopBefore: d.f.id });
    return d.base;
  }
  function showEdgeSel() {
    const d = dlg, f = d.f, base = filletBase();
    const b = base.bodies.find((q) => q.id === f.body) || base.bodies[base.bodies.length - 1];
    if (!b) return;
    const groups = [];
    for (const e of f.edges) { const ch = edgeChainsForPick(b.solid, e); if (ch) groups.push({ segs: ch.pts, width: 5 }); }
    viewer.setEdgeSel(groups);
  }
  function closeDlg() {
    clearTimeout(prevTimer);
    if (dlg && dlg.type === 'scad') { clearTimeout(scadTimer); scadPending = false; clearInterval(scadTick); if (scadBusy()) scadStop(); }
    if (prevRes) prevRes.dispose();
    if (dlg && dlg.base) dlg.base.dispose();
    prevRes = null; dlg = null; mode = 'model';
    $('#dlg').hidden = true;
    viewer.setGhost(null); viewer.setRegions(null); viewer.setArrow(null); viewer.setEdgeSel(null);
  }
  function dlgCancel() { if (dlg && dlg.type === 'genpick') { $('#dlg').hidden = true; dlg = null; mode = 'model'; return; } closeDlg(); refresh(); }
  function dlgOK() {
    const d = dlg, f = d.f;
    if (d.type === 'scad' && (scadBusy() || scadPending)) { toast('Patientez : la pièce se recalcule…', 2200); return; }
    if (d.type === 'fillet' && !f.edges.length) { toast('Touchez au moins une arête'); return; }
    pushUndo();
    if (d.isNew) {
      if (d.type === 'extrude') f.name = counterName(f.kind === 'revolve' ? 'revolve' : 'extrude', f.kind === 'revolve' ? 'Révolution' : 'Extrusion');
      else if (d.type === 'hole') f.name = counterName('hole', 'Trou');
      else if (d.type === 'pull') f.name = counterName('pull', 'Tirer');
      else if (d.type === 'fillet') f.name = counterName(f.kind, f.kind === 'chamfer' ? 'Chanfrein' : 'Congé');
      else if (d.type === 'gen' || d.type === 'scad') {
        f.name = d.type === 'scad' ? counterName('scad', 'Script') : counterName('gen_' + f.kind, GENS[f.kind].label.replace(/\s*\(.*\)$/, ''));
        // placer à côté des pièces existantes
        const others = res.bodies.filter((b) => !b.hidden);
        if (others.length && prevRes) {
          const mine = prevRes.bodies.filter((b) => b.id.startsWith(f.id + '_'));
          if (mine.length) {
            const mx = Math.max(...others.map((b) => b.solid.boundingBox().max[0])), mn = Math.min(...mine.map((b) => b.solid.boundingBox().min[0]));
            f.at = [Math.round(mx + 10 - mn), 0, 0];
          }
        }
      }
      else f.name = counterName(d.type, { shell: 'Coque', mirror: 'Miroir', pattern: 'Réseau', move: 'Déplacement', loft: 'Lissage', sweep: 'Balayage', smooth: 'Arrondi global' }[d.type]);
      if (d.sk) { d.sk.name = f.name + ' (esquisse)'; doc.features.push(clone(d.sk)); }
      doc.features.push(clone(f));
    } else {
      if (d.sk) { const j = doc.features.findIndex((x) => x.id === d.sk.id); if (j >= 0) doc.features[j] = clone(d.sk); }
      const i = doc.features.findIndex((x) => x.id === f.id); f.name = doc.features[i].name; doc.features[i] = clone(f);
    }
    selId = f.id;
    const wasExtrude = d.type === 'extrude' && d.isNew && f.kind !== 'revolve';
    if (d.type === 'scad') LS.set('fabrica:scad-draft', '');
    closeDlg(); refresh((d.type === 'gen' || d.type === 'scad') && d.isNew ? { fit: true } : undefined);
    if (wasExtrude) {
      const sk = doc.features.find((x) => x.id === f.sketch), left = sk && leftoverRegions(sk);
      if (left && left.length) {
        setHint('Il reste ' + left.length + ' zone(s) non extrudée(s) dans « ' + sk.name + ' » (ex. un autre étage, une autre hauteur).', [['Extruder le reste', () => { setHint(''); openExtrude('extrude', null, sk.id); }], ['Non merci', () => setHint('')]]);
        clearTimeout(window.__lt); window.__lt = setTimeout(() => { if (mode === 'model') setHint(''); }, 12000);
      }
    }
  }

  // clics dans la vue pendant un dialogue
  function dialogPick(cx, cy) {
    const d = dlg, f = d.f;
    if (d.type === 'extrude') {
      const i = viewer.pickRegion(cx, cy);
      if (i < 0) return;
      const sk = doc.features.find((x) => x.id === f.sketch);
      const { regs, idx } = chosenRegions(sk, res.scope, f.regions);
      const set = new Set(idx);
      if (set.has(i)) set.delete(i); else set.add(i);
      f.regions = [...set].map((k) => selItem(regs[k]));
      preview();
      return;
    }
    if (d.type === 'fillet') {
      const e = viewer.pickEdge(cx, cy);
      if (!e) return;
      const base = filletBase(), b = base.bodies.find((q) => q.id === (f.body || e.body)) || base.bodies.find((q) => q.id === e.body);
      if (!b) return;
      if (!f.edges.length) f.body = e.body;
      // déjà choisie ? (même chaîne)
      const ch = edgeChainsForPick(b.solid, { p: e.p, d: e.d });
      const onChain = (s) => ch && ch.pts.some(([A, B]) => { const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1, t = Math.max(0, Math.min(1, ((s.p[0] - A[0]) * ab[0] + (s.p[1] - A[1]) * ab[1] + (s.p[2] - A[2]) * ab[2]) / L)); return Math.hypot(A[0] + ab[0] * t - s.p[0], A[1] + ab[1] * t - s.p[1], A[2] + ab[2] * t - s.p[2]) < 0.05; });
      const j = f.edges.findIndex(onChain);
      if (j >= 0) f.edges.splice(j, 1); else f.edges.push({ p: e.p.map((v) => +v.toFixed(4)), d: e.d.map((v) => +v.toFixed(5)) });
      renderDlg(); preview();
      return;
    }
    const hit = viewer.pick(cx, cy);
    if (!hit) return;
    const face = { p: hit.point.map((v) => +v.toFixed(4)), n: hit.normal.map((v) => +v.toFixed(6)) };
    if (d.type === 'shell') { if (!f.faces.length) f.body = hit.body; f.faces.push(face); renderDlg(); preview(); }
    else if (d.type === 'move') { f.face = face; f.body = f.body || hit.body; renderDlg(); preview(); }
    else if (d.type === 'mirror' && f.plane.face) { f.plane = { face: true, o: face.p, n: face.n }; renderDlg(); preview(); }
  }

  // ---------- menu contextuel (face / arête) ----------
  // ---------- pièce sélectionnée : barre d'actions, glisser, flèche de hauteur ----------
  const r2 = (v) => Math.round(v * 100) / 100;
  function applyBodySel() {
    if (selBody && !res.bodies.some((b) => b.id === selBody && !b.hidden)) selBody = null;
    if (!selBody) { rotMode = false; rotSnap = null; }
    viewer.selectBody(mode === 'model' ? selBody : null);
    renderBodyBar();
    if (mode === 'model' && selBody && rotMode) { viewer.setArrow(null); showRotGizmo(); }
    else { viewer.setRotGizmo(null); if (mode === 'model' && selBody) showZArrow(); else if (mode === 'model') viewer.setArrow(null); }
  }
  function selectBody(id) { selBody = id; applyBodySel(); }
  function renderBodyBar() {
    const el = $('#bodybar');
    if (!selBody || mode !== 'model') { el.hidden = true; return; }
    const b = res.bodies.find((q) => q.id === selBody);
    el.hidden = false;
    const B = (act, icon, label, title) => `<button class="tb" data-b="${act}" title="${title || label}">${ic(icon, 20)}<span>${label}</span></button>`;
    if (rotMode) {
      const changed = rotSnap && JSON.stringify(rotSnap) !== JSON.stringify(doc.features);
      const R = (r, i) => `<button class="tb rotb" data-b="${r.k}" style="--rc:${r.col}" title="+90° : ${r.what}">${ic(['rotx', 'roty', 'rot90'][i], 20)}<span>${r.btn}</span></button>`;
      el.innerHTML = `<div class="bb-name"><b><span class="dot" style="background:${b.color}"></span>${esc(b.name)}</b><small>Tirez un anneau (crans de 15°) ou +90° :</small></div><div class="bb-btns">`
        + ROT.map(R).join('') + B('lay', 'floor', 'Sur une face', 'Touchez la face qui doit aller sur le plateau')
        + `<button class="tb" data-b="rotreset" title="Revenir à la position d’avant la rotation"${changed ? '' : ' disabled'}>${ic('undo', 20)}<span>Départ</span></button>` + B('rotend', 'check', 'Terminé') + '</div>';
      $$('[data-b]', el).forEach((x) => x.addEventListener('click', () => bodyAction(x.dataset.b)));
      return;
    }
    el.innerHTML = `<div class="bb-name"><b><span class="dot" style="background:${b.color}"></span>${esc(b.name)}</b><small>Glissez la pièce · flèche bleue = hauteur</small></div><div class="bb-btns">`
      + B('copy', 'copy', 'Copier', 'Copier (Ctrl+C)') + B('paste', 'paste', 'Coller', 'Coller (Ctrl+V)') + B('rot', 'rot90', 'Pivoter', 'Faire pivoter / mettre debout') + B('floor', 'floor', 'Au sol', 'Poser sur le plateau') + B('center', 'target', 'Centrer', 'Placer au centre du plateau (origine), posée au sol')
      + B('join', 'merge', 'Fusionner', 'Fusionner avec une autre pièce') + B('cut', 'subtract', 'Soustraire', 'Retirer une autre pièce de celle-ci')
      + B('hide', 'eyeoff', 'Masquer') + B('del', 'trash', 'Supprimer', 'Supprimer la pièce (Suppr)') + B('x', 'close', '', 'Désélectionner') + '</div>';
    $$('[data-b]', el).forEach((x) => x.addEventListener('click', () => bodyAction(x.dataset.b)));
  }
  function bodyAction(a) {
    const id = selBody;
    if (!id && a !== 'paste') return;
    if (a === 'x') { selectBody(null); return; }
    if (a === 'copy') { clip = id; toast('Pièce copiée — Ctrl+V ou « Coller » pour la dupliquer', 2200); return; }
    if (a === 'paste') return pasteBody();
    if (a === 'rot') { rotMode = true; rotSnap = clone(doc.features); applyBodySel(); return; }
    if (a === 'rotend') { rotMode = false; rotSnap = null; setHint(''); applyBodySel(); return; }
    if (a === 'rotreset') {
      if (rotSnap && JSON.stringify(rotSnap) !== JSON.stringify(doc.features)) { pushUndo(); doc.features = clone(rotSnap); refresh(); toast('Pièce remise comme avant la rotation'); }
      return;
    }
    if (a === 'center') {
      const bb = viewer.bodyBounds(id);
      if (bb) commitMove(id, [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]);
      return;
    }
    if (a === 'rx' || a === 'ry' || a === 'rz') return commitRotate(id, { rx: 0, ry: 1, rz: 2 }[a], 90);
    if (a === 'lay') {
      mode = 'pick'; pickAction = 'layface'; hideFaceMenu(); viewer.setRotGizmo(null);
      setHint('Touchez la face de « ' + bodyName(id) + ' » qui doit reposer sur le plateau.', [['Annuler', exitPick]]);
      renderBodyBar();
      return;
    }
    if (a === 'floor') { const bb = viewer.bodyBounds(id); if (bb) commitMove(id, [0, 0, -bb.min[2]]); return; }
    if (a === 'hide') { pushUndo(); doc.bodies = doc.bodies || {}; (doc.bodies[id] = doc.bodies[id] || {}).hidden = true; selBody = null; refresh(); toast('Pièce masquée : réaffichez-la depuis le panneau (œil)'); return; }
    if (a === 'del') { pushUndo(); doc.features.push({ id: uid('x'), type: 'remove', name: counterName('remove', 'Suppression'), body: id }); selBody = null; refresh(); return; }
    if (a === 'join' || a === 'cut') {
      if (res.bodies.filter((b) => !b.hidden).length < 2) { toast('Il faut une deuxième pièce'); return; }
      mode = 'pick'; pickAction = 'combine:' + a; hideFaceMenu();
      setHint(a === 'join' ? 'Touchez la pièce à fusionner avec « ' + bodyName(id) + ' ».' : 'Touchez la pièce à retirer de « ' + bodyName(id) + ' » (elle disparaîtra).', [['Annuler', exitPick]]);
      renderBodyBar();
    }
  }
  function pasteBody() {
    if (!clip || !res.bodies.some((b) => b.id === clip)) { toast('Rien à coller : sélectionnez une pièce puis « Copier »'); return; }
    const bb = viewer.bodyBounds(clip) || { min: [0, 0, 0], max: [10, 0, 0] };
    pushUndo();
    const f = { id: uid('v'), type: 'move', name: counterName('copy', 'Copie'), body: clip, tx: r2(bb.max[0] - bb.min[0] + 5), ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, drop: false, copy: true };
    doc.features.push(f);
    selBody = f.id;
    refresh();
    toast('Copie collée : glissez-la où vous voulez', 2500);
  }
  function commitMove(id, d, extra = {}) {
    if (!extra.rz && d.every((v) => Math.abs(v) < 1e-4)) { applyBodySel(); return; }
    pushUndo();
    const last = doc.features[doc.features.length - 1];
    const num = (v) => (typeof v === 'number' ? v : NaN);
    if (!extra.rz && last && last.type === 'move' && last.body === id && !last.copy && !last.face && !last.drop && !num(last.rx) && !num(last.ry) && !num(last.rz) && [last.tx, last.ty, last.tz].every((v) => isFinite(num(v)))) {
      last.tx = r2(last.tx + d[0]); last.ty = r2(last.ty + d[1]); last.tz = r2(last.tz + d[2]);
    } else doc.features.push({ id: uid('v'), type: 'move', name: counterName('move', extra.rz ? 'Rotation' : 'Déplacement'), body: id, tx: r2(d[0]), ty: r2(d[1]), tz: r2(d[2]), rx: 0, ry: 0, rz: extra.rz || 0, drop: false, copy: false });
    refresh();
  }
  // rotation d'une pièce autour de son centre ; une pièce posée reste posée
  function commitRotate(id, axis, deg) {
    deg = ((deg % 360) + 360) % 360;
    if (!deg) { applyBodySel(); return; }
    const bb = viewer.bodyBounds(id), onPlate = !!bb && Math.abs(bb.min[2]) < 0.05;
    const key = ['rx', 'ry', 'rz'][axis], num = (v) => (typeof v === 'number' ? v : NaN);
    pushUndo();
    const last = doc.features[doc.features.length - 1];
    const others = ['rx', 'ry', 'rz'].filter((k) => k !== key);
    if (last && last.type === 'move' && last.body === id && !last.copy && !last.face && last.rot && others.every((k) => !num(last[k])) && isFinite(num(last[key])) && !!last.drop === onPlate && [last.tx, last.ty, last.tz].every((v) => !num(v))) {
      last[key] = (((num(last[key]) + deg) % 360) + 360) % 360;
      if (!last[key] && !last.drop) doc.features.pop();
    } else doc.features.push({ id: uid('v'), type: 'move', name: counterName('rotate', 'Rotation'), body: id, tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, [key]: deg, drop: onPlate, copy: false, rot: true });
    refresh();
  }
  function showRotGizmo() {
    const bb = viewer.bodyBounds(selBody);
    if (!bb) { viewer.setRotGizmo(null); return; }
    const c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2);
    const size = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
    const onPlate = Math.abs(bb.min[2]) < 0.05, id = selBody;
    viewer.setRotGizmo({
      center: c, radius: Math.max(5, Math.min(size * 0.48, viewer.sceneScale() * 0.42)), labels: ROT.map((r) => r.lab),
      onHover: (axis) => setHint(axis === null ? '' : 'Anneau ' + ROT[axis].name + ' : ' + ROT[axis].what + '.'),
      onDrag: (axis, deg) => { viewer.previewRotate(id, axis, deg, c, onPlate && axis !== 2); setHint(ROT[axis].btn + ' : ' + (deg > 0 ? '+' : '') + deg + '°'); },
      onEnd: (axis, deg) => { setHint(''); if (deg) commitRotate(id, axis, deg); else applyBodySel(); },
    });
  }
  function snapAxis(v, cands, tol) { let best = null; for (const c of cands) if (Math.abs(v - c) < tol && (best === null || Math.abs(v - c) < Math.abs(v - best))) best = c; return best; }
  function showZArrow() {
    const bb = viewer.bodyBounds(selBody);
    if (!bb) { viewer.setArrow(null); return; }
    const c = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
    zdrag = 0;
    // flèche à côté de la pièce (pour ne pas gêner le glisser de la pièce elle-même)
    const off = Math.max(4, viewer.sceneScale() * 0.05);
    viewer.setArrow({
      origin: [bb.max[0] + off, c[1], bb.max[2]], dir: [0, 0, 1], value: 0, step: 0.5, big: 1.5,
      onDrag: (v) => {
        // aimant : sol, dessus / dessous des autres pièces
        const cands = [0];
        for (const o of res.bodies) if (o.id !== selBody && !o.hidden) { const ob = viewer.bodyBounds(o.id); if (ob) cands.push(ob.max[2], ob.min[2]); }
        const hit = snapAxis(bb.min[2] + v, cands, 1.5);
        zdrag = hit === null ? v : hit - bb.min[2];
        viewer.setBodyOffset(selBody, [0, 0, zdrag]);
      },
      onEnd: () => commitMove(selBody, [0, 0, zdrag]),
    });
  }

  let faceHit = null;
  function hideFaceMenu() { $('#facemenu').hidden = true; faceHit = null; }
  function showMenu(x, y, items) {
    const m = $('#facemenu'), sr = $('#stage').getBoundingClientRect();
    m.hidden = false; m.innerHTML = '';
    for (const [icon, label, fn] of items) { const b = document.createElement('button'); b.className = 'btn sm'; b.innerHTML = ic(icon, 16) + '<span>' + label + '</span>'; b.onclick = () => { hideFaceMenu(); fn(); }; m.appendChild(b); }
    m.style.left = Math.max(110, Math.min(sr.width - 110, x - sr.left)) + 'px';
    m.style.top = Math.min(sr.height - 120, y - sr.top) + 'px';
  }

  // ---------- pointeur 3D ----------
  let down = null, ptrCount = 0;
  const gl = $('#gl');
  // glisser la pièce sélectionnée (prioritaire sur la rotation de la vue)
  gl.addEventListener('pointerdown', (e) => {
    if (mode !== 'model' || !selBody || (e.pointerType === 'mouse' && e.button !== 0) || bdrag) return;
    const h = viewer.hitBody(e.clientX, e.clientY);
    if (!h || h.body !== selBody) return;
    e.stopImmediatePropagation(); e.preventDefault();
    gl.setPointerCapture(e.pointerId);
    viewer.controls.enabled = false;
    hideFaceMenu();
    bdrag = { id: e.pointerId, z: h.point[2], start: h.point, bb: viewer.bodyBounds(selBody), d: [0, 0, 0], x: e.clientX, y: e.clientY, moved: false };
    viewer.setArrow(null);
  }, true);
  gl.addEventListener('pointermove', (e) => {
    if (!bdrag || e.pointerId !== bdrag.id) return;
    e.stopImmediatePropagation();
    if (Math.hypot(e.clientX - bdrag.x, e.clientY - bdrag.y) > 5) bdrag.moved = true;
    if (!bdrag.moved) return;
    const p = viewer.planeHit(e.clientX, e.clientY, bdrag.z);
    if (!p) return;
    let dx = p[0] - bdrag.start[0], dy = p[1] - bdrag.start[1];
    const bb = bdrag.bb, cx = (bb.min[0] + bb.max[0]) / 2 + dx, cy = (bb.min[1] + bb.max[1]) / 2 + dy;
    const ox = [], oy = [];
    for (const o of res.bodies) if (o.id !== selBody && !o.hidden) { const ob = viewer.bodyBounds(o.id); if (ob) { ox.push((ob.min[0] + ob.max[0]) / 2); oy.push((ob.min[1] + ob.max[1]) / 2); } }
    const sx = snapAxis(cx, ox, 1.5), sy = snapAxis(cy, oy, 1.5);
    dx = sx !== null ? sx - (bb.min[0] + bb.max[0]) / 2 : Math.round(dx * 2) / 2;
    dy = sy !== null ? sy - (bb.min[1] + bb.max[1]) / 2 : Math.round(dy * 2) / 2;
    bdrag.d = [dx, dy, 0];
    viewer.setBodyOffset(selBody, bdrag.d);
    setHint('Déplacement : X ' + fmt(dx, 1) + ' · Y ' + fmt(dy, 1) + ' mm' + (sx !== null || sy !== null ? ' — aligné sur une autre pièce' : ''));
  }, true);
  const endDrag = (e) => {
    if (!bdrag || e.pointerId !== bdrag.id) return;
    e.stopImmediatePropagation();
    const d = bdrag; bdrag = null;
    viewer.controls.enabled = true;
    setHint('');
    if (d.moved) commitMove(selBody, d.d);
    else { applyBodySel(); handleTap(e); }
  };
  gl.addEventListener('pointerup', endDrag, true);
  gl.addEventListener('pointercancel', endDrag, true);
  gl.addEventListener('pointerdown', (e) => { ptrCount++; down = ptrCount === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; closePops(); });
  gl.addEventListener('pointercancel', () => { ptrCount = Math.max(0, ptrCount - 1); down = null; });
  gl.addEventListener('pointerup', (e) => {
    ptrCount = Math.max(0, ptrCount - 1);
    const d = down; down = null;
    if (viewer.dragging || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7 || performance.now() - d.t > 700) return;
    if (mode === 'dialog') { dialogPick(e.clientX, e.clientY); return; }
    if (mode === 'pick' && pickAction === 'layface') {
      const hit = viewer.pick(e.clientX, e.clientY);
      if (!hit || hit.body !== selBody) { toast('Touchez une face de la pièce sélectionnée'); return; }
      const id = selBody;
      exitPick();
      pushUndo();
      doc.features.push({ id: uid('v'), type: 'move', name: counterName('rotate', 'Rotation'), body: id, tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, face: { n: hit.normal }, drop: true, copy: false });
      refresh();
      toast('Pièce posée sur cette face');
      return;
    }
    if (mode === 'pick' && pickAction && pickAction.startsWith('combine:')) {
      const h = viewer.hitBody(e.clientX, e.clientY);
      if (!h || h.body === selBody) { toast('Touchez une autre pièce'); return; }
      const m = pickAction.slice(8), target = selBody;
      exitPick();
      pushUndo();
      doc.features.push({ id: uid('k'), type: 'combine', name: counterName('combine', m === 'join' ? 'Fusion' : 'Soustraction'), target, tool: h.body, mode: m, keep: false });
      refresh();
      toast(m === 'join' ? 'Pièces fusionnées en une seule' : 'Pièce soustraite');
      return;
    }
    if (mode === 'pick') {
      if (pickAction === 'fillet' || pickAction === 'chamfer') { const ed = viewer.pickEdge(e.clientX, e.clientY); if (!ed) { toast('Touchez une arête de la pièce'); return; } const a = pickAction; exitPick(); openFillet(a, ed); return; }
      const hit = viewer.pick(e.clientX, e.clientY);
      if (!hit) { toast('Touchez une face de la pièce'); return; }
      const a = pickAction; exitPick();
      if (a === 'sketch') beginSketch(hit.plane, null, hit.body);
      else if (a === 'hole') openHole(hit);
      else if (a === 'pull') openPull(hit);
      else if (a === 'shell') openShell(hit);
      return;
    }
    if (mode !== 'model') return;
    handleTap(e);
  });
  function handleTap(e) {
    hideFaceMenu();
    const ed = viewer.pickEdge(e.clientX, e.clientY, 9);
    if (ed && ed.body !== selBody) { viewer.clearHighlight(); viewer.setEdgeSel(null); selectBody(ed.body); return; }
    if (ed && rotMode) return;
    if (ed) {
      viewer.clearHighlight();
      const b = res.bodies.find((q) => q.id === ed.body);
      const ch = b && edgeChainsForPick(b.solid, ed);
      viewer.setEdgeSel(ch ? [{ segs: ch.pts, width: 5 }] : null);
      showMenu(e.clientX, e.clientY, [['fillet3', 'Congé', () => { viewer.setEdgeSel(null); openFillet('fillet', ed); }], ['chamfer3', 'Chanfrein', () => { viewer.setEdgeSel(null); openFillet('chamfer', ed); }]]);
      return;
    }
    viewer.setEdgeSel(null);
    const hit = viewer.pick(e.clientX, e.clientY);
    if (!hit) { viewer.clearHighlight(); if (selBody) selectBody(null); return; }
    // 1er toucher : sélectionne la pièce ; toucher à nouveau une face : menu de la face
    if (selBody !== hit.body) { viewer.clearHighlight(); selectBody(hit.body); return; }
    if (rotMode) return;
    viewer.highlight(hit.tris, undefined, hit.body);
    faceHit = hit;
    showMenu(e.clientX, e.clientY, [['sketch', 'Esquisse ici', () => beginSketch(hit.plane, null, hit.body)], ['hole', 'Trou ici', () => openHole(hit)], ['pull', 'Tirer', () => openPull(hit)], ['shell', 'Coque', () => openShell(hit)]]);
  }
  gl.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    if (mode === 'pick' && (pickAction === 'fillet' || pickAction === 'chamfer')) { const ed = viewer.pickEdge(e.clientX, e.clientY); const b = ed && res.bodies.find((q) => q.id === ed.body); const ch = b && edgeChainsForPick(b.solid, ed); viewer.setEdgeSel(ch ? [{ segs: ch.pts, width: 4, opacity: 0.7 }] : null); }
    else if (mode === 'pick') { const hit = viewer.pick(e.clientX, e.clientY); if (hit) viewer.highlight(hit.tris, undefined, hit.body); else viewer.clearHighlight(); }
  });

  // ---------- export / fichiers ----------
  const safeName = () => (doc.name || 'piece').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'piece';
  function deliver(blob, filename) {
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: filename }).catch(() => {}); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const visibleBodies = () => res.bodies.filter((b) => !b.hidden);
  function exportSTL() {
    const vb = visibleBodies();
    if (!vb.length) { toast('Rien à exporter : ajoutez d’abord de la matière.'); return; }
    deliver(new Blob([toSTL(vb.map((b) => b.solid), doc.name)], { type: 'model/stl' }), safeName() + '.stl');
    toast(vb.length > 1 ? 'STL exporté (pièces fusionnées). Préférez le 3MF pour des pièces séparées.' : 'STL exporté. Ouvrez-le dans OrcaSlicer.');
  }
  function export3MF() {
    const vb = visibleBodies();
    if (!vb.length) { toast('Rien à exporter : ajoutez d’abord de la matière.'); return; }
    const z = to3MF(vb.map((b) => ({ name: b.name, solid: b.solid, color: b.color })), { arrange: doc.arrange !== false, plate: doc.plate, title: doc.name });
    deliver(new Blob([z], { type: 'model/3mf' }), safeName() + '.3mf');
    toast(vb.length + ' pièce(s) exportée(s) en 3MF. Ouvrez le fichier dans OrcaSlicer.');
  }
  function saveProject() { deliver(new Blob([JSON.stringify(doc)], { type: 'application/json' }), safeName() + '.fabrica.json'); }
  function normalize(d) {
    const n = Object.assign(newDoc(), d);
    n.plate = n.plate || { w: 230, d: 230 }; n.bodies = n.bodies || {};
    n.counters = Object.assign({ sketch: 0, extrude: 0, revolve: 0 }, n.counters);
    return n;
  }
  function loadProject(text) {
    try { const d = JSON.parse(text); if (!d || !Array.isArray(d.features)) throw new Error('Fichier non reconnu'); pushUndo(); doc = normalize(d); selId = null; welcomeOff = true; refresh({ fit: true }); }
    catch (e) { toast('Impossible d’ouvrir ce fichier : ' + e.message); }
  }
  function newProject() { if (doc.features.length && !confirm('Commencer un nouveau projet ? (le projet actuel reste récupérable avec « Annuler »)')) return; pushUndo(); doc = newDoc(); selId = null; welcomeOff = false; refresh({ fit: true }); }
  function loadExample() { pushUndo(); doc = exampleDoc(); selId = null; welcomeOff = true; refresh({ fit: true }); }

  // ---------- menus, thème ----------
  function menu() {
    closePops();
    const items = [['file', 'Nouveau projet', newProject], ['folder', 'Ouvrir un projet…', () => $('#fileProj').click()], ['file', 'Enregistrer le projet', saveProject], ['download', 'Exporter en 3MF', export3MF], ['download', 'Exporter en STL', exportSTL], ['cube', 'Charger l’exemple', loadExample], ['info', 'Aide', showHelp]];
    const pop = document.createElement('div'); pop.className = 'pop'; pop.style.cssText = 'position:fixed;top:52px;right:10px;';
    items.forEach(([icon, label, fn]) => { const b = document.createElement('button'); b.innerHTML = ic(icon, 18) + '<span>' + label + '</span>'; b.onclick = () => { closePops(); fn(); }; pop.appendChild(b); });
    document.body.appendChild(pop);
  }
  function showHelp() { welcomeOff = false; $('#welcome').hidden = false; $('#welcome').dataset.forced = '1'; }
  function applyTheme() {
    const pref = LS.get('fabrica:theme') || 'light';
    const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name=theme-color]').content = dark ? '#241d18' : '#fbf8f1';
    viewer.setTheme(dark);
    if (res) viewer.setBodies(res.bodies);
    const b = $('#bTheme');
    b.innerHTML = ic(pref === 'auto' ? 'auto' : dark ? 'moon' : 'sun');
    b.title = 'Thème : ' + (pref === 'auto' ? 'automatique' : dark ? 'sombre' : 'clair') + ' — cliquer pour changer';
    setTimeout(() => sketcher && sketcher.refreshColors(), 30);
  }
  function cycleTheme() { const pref = LS.get('fabrica:theme') || 'light', next = { light: 'dark', dark: 'auto', auto: 'light' }[pref]; LS.set('fabrica:theme', next); applyTheme(); toast('Thème : ' + { light: 'clair', dark: 'sombre', auto: 'automatique' }[next], 1800); }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (LS.get('fabrica:theme') === 'auto') applyTheme(); });

  const sketcher = new Sketcher($('#sk'), { scope: () => (res ? res.scope : {}), uid, toast, onFinish: onSketchFinish });

  // ---------- liaisons ----------
  $('#tools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const t = b.dataset.t;
    if (mode === 'pick') exitPick();
    if (mode !== 'model') { toast('Terminez d’abord l’opération en cours'); return; }
    if (t === 'sketch') enterPick('sketch');
    else if (t === 'extrude') openExtrude('extrude');
    else if (t === 'revolve') openExtrude('revolve');
    else if (['hole', 'pull', 'fillet', 'chamfer', 'shell'].includes(t)) enterPick(t);
    else if (t === 'mirror') openMirror();
    else if (t === 'pattern') openPattern();
    else if (t === 'move') openMove();
    else if (t === 'gen') openGenPicker();
    else if (t === 'import') $('#fileMesh').click();
    else if (t === 'scad') openScad();
    else if (t === 'loft') openLoft();
    else if (t === 'sweep') openSweep();
    else if (t === 'smooth') openSmooth();
  });
  $('#views').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; if (b.dataset.v === 'fit') viewer.fit(); else viewer.setView(b.dataset.v); });
  $('#timeline').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { e.stopPropagation(); if (mode === 'model') featPop(c.dataset.id, c); } });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop') && !e.target.closest('.chip') && !e.target.closest('#bMenu')) closePops(); });
  $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bTheme').onclick = cycleTheme; $('#bMenu').onclick = (e) => { e.stopPropagation(); menu(); };
  $('#bSide').onclick = () => { if (matchMedia('(max-width: 820px)').matches) document.body.classList.toggle('sidemobile'); else { document.body.classList.toggle('noside'); setTimeout(() => viewer.resize(), 30); } };
  $('#docName').addEventListener('change', (e) => { pushUndo(); doc.name = e.target.value.trim() || 'Sans titre'; refresh(); });
  $('#fileMesh').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; });
  $('#fileProj').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) f.text().then(loadProject); e.target.value = ''; });
  $('#wStart').onclick = () => { $('#welcome').dataset.forced = ''; welcomeOff = true; $('#welcome').hidden = true; enterPick('sketch'); };
  $('#wEx').onclick = () => { $('#welcome').dataset.forced = ''; loadExample(); };
  $('#wClose').onclick = () => { $('#welcome').dataset.forced = ''; welcomeOff = true; $('#welcome').hidden = true; };
  window.addEventListener('keydown', (e) => {
    if (mode === 'sketch') return;
    const typing = /^(input|textarea|select)$/i.test(e.target.tagName);
    if ((e.ctrlKey || e.metaKey) && !typing) {
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (e.key.toLowerCase() === 'c' && mode === 'model' && selBody) { e.preventDefault(); bodyAction('copy'); }
      else if (e.key.toLowerCase() === 'v' && mode === 'model') { e.preventDefault(); pasteBody(); }
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && mode === 'model' && selBody) { e.preventDefault(); bodyAction('del'); }
    if (e.key === 'Escape' && mode === 'dialog' && /^textarea$/i.test(e.target.tagName)) { e.target.blur(); return; }
    if (e.key === 'Escape') { if (mode === 'pick') exitPick(); else if (mode === 'dialog') dlgCancel(); else if (rotMode) { rotMode = false; rotSnap = null; setHint(''); applyBodySel(); } else { closePops(); hideFaceMenu(); viewer.clearHighlight(); viewer.setEdgeSel(null); selectBody(null); } }
    if (e.key === 'Enter' && mode === 'dialog' && dlg && dlg.type === 'scad' && e.target.closest && e.target.closest('#scadParams')) { e.preventDefault(); scadGenerate(false); return; }
    if (e.key === 'Enter' && mode === 'dialog' && !/^(select|textarea)$/i.test(e.target.tagName)) { const ok = $('#dlg [data-d="ok"]'); if (ok && !ok.disabled) { setTimeout(dlgOK, 120); } }
  });

  // ---------- démarrage ----------
  const saved = LS.get('fabrica:doc');
  if (saved) { try { const d = JSON.parse(saved); if (d && Array.isArray(d.features)) { doc = normalize(d); if (doc.features.length) welcomeOff = true; } } catch (e) { /* */ } }
  if (matchMedia('(max-width: 820px)').matches) document.body.classList.add('noside');
  applyTheme();
  refresh({ fit: true });
  document.body.dataset.ready = '1';
  window.__fabrica = {
    get doc() { return doc; }, get res() { return res; }, get mode() { return mode; }, get dlg() { return dlg; }, viewer, sketcher, refresh, loadExample, undo, redo, export3MF, exportSTL,
    setDoc(d) { doc = normalize(d); refresh({ fit: true }); }, preview: () => preview(), dlgOK: () => dlgOK(), setScadWorkerFactory, setScadEngine,
  };
}

main().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="position:fixed;inset:0;margin:0;padding:20px;background:#fff;color:#900;z-index:999;white-space:pre-wrap">Erreur au démarrage : ' + String((e && e.stack) || e).replace(/</g, '&lt;') + '</pre>'); });
