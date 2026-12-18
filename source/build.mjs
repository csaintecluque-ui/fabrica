import * as esbuild from './node_modules/esbuild/lib/main.js';
import fs from 'fs';
const R = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const r = await esbuild.build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true, write: false, loader: { '.wasm': 'binary', '.woff': 'binary' }, external: ['node:module'], legalComments: 'none', logLevel: 'warning' });
let js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = R('src/style.css');
const small = R('assets/seal-small.svg').replace(/<\?xml[^>]*>/, '').trim();
const logo = small.replace('<svg ', '<svg class="logo" ');
const favicon = 'data:image/svg+xml,' + encodeURIComponent(small.replace(/\s+/g, ' '));
let apple = '';
try { apple = 'data:image/png;base64,' + fs.readFileSync(new URL('assets/apple-180.png', import.meta.url)).toString('base64'); } catch (e) { console.warn('apple-180.png absent'); }
const { ic } = await import('./src/icons.js');
let html = R('src/index.html');
const rep = { __CSS__: css, __LOGO__: logo, __FAVICON__: favicon, __APPLE_ICON__: apple };
for (const [k, v] of Object.entries({ UNDO: 'undo', REDO: 'redo', MENU: 'menu', PANEL: 'panel', SKETCH: 'sketch', EXTRUDE: 'extrude', REVOLVE: 'revolve', HOLE: 'hole', PULL: 'pull', FILLET3: 'fillet3', CHAMFER3: 'chamfer3', SHELL: 'shell', MIRROR3: 'mirror3', PATTERN: 'pattern', MOVE: 'move', MAGIC: 'magic', IMPORT: 'import', LOFT: 'loft', SWEEP: 'sweep', ROUNDALL: 'roundall', CODE: 'code' })) rep['__IC_' + k + '__'] = ic(v, 22);
for (const [k, v] of Object.entries(rep)) html = html.split(k).join(v);
html = html.replace('__JS__', () => js);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/fabrica.html', html);
console.log('fabrica.html', (html.length / 1024).toFixed(0), 'KB');

// ---- variante PWA (à héberger : GitHub Pages, domaine perso…) ----
fs.rmSync('dist/pwa', { recursive: true, force: true });
fs.mkdirSync('dist/pwa', { recursive: true });
const pwaHead = '<link rel="manifest" href="manifest.webmanifest">';
const pwaReg = '<script>if("serviceWorker"in navigator&&/^https?:$/.test(location.protocol)){addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){})})}</script>';
fs.writeFileSync('dist/pwa/index.html', html.replace('</head>', pwaHead + '</head>').replace('</body>', pwaReg + '</body>'));
fs.writeFileSync('dist/pwa/manifest.webmanifest', JSON.stringify({
  name: 'Fabrica', short_name: 'Fabrica', description: "CAO simple pour l'impression 3D", lang: 'fr',
  start_url: './', scope: './', display: 'standalone', orientation: 'any', background_color: '#fbf8f1', theme_color: '#fbf8f1',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, null, 2));
fs.writeFileSync('dist/pwa/sw.js', `const C = 'fabrica-v6';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// réseau d'abord (mises à jour automatiques), cache si hors ligne
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // autres sites (moteur OpenSCAD) : laissés au navigateur, Fabrica les garde dans son propre cache
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match('./index.html'))));
});
`);
for (const [from, to] of [['icon-192.png', 'icon-192.png'], ['icon-512.png', 'icon-512.png'], ['apple-180.png', 'apple-touch-icon.png']]) fs.copyFileSync('assets/' + from, 'dist/pwa/' + to);
console.log('pwa/ ok');
