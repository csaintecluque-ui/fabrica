import { chromium } from './node_modules/playwright-core/index.mjs';
import fs from 'fs';
const full = fs.readFileSync('assets/seal-full.svg', 'utf8');
const inner = full.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const tile = (rx) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${rx}" fill="#1B1512"/><g transform="translate(7 7) scale(0.86)">${inner}</g></svg>`;
fs.writeFileSync('assets/icon-tile.svg', tile(22));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [name, size, rx] of [['apple-180', 180, 0], ['icon-192', 192, 22], ['icon-512', 512, 22]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<body style="margin:0;background:transparent">${tile(rx).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  await p.screenshot({ path: `assets/${name}.png`, omitBackground: true });
  await p.close();
}
await b.close();
console.log('icons ok');
