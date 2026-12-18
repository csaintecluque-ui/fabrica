// Test du bouton Script avec le VRAI moteur OpenSCAD, servi en local (mêmes fichiers et empreintes qu'en ligne).
// Préparer : npm pack @kreijstal/openscad-wasm@2026.7.26-build.1 puis extraire, et donner le dossier dans SCAD_PKG.
// Lancer : node build.mjs && SCAD_PKG=/chemin/package node test/e2e-scad-real.mjs
import fs from 'fs';
import http from 'http';
import { chromium } from '../node_modules/playwright-core/index.mjs';
const here = new URL('.', import.meta.url).pathname;
const PKG = (process.env.SCAD_PKG || '').replace(/\/?$/, '/');
if (!fs.existsSync(PKG + 'openscad.wasm')) { console.error('SCAD_PKG : dossier du paquet @kreijstal/openscad-wasm introuvable'); process.exit(2); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
const reqs = [];
const server = http.createServer((q, r) => {
  reqs.push(q.url);
  const file = q.url === '/index.html' ? here + '../dist/fabrica.html' : q.url.startsWith('/real/') ? PKG + q.url.slice(6) : null;
  if (!file || !fs.existsSync(file)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': types[(q.url.match(/\.\w+$/) || [''])[0]] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  r.end(fs.readFileSync(file));
});
await new Promise((ok) => server.listen(8766, '127.0.0.1', ok));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [], errs = [];
const check = (n, ok, x = '') => results.push((ok ? 'OK   ' : 'FAIL ') + n + (x ? ' — ' + x : ''));
async function page(vp, mobile, theme) {
  const p = await (await b.newContext({ viewport: vp, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: mobile ? 2 : 1 })).newPage();
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto('http://127.0.0.1:8766/index.html'); await p.waitForSelector('body[data-ready="1"]');
  await p.evaluate((t) => { localStorage.clear(); if (t) localStorage.setItem('fabrica:theme', t); }, theme); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
  if (await p.isVisible('#wClose')) await p.click('#wClose');
  await p.evaluate(() => window.__fabrica.setScadEngine({ base: 'http://127.0.0.1:8766/real/', cache: 'fabrica-openscad-test-reel' }));
  return p;
}
const p = await page({ width: 1280, height: 860 });
const F = (fn, a) => p.evaluate(fn, a);
const done = (t = 60000) => p.waitForFunction(() => { const d = window.__fabrica.dlg; return d && d.run && d.run.state !== 'busy'; }, null, { timeout: t });
const state = () => F(() => window.__fabrica.dlg.run.state);
const status = () => F(() => document.getElementById('scadStatus').textContent);
async function runCode(code) { await p.fill('[data-sc]', code); await p.click('[data-sa="run"]'); await p.waitForTimeout(100); await done(); }

// 1. exemple (premier usage : téléchargement + compilation)
await p.click('[data-t="scad"]');
const t0 = Date.now();
await p.click('[data-sa="example"]');
await done(120000);
const t1 = Date.now() - t0;
check('exemple généré par le vrai moteur', (await state()) === 'ok', (await status()).slice(0, 80) + ' — ' + t1 + ' ms');
const caps = await F(() => window.__fabrica.dlg.f.params.map((q) => q.caption + ' [' + q.min + ':' + (q.step ?? '') + ':' + q.max + ']').join(' | '));
check('réglages lus par OpenSCAD', (await F(() => window.__fabrica.dlg.f.params.length)) === 5 && caps.includes('Torsion sur toute la hauteur (degrés) [0:5:120]'), caps);
await p.screenshot({ path: '/tmp/reel-1-exemple.png' });
// 2. curseur
const before = await F(() => window.__fabrica.dlg.f.mesh.v.length);
await p.fill('#scadParams input[type=text][data-sp="largeur"]', '80');
await p.waitForTimeout(700); await done();
check('largeur 80 : recalcul', (await state()) === 'ok' && (await F(() => window.__fabrica.dlg.f.vals.largeur)) === 80);
await p.click('#dlg [data-d="ok"]'); await p.waitForTimeout(1000);
const vol = await F(() => { const x = window.__fabrica.res.bodies[0]; const bb = x.solid.boundingBox(); return { n: x.name, v: x.solid.volume(), s: bb.max.map((m, i) => +(m - bb.min[i]).toFixed(1)) }; });
check('pièce créée (pot hexagonal 80 mm entre plats)', vol.s[2] === 90 && vol.s[0] > 85 && vol.s[0] < 93 && vol.v > 20000, JSON.stringify(vol));
await p.screenshot({ path: '/tmp/reel-2-cree.png' });
// 3. réglages de tous types
await p.click('[data-t="scad"]');
await runCode(`// Boîte test
/* [Dimensions] */
// Largeur (mm)
largeur = 60; // [20:200]
profondeur = 40; // [20:1:200]
hauteur = 25;
paroi = 2; // [1:0.2:5]
/* [Style] */
style = "rond"; // [rond:Coins ronds, carre:Coins carrés]
nb = 3; // [1:Un, 2:Deux, 3:Trois]
trous = true;
taille = [10, 20];
/* [Hidden] */
$fn = 48;
difference() {
  cube([largeur, profondeur, hauteur]);
  translate([paroi, paroi, paroi]) cube([largeur - 2 * paroi, profondeur - 2 * paroi, hauteur]);
  if (trous) for (i = [1:nb]) translate([i * largeur / (nb + 1), profondeur / 2, -1]) cylinder(d = style == "rond" ? 5 : 8, h = paroi + 2);
}
`);
const kinds = await F(() => window.__fabrica.dlg.f.params.map((q) => q.name + ':' + q.type + (q.options ? '[' + q.options.map((o) => o[1]).join('/') + ']' : '')).join(' '));
check('types de réglages', kinds === 'largeur:number profondeur:number hauteur:number paroi:number style:string[Coins ronds/Coins carrés] nb:number[Un/Deux/Trois] trous:bool taille:vector', kinds);
await p.selectOption('#scadParams select[data-sp="style"]', 'carre');
await p.selectOption('#scadParams select[data-sp="nb"]', '1');
await p.waitForTimeout(700); await done();
const v1 = await F(() => { const r = window.__fabrica.dlg.run; return r.state + ' ' + r.tris; });
await p.uncheck('#scadParams input[type=checkbox][data-sp="trous"]');
await p.waitForTimeout(700); await done();
const v2 = await F(() => { const r = window.__fabrica.dlg.run; return r.state + ' ' + r.tris; });
check('liste, nombre à choix et case transmis à OpenSCAD', v1.startsWith('ok') && v2.startsWith('ok') && v1 !== v2, v1 + ' → ' + v2 + ' ' + JSON.stringify(await F(() => window.__fabrica.dlg.f.vals)));
await p.fill('#scadParams input[type=text][data-sp="taille"]', '5; 7,5');
await p.waitForTimeout(700); await done();
check('vecteur transmis', (await state()) === 'ok' && JSON.stringify(await F(() => window.__fabrica.dlg.f.vals.taille)) === '[5,7.5]');
// 4. texte (polices)
await runCode('// Plaque CSC\nlinear_extrude(2) text("CSC Fabrica", size = 10);\n');
check('texte avec polices', (await state()) === 'ok' && (await F(() => window.__fabrica.dlg.run.tris)) > 500, await status());
check('polices téléchargées', reqs.some((u) => u.includes('LiberationSans-Regular.ttf')));
// 5. erreurs réelles
await runCode('a = 1;\nb = 2;\ncube(10)\nsphere(3);\nfoo bar;\n');
check('erreur de syntaxe', (await state()) === 'error' && (await status()).includes('ligne 5'), (await status()).slice(0, 140));
await p.screenshot({ path: '/tmp/reel-3-erreur.png' });
await runCode('include <BOSL2/std.scad>\ncuboid([10, 10, 10]);\n');
check('bibliothèque absente', (await status()).includes('bibliothèque externe'), (await status()).slice(0, 120));
await runCode('square(10);\n');
check('forme 2D', (await status()).includes('forme 2D'));
await runCode('x = 3;\nassert(x > 5, "x trop petit");\ncube(x);\n');
check('assert', (await status()).includes('assert') && (await status()).includes('x trop petit'), (await status()).slice(0, 160));
await runCode('module roue() { cylinder(r = 5, h = 2); }\nroues();\n');
check('module inconnu', (await status()).includes('n’existe pas'), (await status()).slice(0, 120));
check('bruit du moteur masqué', !(await F(() => (window.__fabrica.dlg.run.log || []).join('\n'))).includes('localization'));
await p.click('#dlg [data-d="x"]');
// 6. projet rechargé : la pièce reste sans relancer le moteur
await p.reload(); await p.waitForSelector('body[data-ready="1"]');
check('pièce script conservée au rechargement', (await F(() => window.__fabrica.res.bodies.length)) === 1);
// 7. second usage dans le même navigateur : moteur repris du cache
await p.evaluate(() => window.__fabrica.setScadEngine({ base: 'http://127.0.0.1:8766/real/', cache: 'fabrica-openscad-test-reel' }));
reqs.length = 0;
await p.click('[data-t="scad"]'); await p.waitForTimeout(100); await done(); // le brouillon se relance tout seul
await p.fill('[data-sc]', '// Cube\ncote = 20; // [5:50]\ncube(cote);\n');
await p.click('[data-sa="run"]'); await p.waitForTimeout(100); await done();
check('moteur repris du cache', (await state()) === 'ok' && !reqs.some((u) => /openscad\.(wasm|js)/.test(u)), reqs.join(','));
await p.click('#dlg [data-d="x"]');
// 8. téléphone, thème sombre
const p2 = await page({ width: 390, height: 844 }, true, 'dark');
await p2.click('[data-t="scad"]');
await p2.click('[data-sa="example"]');
await p2.waitForFunction(() => window.__fabrica.dlg.run && window.__fabrica.dlg.run.state === 'ok', null, { timeout: 60000 });
check('téléphone : exemple généré', true);
await p2.screenshot({ path: '/tmp/reel-4-mobile-sombre.png' });
console.log(results.join('\n'));
console.log('ERREURS NAVIGATEUR:', errs.length ? errs.join('\n') : 'aucune');
await b.close(); server.close();
if (results.some((l) => l.startsWith('FAIL')) || errs.length) process.exitCode = 1;
