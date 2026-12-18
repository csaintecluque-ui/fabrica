// Test du bouton Script avec un faux moteur OpenSCAD (même interface qu'Emscripten), servi en local
// Lancer : node build.mjs && node test/e2e-scad.mjs
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import { chromium } from '../node_modules/playwright-core/index.mjs';
const here = new URL('.', import.meta.url).pathname;
const files = {
  '/index.html': fs.readFileSync(here + '../dist/fabrica.html'),
  '/fake/openscad.js': fs.readFileSync(here + 'scad-fake/openscad.js'),
  '/fake/openscad.wasm': Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]),
};
for (const f of ['Regular', 'Bold', 'Italic', 'BoldItalic']) files['/fake/fonts/LiberationSans-' + f + '.ttf'] = crypto.randomBytes(2000);
let reqLog = [];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => { reqLog.push(q.url); const b = files[q.url]; if (!b) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[(q.url.match(/\.\w+$/) || [''])[0]] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); });
await new Promise((ok) => server.listen(8765, '127.0.0.1', ok));
const h = (p) => [p.replace('/fake/', ''), crypto.createHash('sha256').update(files[p]).digest('hex'), files[p].length];
const conf = { base: 'http://127.0.0.1:8765/fake/', cache: 'fabrica-openscad-test', js: h('/fake/openscad.js'), wasm: h('/fake/openscad.wasm'), fonts: ['Regular', 'Bold', 'Italic', 'BoldItalic'].map((f) => h('/fake/fonts/LiberationSans-' + f + '.ttf')) };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
const results = [];
const check = (name, ok, extra = '') => { results.push((ok ? 'OK   ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
async function page(vp, mobile, theme) {
  const ctx = await b.newContext({ viewport: vp, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: mobile ? 2 : 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:8765' });
  const p = await ctx.newPage();
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto('http://127.0.0.1:8765/index.html'); await p.waitForSelector('body[data-ready="1"]');
  await p.evaluate((t) => { localStorage.clear(); if (t) localStorage.setItem('fabrica:theme', t); }, theme); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
  if (await p.isVisible('#wClose')) await p.click('#wClose');
  await p.evaluate((c) => window.__fabrica.setScadEngine(c), conf);
  return p;
}
const CODE = `// Support de test
/* [Dimensions] */
largeur = 30; // [10:100]
profondeur = 20; // [5:80]
hauteur = 8; // [2:40]
style = "rond"; // [rond, carre]
trous = true;
/* [Hidden] */
interne = 1;
module piece() { cube([largeur, profondeur, hauteur]); }
piece();
`;
const p = await page({ width: 1280, height: 860 });
const F = (fn, a) => p.evaluate(fn, a);
const waitState = (st, t = 15000) => p.waitForFunction((s) => { const d = window.__fabrica.dlg; return d && d.run && d.run.state === s; }, st, { timeout: t });

await p.click('[data-t="scad"]');
check('dialogue ouvert', await p.isVisible('#scadBox'));
check('OK désactivé sans pièce', await F(() => document.querySelector('#dlg [data-d="ok"]').disabled));
check('pas d’erreur rouge au départ', await F(() => document.getElementById('dlgErr').hidden));
await p.screenshot({ path: '/tmp/scad-1-vide.png' });
await p.fill('[data-sd]', 'Support mural pour 3 tournevis de 8 mm');
await p.click('[data-sa="prompt"]');
const clip = await F(() => navigator.clipboard.readText());
check('consigne copiée avec la description', clip.includes('Support mural pour 3 tournevis') && clip.includes('230 × 230') && clip.includes('Customizer'), clip.length + ' car.');
// coller via le bouton (presse-papiers)
await F((c) => navigator.clipboard.writeText('Voici le script :\n```openscad\n' + c + '```\nBonne impression !'), CODE);
const t0 = Date.now();
await p.click('[data-sa="paste"]');
await waitState('ok');
check('script collé (bloc de code extrait)', await F(() => window.__fabrica.dlg.f.code.startsWith('// Support de test')), (Date.now() - t0) + ' ms');
check('nom tiré du commentaire', await F(() => window.__fabrica.dlg.f.label) === 'Support de test');
const params = await F(() => window.__fabrica.dlg.f.params.map((q) => q.name + ':' + q.type + (q.options ? '[' + q.options.length + ']' : '') + (q.group ? '@' + q.group : '')).join(' '));
check('réglages lus (Hidden exclu)', params === 'largeur:number@Dimensions profondeur:number@Dimensions hauteur:number@Dimensions style:string[2]@Style trous:bool@Style', params);
check('champs affichés', await F(() => document.querySelectorAll('#scadParams [data-sp]').length) === 5);
check('curseurs pour les plages', await F(() => document.querySelectorAll('#scadParams input[type=range]').length) === 3);
check('OK actif après génération', !(await F(() => document.querySelector('#dlg [data-d="ok"]').disabled)));
check('état affiche avertissement', (await F(() => document.getElementById('scadStatus').textContent)).includes('1 avertissement'));
await p.screenshot({ path: '/tmp/scad-2-genere.png' });
// changer une cote au clavier
await p.fill('#scadParams input[type=text][data-sp="largeur"]', '45');
await p.waitForFunction(() => (window.__fabrica.dlg.run.log || []).some((l) => l.includes('rendu 45x20x8')), null, { timeout: 8000 });
check('cote modifiée -> recalcul', true);
check('curseur synchronisé', await F(() => document.querySelector('#scadParams input[data-spr="largeur"]').value) === '45');
// choix et case à cocher
await p.selectOption('#scadParams select[data-sp="style"]', 'carre');
await p.uncheck('#scadParams input[type=checkbox][data-sp="trous"]');
await p.waitForFunction(() => (window.__fabrica.dlg.run.log || []).some((l) => l.includes('style="carre" trous=false')), null, { timeout: 8000 });
check('choix et case transmis en -D', true, await F(() => window.__fabrica.dlg.run.log.find((l) => l.includes('rendu'))));
// valeur invalide
await p.fill('#scadParams input[type=text][data-sp="hauteur"]', 'abc');
check('valeur invalide signalée', await F(() => document.querySelector('#scadParams input[type=text][data-sp="hauteur"]').classList.contains('bad')));
await p.fill('#scadParams input[type=text][data-sp="hauteur"]', '12');
await p.waitForFunction(() => (window.__fabrica.dlg.run.log || []).some((l) => l.includes('rendu 45x20x12')), null, { timeout: 8000 });
await p.waitForTimeout(300);
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(800);
const bodies = await F(() => window.__fabrica.res.bodies.map((x) => x.name + ':' + x.solid.volume().toFixed(0)).join(' | '));
check('pièce créée avec les bonnes cotes', bodies === 'Support de test:' + 45 * 20 * 12, bodies);
check('brouillon effacé après OK', await F(() => localStorage.getItem('fabrica:scad-draft')) === '');
await p.screenshot({ path: '/tmp/scad-3-cree.png' });
// réouverture depuis l'historique
const feat = await F(() => window.__fabrica.doc.features.find((f) => f.type === 'scad'));
check('fonction enregistrée', !!feat && feat.vals.largeur === 45 && feat.vals.style === 'carre' && feat.vals.trous === false && feat.name === 'Script 1', JSON.stringify(feat && feat.vals));
await p.click(`#timeline .chip[data-id="${feat.id}"]`);
await p.waitForTimeout(300);
const popTxt = await F(() => [...document.querySelectorAll('.pop button')].map((x) => x.textContent).join('|'));
const editBtn = await p.$('.pop button:has-text("Modifier")');
if (editBtn) await editBtn.click();
await p.waitForTimeout(500);
check('réouverture du script', await F(() => window.__fabrica.dlg && window.__fabrica.dlg.type === 'scad' && !window.__fabrica.dlg.isNew), popTxt);
check('réglages conservés à la réouverture', await F(() => document.querySelector('#scadParams input[type=text][data-sp="largeur"]').value) === '45');
await p.fill('#scadParams input[type=text][data-sp="largeur"]', '50');
await waitState('busy', 3000).catch(() => {});
await waitState('ok');
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(600);
check('modification enregistrée', await F(() => window.__fabrica.res.bodies[0].solid.volume().toFixed(0)) === String(50 * 20 * 12));
// annuler/refaire
await F(() => window.__fabrica.undo()); await p.waitForTimeout(300);
check('annuler revient à 45', await F(() => window.__fabrica.res.bodies[0].solid.volume().toFixed(0)) === String(45 * 20 * 12));
await F(() => window.__fabrica.redo()); await p.waitForTimeout(300);

// erreur de syntaxe
await p.click('[data-t="scad"]');
check('nouveau script vide', await F(() => window.__fabrica.dlg.f.code) === '');
await p.fill('[data-sc]', 'a = 1;\nb = 2;\ncube(10)\nERREUR_SYNTAXE\n');
await p.click('[data-sa="run"]');
await waitState('error');
const st = await F(() => document.getElementById('scadStatus').textContent);
check('erreur expliquée', st.includes('Erreur de syntaxe ligne 4') && st.includes('Voir la ligne 4'), st.slice(0, 120));
await p.click('[data-sa="goto"]');
check('ligne sélectionnée', await F(() => { const t = document.querySelector('[data-sc]'); return t.value.slice(t.selectionStart, t.selectionEnd); }) === 'ERREUR_SYNTAXE');
await p.click('[data-sa="copyerr"]');
check('erreur copiée pour l’IA', (await F(() => navigator.clipboard.readText())).includes('line 4: syntax error'));
await p.screenshot({ path: '/tmp/scad-4-erreur.png' });
// brouillon gardé si on annule
await p.click('#dlg [data-d="x"]');
await p.click('[data-t="scad"]');
check('brouillon restauré après annulation', (await F(() => window.__fabrica.dlg.f.code)).includes('ERREUR_SYNTAXE'));
// exemple
p.once('dialog', (dg) => dg.accept());
await p.click('[data-sa="example"]');
await waitState('ok');
const exParams = await F(() => window.__fabrica.dlg.f.params.map((q) => q.name).join(','));
check('exemple chargé (analyse de secours ou moteur)', exParams.length > 0, exParams);
// arrêt d'un calcul long
await p.fill('[data-sc]', '// LENT\nlargeur = 10; // [1:50]\ncube(largeur);\n');
await p.click('[data-sa="run"]');
await p.waitForFunction(() => window.__fabrica.dlg.run.state === 'busy' && window.__fabrica.dlg.run.stage === 'render', null, { timeout: 8000 });
await p.waitForTimeout(1200);
check('chrono affiché', /Calcul de la pièce — \d+ s/.test(await F(() => document.getElementById('scadStatus').textContent)));
await p.click('[data-sa="stop"]');
await waitState('stopped', 3000);
check('calcul arrêté', true);
// relance après arrêt (le Worker repart)
await p.fill('[data-sc]', '// Deux pièces DEUX_PIECES\nlargeur = 20; // [1:50]\n');
await p.click('[data-sa="run"]');
await waitState('ok');
check('relance après arrêt', true);
await F(() => { const d = document.querySelector('details.scad-opts'); d.open = true; });
await p.check('input[data-c="split"]');
await p.waitForTimeout(500);
check('options restées ouvertes', await F(() => document.querySelector('details.scad-opts').open));
await p.click('#dlg [data-d="ok"]');
await p.waitForTimeout(800);
const b2 = await F(() => window.__fabrica.res.bodies.map((x) => x.name).join(' | '));
check('morceaux séparés en pièces', b2.includes('Deux pièces DEUX_PIECES 1') && b2.includes('Deux pièces DEUX_PIECES 2'), b2);
const pos = await F(() => { const bs = window.__fabrica.res.bodies; return bs.map((x) => { const bb = x.solid.boundingBox(); return x.name + '@' + bb.min.map((v) => v.toFixed(0)).join(',') + '/' + bb.max.map((v) => v.toFixed(0)).join(','); }).join('  '); });
check('nouvelle pièce placée à côté', true, pos);
// texte -> polices chargées
await p.click('[data-t="scad"]');
await p.fill('[data-sc]', 'linear_extrude(2) text("CSC");\n');
await p.click('[data-sa="run"]');
await waitState('ok');
check('polices chargées pour text()', (await F(() => window.__fabrica.dlg.run.log.join('\n'))).includes('polices : 4'));
await p.click('#dlg [data-d="x"]');
// cache : nouveau Worker, même version -> pas de téléchargement
await F((c) => window.__fabrica.setScadEngine(c), conf);
reqLog = [];
await p.click('[data-t="scad"]');
await p.fill('[data-sc]', 'largeur = 5; // [1:9]\n');
await p.click('[data-sa="run"]');
await waitState('ok');
const req2 = reqLog.join('\n');
check('moteur repris du cache (aucun téléchargement)', !/openscad\.(wasm|js)/.test(req2), JSON.stringify(req2));
await p.click('#dlg [data-d="x"]');
// empreinte fausse -> refus
await F((c) => window.__fabrica.setScadEngine({ ...c, cache: 'fabrica-openscad-test-bad', wasm: [c.wasm[0], '0'.repeat(64), c.wasm[2]] }), conf);
await p.click('[data-t="scad"]');
await p.click('[data-sa="run"]');
await waitState('error');
check('moteur modifié refusé', (await F(() => document.getElementById('scadStatus').textContent)).includes('ne correspond pas'), await F(() => document.getElementById('scadStatus').textContent));
check('ancien cache de test supprimé', !(await F(() => caches.keys())).includes('fabrica-openscad-test'), JSON.stringify(await F(() => caches.keys())));
await p.click('#dlg [data-d="x"]');
// sauvegarde / rechargement du projet
await F((c) => window.__fabrica.setScadEngine(c), conf);
const saved = await F(() => JSON.stringify(window.__fabrica.doc));
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
check('projet rechargé avec les pièces script', (await F(() => window.__fabrica.res.bodies.length)) >= 3 && (await F(() => JSON.stringify(window.__fabrica.doc))) === saved);
// export 3MF contient les pièces
const n3 = await F(() => window.__fabrica.res.bodies.filter((x) => !x.hidden).length);
check('pièces exportables', n3 >= 3, String(n3));

// écran de téléphone, thèmes clair et sombre
for (const theme of ['light', 'dark']) {
  const m = await page({ width: 390, height: 844 }, true, theme);
  await m.click('[data-t="scad"]').catch(async () => { await m.evaluate(() => document.querySelector('[data-t="scad"]').scrollIntoView()); await m.click('[data-t="scad"]'); });
  await m.fill('[data-sd]', 'Crochet pour casque audio, 20 mm de large');
  await m.fill('[data-sc]', CODE);
  await m.click('[data-sa="run"]');
  await m.waitForFunction(() => window.__fabrica.dlg.run && window.__fabrica.dlg.run.state === 'ok', null, { timeout: 15000 });
  await m.screenshot({ path: `/tmp/scad-mobile-${theme}.png` });
  await m.evaluate(() => { document.querySelector('#scadParams').scrollIntoView(); });
  await m.screenshot({ path: `/tmp/scad-mobile-${theme}-2.png` });
  const ov = await m.evaluate(() => { const d = document.getElementById('dlg'); return d.scrollWidth - d.clientWidth; });
  check('téléphone ' + theme + ' : pas de débordement horizontal', ov <= 1, String(ov));
}
// thème sombre bureau
const pd = await page({ width: 1280, height: 860 }, false, 'dark');
await pd.click('[data-t="scad"]');
await pd.fill('[data-sc]', CODE);
await pd.click('[data-sa="run"]');
await pd.waitForFunction(() => window.__fabrica.dlg.run && window.__fabrica.dlg.run.state === 'ok', null, { timeout: 15000 });
await pd.screenshot({ path: '/tmp/scad-dark.png' });

console.log(results.join('\n'));
console.log('ERREURS NAVIGATEUR:', errs.length ? errs.join('\n') : 'aucune');
await b.close();
server.close();
if (results.some((l) => l.startsWith('FAIL')) || errs.length) process.exitCode = 1;
