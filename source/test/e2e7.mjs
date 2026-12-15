import { chromium, devices } from '../node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
const ctx = await b.newContext({ ...devices['iPhone 13'], hasTouch: true });
const p = await ctx.newPage();
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|ReadPixels/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('dialog', (d) => d.accept());
await p.goto('file:///home/claude/fabrica/dist/fabrica.html');
await p.waitForSelector('body[data-ready="1"]');
await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('body[data-ready="1"]');
const shot = (n) => p.screenshot({ path: `/tmp/m2-${n}.png` });
await p.tap('#wEx'); await p.waitForTimeout(500); await shot('1-example');
await p.tap('.chip >> nth=0'); await p.waitForTimeout(200); await p.tap('.pop >> text=Modifier'); await p.waitForTimeout(700);
await shot('2-sketch');
// toucher une cote
const lab = await p.evaluate(() => { const s = window.__fabrica.sketcher, r = s.cv.getBoundingClientRect(), l = s.labels.find((q) => q.kind === 'dim'); return [r.left + l.x, r.top + l.y]; });
await p.touchscreen.tap(...lab); await p.waitForTimeout(300);
await shot('3-dim');
await p.tap('[data-tab="constrain"]'); await p.waitForTimeout(200); await shot('4-constrain');
await p.tap('[data-tab="modify"]'); await p.waitForTimeout(200); await shot('5-modify');
await p.tap('[data-act="done"]'); await p.waitForTimeout(600);
// dialogue extrusion depuis le menu
await p.tap('.chip >> nth=1'); await p.waitForTimeout(200); await p.tap('.pop >> text=Modifier'); await p.waitForTimeout(600);
await shot('6-extrude');
await p.tap('#dlg [data-d="x"]'); await p.waitForTimeout(300);
// thème sombre
await p.tap('#bTheme'); await p.waitForTimeout(300); await shot('7-dark');
await p.tap('#bSide'); await p.waitForTimeout(400); await shot('8-side');
console.log('errors:', JSON.stringify(errs, null, 1));
await b.close();
