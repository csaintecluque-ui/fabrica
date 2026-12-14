// Texte vectoriel : contours de glyphes (polices libres embarquées, hors ligne)
import { parse } from 'opentype.js';
import sans from '@fontsource/roboto/files/roboto-latin-700-normal.woff';
import sansR from '@fontsource/roboto/files/roboto-latin-400-normal.woff';
import serif from '@fontsource/roboto-slab/files/roboto-slab-latin-700-normal.woff';
import mono from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff';
import stencil from '@fontsource/stardos-stencil/files/stardos-stencil-latin-700-normal.woff';

export const FONTS = {
  sans: { label: 'Sans gras', data: sans },
  sansr: { label: 'Sans normal', data: sansR },
  serif: { label: 'Serif gras', data: serif },
  mono: { label: 'Machine à écrire', data: mono },
  stencil: { label: 'Pochoir (lettres d’un seul tenant)', data: stencil },
};
const cache = {};
function font(k) {
  const f = FONTS[k] || FONTS.sans;
  if (!cache[k]) { const u8 = f.data; cache[k] = parse(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)); }
  return cache[k];
}

// Contours fermés du texte, en mm. size = hauteur des majuscules.
// Origine : ligne de base, à gauche (align=left), au centre ou à droite.
export function textContours(str, { size = 10, font: fk = 'sans', align = 'left', spacing = 1.2 } = {}) {
  const f = font(fk);
  const cap = (f.tables.os2 && f.tables.os2.sCapHeight) || f.unitsPerEm * 0.7;
  const em = (Math.max(0.1, size) * f.unitsPerEm) / cap;
  const lines = String(str ?? '').split('\n');
  const steps = Math.max(3, Math.min(14, Math.ceil(em / 1.5)));
  const out = [];
  lines.forEach((line, li) => {
    if (!line) return;
    const w = f.getAdvanceWidth(line, em);
    const x0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
    const y0 = -li * em * spacing;
    const path = f.getPath(line, x0, 0, em);
    let cur = null, px = 0, py = 0;
    const flush = () => {
      if (cur && cur.length >= 3) {
        const a = cur[0], b = cur[cur.length - 1];
        if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) cur.pop();
        if (cur.length >= 3) out.push(cur);
      }
      cur = null;
    };
    const P = (x, y) => [x, -y + y0];
    for (const c of path.commands) {
      if (c.type === 'M') { flush(); cur = [P(c.x, c.y)]; px = c.x; py = c.y; }
      else if (c.type === 'L') { cur.push(P(c.x, c.y)); px = c.x; py = c.y; }
      else if (c.type === 'Q') {
        for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; cur.push(P(u * u * px + 2 * u * t * c.x1 + t * t * c.x, u * u * py + 2 * u * t * c.y1 + t * t * c.y)); }
        px = c.x; py = c.y;
      } else if (c.type === 'C') {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          cur.push(P(u * u * u * px + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, u * u * u * py + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y));
        }
        px = c.x; py = c.y;
      } else if (c.type === 'Z') flush();
    }
    flush();
  });
  return out;
}
