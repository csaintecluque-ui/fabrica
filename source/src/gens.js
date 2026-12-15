// Assistants : pièces paramétriques prêtes à imprimer
import { M } from './kernel.js';
import { N } from './expr.js';
import { textContours, FONTS } from './sketch/text.js';

// ---------- outils ----------
function arena() {
  const list = [];
  const T = (o) => { if (o) list.push(o); return o; };
  const keep = (o) => { const i = list.indexOf(o); if (i >= 0) list.splice(i, 1); return o; };
  const free = () => { for (const o of list) { try { o.delete(); } catch (e) { /* */ } } list.length = 0; };
  return { T, keep, free };
}
const rrect = (T, w, h, r) => {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  if (r <= 0.01) return T(M.CrossSection.square([w, h], true));
  return T(T(M.CrossSection.square([w - 2 * r, h - 2 * r], true)).offset(r, 'Round', 2, 64));
};
const box = (T, x0, x1, y0, y1, z0, z1) => T(M.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]));
const cylZ = (T, r, h, z0 = 0, segs = 96, r2) => T(M.Manifold.cylinder(h, r, r2 ?? r, segs).translate([0, 0, z0]));
const hexCS = (T, s) => T(M.CrossSection.circle(s / Math.sqrt(3), 6));
const meshSolid = (verts, tris) => {
  let vol = 0;
  for (const [a, b, c] of tris) { const A = verts[a], B = verts[b], C = verts[c]; vol += A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]); }
  if (vol < 0) for (const t of tris) { const q = t[1]; t[1] = t[2]; t[2] = q; }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(verts.flat()), triVerts: Uint32Array.from(tris.flat()) });
  mesh.merge();
  return new M.Manifold(mesh);
};

const circ = (T, r, segs = 64) => T(M.CrossSection.circle(r, segs));
const poly = (T, pts) => T(M.CrossSection.nonZero([pts]));
const capsule = (T, a, b, r) => T(M.CrossSection.hull([T(circ(T, r, 32).translate(a)), T(circ(T, r, 32).translate(b))]));
const unionCS = (T, list) => T(M.CrossSection.union(list));
// cylindre (ou cône) de a vers b
function rod(T, a, b, r, segs = 64, r2) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
  const ay = (Math.atan2(Math.hypot(d[0], d[1]), d[2]) * 180) / Math.PI, az = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
  return T(T(T(M.Manifold.cylinder(L, r, r2 ?? r, segs)).rotate([0, ay, az])).translate(a));
}
// profil (x, y) extrudé sur l'épaisseur w le long de Z (pièce posée sur le côté, prête à imprimer)
const slabZ = (T, cs, w) => T(M.Manifold.extrude(cs, w));
// arrondit les angles rentrants (k) et sortants (k2) d'un contour
const soften = (T, cs, k, k2 = 0) => { let c = cs; if (k > 0) c = T(T(c.offset(k, 'Round', 2, 48)).offset(-k, 'Round', 2, 48)); if (k2 > 0) c = T(T(c.offset(-k2, 'Round', 2, 48)).offset(k2, 'Round', 2, 48)); return c; };
const textCS = (T, str, size, font) => {
  const cs = textContours(String(str).replace(/\s*\|\s*/g, '\n'), { size, font, align: 'center' });
  if (!cs.length) throw new Error('Texte vide');
  const c = T(M.CrossSection.nonZero(cs));
  const b = c.bounds();
  return T(c.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]));
};
const numList = (str) => String(str).split(/[;\s]+/).map((v) => parseFloat(v.replace(',', '.'))).filter((v) => v > 0 && isFinite(v));

// Paramètres par défaut et libellés (pour l'interface)
// champ : [clé, libellé, défaut, options | 'text', condition {k, in:[…]}, 'any' | 'zero' (valeurs nulles/négatives admises)]
export const GENS = {
  box: {
    label: 'Boîte à couvercle', icon: 'g_box', cat: 'store', desc: 'Emboîtable ou coulissant, coins arrondis',
    fields: [['L', 'Longueur (mm)', 80], ['W', 'Largeur (mm)', 50], ['H', 'Hauteur (mm)', 30], ['wall', 'Paroi (mm)', 2], ['floor', 'Fond (mm)', 2], ['r', 'Rayon des coins (mm)', 4],
      ['lid', 'Couvercle', 'snap', [['snap', 'Emboîtable'], ['slide', 'Coulissant'], ['none', 'Aucun']]], ['lidT', 'Épaisseur couvercle (mm)', 2], ['lip', 'Hauteur du rebord (mm)', 5], ['gap', 'Jeu (mm)', 0.2]],
  },
  screw: {
    label: 'Vis et écrou', icon: 'g_screw', cat: 'mech', desc: 'Filetage ISO M3 à M30, tête au choix',
    fields: [['d', 'Diamètre (M)', 8, [[3, 'M3'], [4, 'M4'], [5, 'M5'], [6, 'M6'], [8, 'M8'], [10, 'M10'], [12, 'M12'], [16, 'M16'], [20, 'M20'], [24, 'M24'], [30, 'M30']]], ['len', 'Longueur filetée (mm)', 20],
      ['head', 'Tête', 'hex', [['hex', 'Hexagonale'], ['cyl', 'Cylindrique (6 pans creux)'], ['none', 'Sans (tige filetée)']]], ['nut', 'Écrou', 'yes', [['yes', 'Avec écrou'], ['no', 'Sans écrou']]], ['gap', 'Jeu vis/écrou (mm)', 0.4], ['P', 'Pas (mm, vide = standard)', '']],
  },
  hinge: {
    label: 'Charnière (imprimée montée)', icon: 'g_hinge', cat: 'mech', desc: 'Sort de l’imprimante déjà articulée',
    fields: [['len', 'Longueur (mm)', 40], ['n', 'Nombre de nœuds (impair)', 5], ['D', 'Diamètre des nœuds (mm)', 8], ['w', 'Largeur d’une aile (mm)', 18], ['t', 'Épaisseur des ailes (mm)', 2], ['gap', 'Jeu (mm)', 0.35], ['holes', 'Trous par aile', 2], ['dh', 'Diamètre des trous (mm)', 3.5]],
  },
  gear: {
    label: 'Engrenage', icon: 'g_gear', cat: 'mech', desc: 'Denture en développante, avec pignon',
    fields: [['m', 'Module (taille des dents)', 2], ['z', 'Nombre de dents', 20], ['t', 'Épaisseur (mm)', 8], ['bore', 'Alésage (mm)', 5], ['z2', 'Pignon : dents (0 = aucun)', 0], ['pa', 'Angle de pression (°)', 20], ['gap', 'Jeu entre dents (mm)', 0.15]],
  },
  spacer: {
    label: 'Entretoise', icon: 'g_spacer', cat: 'fix', desc: 'Ronde ou hexagonale, en série',
    fields: [['od', 'Diamètre extérieur (mm)', 10], ['id', 'Diamètre du trou (mm)', 5.3], ['h', 'Hauteur (mm)', 10], ['shape', 'Forme', 'round', [['round', 'Ronde'], ['hex', 'Hexagonale']]], ['n', 'Quantité', 1]],
  },
  bracket: {
    label: 'Équerre', icon: 'g_bracket', cat: 'fix', desc: 'Avec renfort et trous de vis',
    fields: [['L1', 'Longueur à plat (mm)', 40], ['L2', 'Hauteur (mm)', 40], ['w', 'Largeur (mm)', 20], ['t', 'Épaisseur (mm)', 4], ['gusset', 'Renfort', 'yes', [['yes', 'Avec renfort'], ['no', 'Sans']]], ['holes', 'Trous par côté', 1], ['dh', 'Diamètre des trous (mm)', 4.5]],
  },
  bin: {
    label: 'Bac à compartiments', icon: 'g_bin', cat: 'store', desc: 'Organiseur à cases, empilable',
    fields: [['L', 'Longueur (mm)', 120], ['W', 'Largeur (mm)', 80], ['H', 'Hauteur (mm)', 40], ['nx', 'Cases en longueur', 3], ['ny', 'Cases en largeur', 2],
      ['div', 'Hauteur des séparations (%)', 100], ['wall', 'Paroi (mm)', 1.6], ['floor', 'Fond (mm)', 1.6], ['r', 'Rayon des coins (mm)', 4, null, null, 'zero'],
      ['stack', 'Empilable', 'yes', [['yes', 'Oui (pied emboîtable)'], ['no', 'Non']]], ['gap', 'Jeu d’empilage (mm)', 0.25, null, { k: 'stack', in: ['yes'] }, 'zero']],
  },
  drawer: {
    label: 'Tiroirs et caisson', icon: 'g_drawer', cat: 'store', desc: 'Petit meuble à tiroirs coulissants',
    fields: [['W', 'Largeur d’un tiroir (mm)', 80], ['D', 'Profondeur (mm)', 100], ['H', 'Hauteur d’un tiroir (mm)', 35], ['n', 'Nombre de tiroirs', 2],
      ['wall', 'Paroi (mm)', 1.6], ['gap', 'Jeu (mm)', 0.4, null, null, 'zero'], ['handle', 'Prise', 'pull', [['pull', 'Poignée'], ['notch', 'Encoche'], ['none', 'Aucune']]],
      ['orient', 'Caisson', 'print', [['print', 'Couché (prêt à imprimer)'], ['use', 'Debout (comme posé)']]]],
  },
  vase: {
    label: 'Vase / pot torsadé', icon: 'g_vase', cat: 'deco', desc: 'Rond, polygone, étoile ou fleur, avec torsion',
    fields: [['H', 'Hauteur (mm)', 120], ['R1', 'Rayon en bas (mm)', 35], ['R2', 'Rayon en haut (mm)', 45],
      ['shape', 'Forme', 'star', [['round', 'Ronde'], ['poly', 'Polygone'], ['star', 'Étoile'], ['flower', 'Fleur (vagues)']]], ['n', 'Côtés / branches', 8, null, { k: 'shape', in: ['poly', 'star', 'flower'] }],
      ['twist', 'Torsion (°)', 90, null, null, 'any'], ['wall', 'Paroi (mm, 0 = plein pour le mode vase)', 2, null, null, 'zero'], ['floor', 'Fond (mm)', 2, null, null, 'zero'], ['drain', 'Trou de drainage (mm, 0 = aucun)', 0, null, null, 'zero']],
  },
  sign: {
    label: 'Plaque / étiquette', icon: 'g_sign', cat: 'deco', desc: 'Texte en relief ou gravé, porte-clés',
    fields: [['text', 'Texte (| = retour à la ligne)', 'Fabrica', 'text'], ['size', 'Hauteur des lettres (mm)', 12],
      ['font', 'Police', 'sans', Object.entries(FONTS).map(([k, f]) => [k, f.label])],
      ['style', 'Style', 'raised', [['raised', 'Lettres en relief'], ['engraved', 'Lettres gravées'], ['cut', 'Lettres seules (sans plaque)']]],
      ['t', 'Épaisseur (mm)', 3], ['relief', 'Relief / gravure (mm)', 1.2, null, { k: 'style', in: ['raised', 'engraved'] }], ['margin', 'Marge (mm)', 5, null, { k: 'style', in: ['raised', 'engraved'] }],
      ['r', 'Rayon des coins (mm)', 3, null, { k: 'style', in: ['raised', 'engraved'] }, 'zero'],
      ['hole', 'Trous', 'left', [['none', 'Aucun'], ['left', 'Un à gauche (porte-clés)'], ['two', 'Deux (fixation)']], { k: 'style', in: ['raised', 'engraved'] }], ['dh', 'Diamètre des trous (mm)', 4, null, { k: 'hole', in: ['left', 'two'] }],
      ['color', 'Couleurs', 'one', [['one', 'Une seule pièce'], ['two', 'Texte séparé (2 couleurs)']], { k: 'style', in: ['raised'] }]],
  },
  stand: {
    label: 'Support téléphone / tablette', icon: 'g_stand', cat: 'deco', desc: 'Inclinaison réglable, passage de câble',
    fields: [['w', 'Largeur (mm)', 70], ['angle', 'Inclinaison (°)', 65], ['th', 'Épaisseur de l’appareil avec coque (mm)', 12], ['h', 'Hauteur du dossier (mm)', 90],
      ['lip', 'Hauteur du rebord avant (mm)', 12], ['t', 'Épaisseur (mm)', 5], ['cable', 'Passage de câble', 'yes', [['yes', 'Oui'], ['no', 'Non']]]],
  },
  honey: {
    label: 'Grille nid d’abeille', icon: 'g_honey', cat: 'deco', desc: 'Panneau ajouré léger et rigide',
    fields: [['shape', 'Forme', 'rect', [['rect', 'Rectangle'], ['round', 'Disque']]], ['L', 'Longueur / diamètre (mm)', 120], ['W', 'Largeur (mm)', 80, null, { k: 'shape', in: ['rect'] }],
      ['t', 'Épaisseur (mm)', 3], ['cell', 'Taille des alvéoles (mm)', 10], ['rib', 'Épaisseur des nervures (mm)', 1.6], ['border', 'Bordure (mm)', 5], ['r', 'Rayon des coins (mm)', 4, null, { k: 'shape', in: ['rect'] }, 'zero'],
      ['holes', 'Trous de fixation', 0, [[0, 'Aucun'], [4, '4 dans les coins']], { k: 'shape', in: ['rect'] }], ['dh', 'Diamètre des trous (mm)', 4, null, { k: 'holes', in: [4] }]],
  },
  hook: {
    label: 'Crochet mural', icon: 'g_hook', cat: 'fix', desc: 'À visser, trous fraisés',
    fields: [['w', 'Largeur (mm)', 20], ['h', 'Hauteur de la platine (mm)', 60], ['depth', 'Avancée du crochet (mm)', 30], ['tip', 'Hauteur du bec (mm)', 14], ['t', 'Épaisseur (mm)', 5],
      ['holes', 'Trous de vis', 2, [[0, 'Aucun'], [1, '1'], [2, '2']]], ['dh', 'Diamètre des vis (mm)', 4, null, { k: 'holes', in: [1, 2] }], ['cs', 'Tête fraisée', 'yes', [['yes', 'Oui'], ['no', 'Non']], { k: 'holes', in: [1, 2] }]],
  },
  clip: {
    label: 'Clip de câbles', icon: 'g_clip', cat: 'fix', desc: 'À visser, à coller ou pince de bureau',
    fields: [['dc', 'Diamètre du câble (mm)', 6], ['n', 'Nombre de câbles', 2], ['w', 'Largeur (mm)', 10], ['t', 'Épaisseur (mm)', 1.8], ['open', 'Ouverture (% du diamètre)', 75],
      ['mount', 'Fixation', 'screw', [['screw', 'Patte à visser'], ['flat', 'Base à coller'], ['desk', 'Pince de bureau']]], ['dh', 'Diamètre de la vis (mm)', 3.5, null, { k: 'mount', in: ['screw'] }],
      ['desk', 'Épaisseur du plateau (mm)', 20, null, { k: 'mount', in: ['desk'] }]],
  },
  knob: {
    label: 'Bouton / molette', icon: 'g_knob', cat: 'mech', desc: 'Moleté ou cannelé, axe en D ou écrou prisonnier',
    fields: [['D', 'Diamètre (mm)', 30], ['H', 'Hauteur (mm)', 15], ['grip', 'Prise', 'flutes', [['flutes', 'Cannelures'], ['knurl', 'Moletage fin'], ['smooth', 'Lisse'], ['wing', 'Papillon']]],
      ['n', 'Nombre de cannelures', 12, null, { k: 'grip', in: ['flutes'] }], ['shaft', 'Fixation', 'd', [['d', 'Axe en D'], ['round', 'Axe rond'], ['hex', 'Écrou prisonnier'], ['none', 'Aucune']]],
      ['ds', 'Diamètre de l’axe / de la vis (mm)', 6, null, { k: 'shaft', in: ['d', 'round', 'hex'] }], ['depth', 'Profondeur de l’axe (mm)', 10, null, { k: 'shaft', in: ['d', 'round', 'hex'] }],
      ['c', 'Chanfrein du dessus (mm)', 1.5, null, null, 'zero'], ['ptr', 'Repère sur le dessus', 'yes', [['yes', 'Oui'], ['no', 'Non']]]],
  },
  spring: {
    label: 'Ressort', icon: 'g_spring', cat: 'mech', desc: 'Hélicoïdal, extrémités meulées',
    fields: [['D', 'Diamètre extérieur (mm)', 20], ['d', 'Diamètre du fil (mm)', 2.4], ['L', 'Longueur libre (mm)', 40], ['turns', 'Spires actives', 6],
      ['ends', 'Extrémités', 'closed', [['closed', 'Fermées et meulées (posé à plat)'], ['open', 'Ouvertes']]]],
  },
  pipe: {
    label: 'Raccord de tuyaux', icon: 'g_pipe', cat: 'mech', desc: 'Manchon, réduction, coude, té, croix',
    fields: [['type', 'Type', 'tee', [['straight', 'Manchon droit'], ['reduc', 'Réduction'], ['elbow', 'Coude 90°'], ['tee', 'Té'], ['cross', 'Croix']]],
      ['fit', 'Montage', 'over', [['over', 'Le tuyau entre dans le raccord'], ['into', 'Le raccord entre dans le tuyau']]],
      ['d1', 'Diamètre du tuyau (mm)', 20], ['d2', 'Diamètre du 2e tuyau (mm)', 16, null, { k: 'type', in: ['reduc'] }],
      ['wall', 'Paroi (mm)', 2], ['L', 'Longueur d’emboîtement (mm)', 20], ['gap', 'Jeu (mm)', 0.2, null, null, 'zero'],
      ['barb', 'Crans (tuyau souple)', 'no', [['no', 'Non'], ['yes', 'Oui']], { k: 'fit', in: ['into'] }]],
  },
  dice: {
    label: 'Dé à jouer', icon: 'g_dice', cat: 'fun', desc: 'Points ou chiffres gravés, arêtes arrondies',
    fields: [['s', 'Taille (mm)', 16], ['round', 'Arrondi (%)', 55, null, null, 'zero'], ['style', 'Faces', 'pips', [['pips', 'Points'], ['num', 'Chiffres']]], ['depth', 'Profondeur de gravure (mm)', 0.9]],
  },
  tolerance: {
    label: 'Test de jeu (calibrage)', icon: 'g_tol', cat: 'fun', desc: 'Trouvez le bon « Jeu » pour votre imprimante',
    fields: [['d', 'Diamètre des tiges (mm)', 8], ['gaps', 'Jeux à tester (mm, séparés par ;)', '0,1 ; 0,2 ; 0,3 ; 0,4 ; 0,5', 'text'], ['h', 'Hauteur des tiges (mm)', 10], ['t', 'Épaisseur de la plaque (mm)', 4]],
    note: 'Imprimez, puis essayez chaque tige : le plus petit jeu qui rentre sans forcer est la valeur à mettre dans les champs « Jeu » des autres assistants.',
  },
};
export const GEN_CATS = [['store', 'Rangement'], ['fix', 'Fixation'], ['mech', 'Mécanique'], ['deco', 'Maison & déco'], ['fun', 'Jeux & réglages']];
export const genDefaults = (kind) => Object.fromEntries(GENS[kind].fields.map(([k, , v]) => [k, v]));
// le champ est-il utile avec ces valeurs ?
export const genFieldOn = (fld, p, fields) => {
  const c = fld[4];
  if (!c) return true;
  if (!c.in.some((v) => String(v) === String(p[c.k]))) return false;
  const parent = fields && fields.find((f) => f[0] === c.k);
  return !parent || genFieldOn(parent, p, fields);
};

// ---------- boîte ----------
function genBox(p, T, keep) {
  const L = p.L, W = p.W, H = p.H, w = p.wall, fl = p.floor, r = p.r, g = p.gap;
  if (w * 2 >= Math.min(L, W) || fl >= H) throw new Error('Paroi ou fond trop épais pour ces dimensions');
  const outer = T(M.Manifold.extrude(rrect(T, L, W, r), H));
  const cav = T(T(M.Manifold.extrude(rrect(T, L - 2 * w, W - 2 * w, Math.max(r - w, 0.5)), H)).translate([0, 0, fl]));
  let b = T(outer.subtract(cav));
  const out = [];
  if (p.lid === 'snap') {
    const plate = T(M.Manifold.extrude(rrect(T, L, W, r), p.lidT));
    const lo = rrect(T, L - 2 * w - 2 * g, W - 2 * w - 2 * g, Math.max(r - w - g, 0.5));
    const li = rrect(T, L - 4 * w - 2 * g, W - 4 * w - 2 * g, Math.max(r - 2 * w - g, 0.3));
    const lip = T(T(M.Manifold.extrude(T(lo.subtract(li)), p.lip)).translate([0, 0, p.lidT]));
    const lid = T(T(plate.add(lip)).translate([0, W + 10, 0]));
    out.push(['Boîte', keep(b)], ['Couvercle', keep(lid)]);
  } else if (p.lid === 'slide') {
    if (w < 1.6) throw new Error('Couvercle coulissant : paroi d’au moins 1,6 mm');
    const gr = w / 2, top = Math.min(1.2, w), lt = p.lidT;
    const z0 = H - top - lt - g, z1 = H - top;
    const yi = W / 2 - w + gr;
    b = T(b.subtract(box(T, -L / 2 - 1, L / 2 - w + gr, -yi, yi, z0, z1)));
    b = T(b.subtract(box(T, -L / 2 - 1, -L / 2 + w + 0.01, -yi, yi, z0, H + 1)));
    // couvercle : glisse dans les rainures, encoche pour le doigt
    let lid = box(T, -L / 2, L / 2 - w + gr - g, -(yi - g), yi - g, 0, lt);
    const notch = T(T(M.Manifold.cylinder(lt + 1, 6, 6, 48)).scale([1, 2.2, 1]).translate([-L / 2 + 8, 0, lt * 0.5]));
    lid = T(T(lid.subtract(notch)).translate([0, W + 10, 0]));
    out.push(['Boîte', keep(b)], ['Couvercle coulissant', keep(lid)]);
  } else out.push(['Boîte', keep(b)]);
  return out;
}

// ---------- filetage ISO ----------
const ISO = { 3: [0.5, 5.5, 2], 4: [0.7, 7, 2.8], 5: [0.8, 8, 3.5], 6: [1, 10, 4], 8: [1.25, 13, 5.3], 10: [1.5, 16, 6.4], 12: [1.75, 18, 7.5], 14: [2, 21, 8.8], 16: [2, 24, 10], 20: [2.5, 30, 12.5], 24: [3, 36, 15], 30: [3.5, 46, 18.7] };
function isoOf(d) { const k = Object.keys(ISO).map(Number).reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a)); const [P, s, k2] = ISO[k]; const f = d / k; return { P: k === d ? P : P * f, s: s * f, k: k2 * f }; }
// profil trapézoïdal : 0 = fond, 1 = sommet
const prof = (u) => (u < 0.25 ? 0 : u < 0.5625 ? (u - 0.25) / 0.3125 : u < 0.6875 ? 1 : 1 - (u - 0.6875) / 0.3125);
export function threadSolid(rMaj, P, z0, z1, depth) {
  const N = Math.max(48, Math.min(128, Math.round((2 * Math.PI * rMaj) / 0.3)));
  const nz = Math.max(2, Math.ceil(((z1 - z0) / P) * 20));
  const verts = [], tris = [];
  for (let k = 0; k <= nz; k++) {
    const z = z0 + ((z1 - z0) * k) / nz;
    for (let i = 0; i < N; i++) {
      const th = (2 * Math.PI * i) / N;
      let u = z / P - i / N; u -= Math.floor(u);
      const r = rMaj - depth * (1 - prof(u));
      verts.push([r * Math.cos(th), r * Math.sin(th), z]);
    }
  }
  const cb = verts.length; verts.push([0, 0, z0]);
  const ct = verts.length; verts.push([0, 0, z1]);
  for (let k = 0; k < nz; k++) for (let i = 0; i < N; i++) {
    const a = k * N + i, b = k * N + ((i + 1) % N), c = (k + 1) * N + ((i + 1) % N), d = (k + 1) * N + i;
    tris.push([a, b, c], [a, c, d]);
  }
  for (let i = 0; i < N; i++) { tris.push([cb, (i + 1) % N, i]); tris.push([ct, nz * N + i, nz * N + ((i + 1) % N)]); }
  return meshSolid(verts, tris);
}
function genScrew(p, T, keep) {
  const d = p.d, iso = isoOf(d), P = p.P > 0 ? p.P : iso.P, len = p.len, gap = p.gap;
  if (len <= P * 2) throw new Error('Longueur trop courte');
  const depth = 0.6134 * P;
  const out = [];
  const rs = d / 2 - gap / 4;
  const k = p.head === 'none' ? 0 : p.head === 'cyl' ? d : iso.k;
  // tige filetée avec pointe chanfreinée
  let rod = T(threadSolid(rs, P, 0, len, depth));
  const c = depth * 1.2, R = rs + 1;
  // gabarit : cône en pointe (et à la base pour une tige sans tête)
  const parts = [T(M.Manifold.cylinder(c, R, rs - depth, 96).translate([0, 0, len - c]))];
  if (p.head === 'none') { parts.push(T(M.Manifold.cylinder(c, rs - depth, R, 96))); parts.push(T(M.Manifold.cylinder(len - 2 * c + 0.02, R, R, 96).translate([0, 0, c - 0.01]))); }
  else parts.push(T(M.Manifold.cylinder(len - c + 0.51, R, R, 96).translate([0, 0, -0.5])));
  rod = T(rod.intersect(T(M.Manifold.union(parts))));
  rod = T(rod.translate([0, 0, k]));
  let screw = rod;
  if (p.head === 'hex') screw = T(rod.add(T(M.Manifold.extrude(hexCS(T, iso.s), k + 0.01))));
  else if (p.head === 'cyl') {
    const head = cylZ(T, d * 0.75, k + 0.01);
    const sock = T(T(M.Manifold.extrude(hexCS(T, d / 2 + 0.2), d * 0.5)).translate([0, 0, -0.01]));
    screw = T(rod.add(T(head.subtract(sock))));
  }
  const name = (p.head === 'none' ? 'Tige filetée M' : 'Vis M') + fmtN(d) + '×' + fmtN(len);
  out.push([name, keep(screw)]);
  if (p.nut !== 'no') {
    const m = 0.8 * d, rn = d / 2 + gap / 4;
    let nut = T(M.Manifold.extrude(hexCS(T, iso.s), m));
    const tool = T(threadSolid(rn, P, -P, m + P, depth));
    // filet intérieur : on retire aussi le cœur (diamètre mineur)
    const core = cylZ(T, rn - depth + 0.001, m + 2, -1);
    nut = T(nut.subtract(T(tool.add(core))));
    const cs = (z, up) => T(M.Manifold.cylinder(depth * 1.2, up ? rn - depth : rn + 0.4, up ? rn + 0.4 : rn - depth, 96).translate([0, 0, z]));
    nut = T(nut.subtract(cs(-0.01, false)).subtract(cs(m - depth * 1.2 + 0.01, true)));
    nut = T(nut.translate([iso.s * 1.5 + 6, 0, 0]));
    out.push(['Écrou M' + fmtN(d), keep(nut)]);
  }
  return out;
}
const fmtN = (v) => String(+(+v).toFixed(2)).replace('.', ',');

// ---------- charnière ----------
function genHinge(p, T, keep) {
  const len = p.len, n = Math.max(3, Math.round(p.n) | 1), D = p.D, w = p.w, t = p.t, g = p.gap;
  if (t > D / 2 - 0.5) throw new Error('Ailes trop épaisses pour ce diamètre de nœud');
  const ls = (len - (n - 1) * g) / n;
  if (ls < 2) throw new Error('Trop de nœuds pour cette longueur');
  const rp = D * 0.22;
  const cylX = (r, x0, x1) => T(T(M.Manifold.cylinder(x1 - x0, r, r, 64)).rotate([0, 90, 0]).translate([x0, 0, D / 2]));
  const A = [], B = [];
  const plateA0 = box(T, -len / 2, len / 2, 0, D / 2 + w, 0, t), plateB0 = box(T, -len / 2, len / 2, -(D / 2 + w), 0, 0, t);
  let plateA = plateA0, plateB = plateB0;
  for (let i = 0; i < n; i++) {
    const x0 = -len / 2 + i * (ls + g), x1 = x0 + ls;
    const kn = cylX(D / 2, x0, x1);
    if (i % 2 === 0) { A.push(kn); plateB = T(plateB.subtract(box(T, x0 - g, x1 + g, -(D / 2 + g), 1, -1, t + 1))); }
    else { B.push(kn); plateA = T(plateA.subtract(box(T, x0 - g, x1 + g, -1, D / 2 + g, -1, t + 1))); }
  }
  let partA = T(M.Manifold.union([plateA, ...A, cylX(rp, -len / 2, len / 2)]));
  let partB = T(M.Manifold.union([plateB, ...B]));
  partB = T(partB.subtract(cylX(rp + g, -len / 2 - 1, len / 2 + 1)));
  // trous de fixation
  const nh = Math.max(0, Math.round(p.holes));
  if (nh) {
    const yc = D / 2 + w / 2 + 0.5;
    for (let j = 0; j < nh; j++) {
      const x = -len / 2 + (len * (j + 0.5)) / nh;
      const hA = cylZ(T, p.dh / 2, t + 2, -1, 32), hB = cylZ(T, p.dh / 2, t + 2, -1, 32);
      partA = T(partA.subtract(T(hA.translate([x, yc, 0]))));
      partB = T(partB.subtract(T(hB.translate([x, -yc, 0]))));
    }
  }
  return [['Charnière', keep(T(partA.add(partB)))]];
}

// ---------- engrenage à développante ----------
export function gearCS(m, z, pa, backlash) {
  const a = (pa * Math.PI) / 180, rp = (m * z) / 2, rb = rp * Math.cos(a), ra = rp + m, rf = Math.max(rp - 1.25 * m, 0.5);
  const inv = (x) => Math.tan(x) - x;
  const psi = Math.PI / (2 * z) - backlash / (2 * rp);
  const half = (r) => psi + inv(a) - inv(Math.acos(Math.min(1, rb / Math.max(r, rb))));
  const pts = [], S = 10;
  const r0 = Math.max(rf, rb);
  for (let k = 0; k < z; k++) {
    const c = (2 * Math.PI * k) / z;
    const flank = [];
    if (rf < rb) flank.push([rf, half(rb)]);
    for (let i = 0; i <= S; i++) { const r = r0 + ((ra - r0) * i) / S; flank.push([r, half(r)]); }
    for (const [r, h] of flank) pts.push([r * Math.cos(c - h), r * Math.sin(c - h)]);
    const ht = half(ra);
    for (let i = 1; i < 4; i++) { const an = c - ht + (2 * ht * i) / 4; pts.push([ra * Math.cos(an), ra * Math.sin(an)]); }
    for (let i = flank.length - 1; i >= 0; i--) { const [r, h] = flank[i]; pts.push([r * Math.cos(c + h), r * Math.sin(c + h)]); }
    const h0 = flank[0][1], c2 = c + (2 * Math.PI) / z;
    for (let i = 1; i < 4; i++) { const an = c + h0 + ((c2 - h0 - (c + h0)) * i) / 4; pts.push([rf * Math.cos(an), rf * Math.sin(an)]); }
  }
  return new M.CrossSection([pts], 'Positive');
}
function genGear(p, T, keep) {
  const m = p.m, z = Math.round(p.z), t = p.t, pa = p.pa, bl = p.gap;
  if (z < 6) throw new Error('Au moins 6 dents');
  const one = (zz, bore) => {
    const cs = T(gearCS(m, zz, pa, bl));
    let g = T(M.Manifold.extrude(cs, t));
    if (bore > 0) g = T(g.subtract(cylZ(T, bore / 2, t + 2, -1, 64)));
    return g;
  };
  const out = [['Engrenage ' + z + ' dents', keep(one(z, p.bore))]];
  const z2 = Math.round(p.z2);
  if (z2 >= 6) {
    const a = (m * (z + z2)) / 2;
    const pin = T(T(one(z2, p.bore)).rotate([0, 0, 180 / z2 + (z % 2 ? 0 : 0)]).translate([a, 0, 0]));
    out.push(['Pignon ' + z2 + ' dents', keep(pin)]);
  }
  return out;
}

// ---------- entretoise, équerre ----------
function genSpacer(p, T, keep) {
  if (p.id >= p.od) throw new Error('Le trou doit être plus petit que l’extérieur');
  const n = Math.max(1, Math.min(50, Math.round(p.n)));
  const base = p.shape === 'hex' ? T(M.Manifold.extrude(hexCS(T, p.od), p.h)) : cylZ(T, p.od / 2, p.h);
  const one = T(base.subtract(cylZ(T, p.id / 2, p.h + 2, -1, 64)));
  const parts = [];
  for (let i = 0; i < n; i++) parts.push(T(one.translate([(i % 5) * (p.od + 4), Math.floor(i / 5) * (p.od + 4), 0])));
  return [['Entretoise' + (n > 1 ? 's ×' + n : ''), keep(parts.length > 1 ? T(M.Manifold.union(parts)) : T(one.translate([0, 0, 0])))]];
}
function genBracket(p, T, keep) {
  const { L1, L2, w, t } = p;
  let b = T(box(T, 0, L1, -w / 2, w / 2, 0, t).add(box(T, 0, t, -w / 2, w / 2, 0, L2)));
  if (p.gusset === 'yes') {
    const gs = Math.min(L1, L2) * 0.6, gw = Math.min(t, w / 3);
    const tri = T(new M.CrossSection([[[t - 0.01, t - 0.01], [gs, t - 0.01], [t - 0.01, gs]]], 'Positive'));
    const g = T(T(T(M.Manifold.extrude(tri, gw)).rotate([90, 0, 0])).translate([0, gw / 2, 0]));
    b = T(b.add(g));
  }
  const nh = Math.max(0, Math.round(p.holes)), r = p.dh / 2;
  for (let j = 0; j < nh; j++) {
    const y = nh === 1 ? 0 : -w / 4 + (w / 2) * (j / (nh - 1));
    if (p.gusset === 'yes' && nh === 1) {
      const y1 = w / 4 + Math.min(t, w / 3) / 4;
      b = T(b.subtract(T(cylZ(T, r, t + 2, -1, 48).translate([t + (L1 - t) * 0.62, y1, 0]))));
      b = T(b.subtract(T(T(cylZ(T, r, t + 2, -1, 48)).rotate([0, 90, 0]).translate([t + 1, y1, t + (L2 - t) * 0.62]))));
      continue;
    }
    b = T(b.subtract(T(cylZ(T, r, t + 2, -1, 48).translate([t + (L1 - t) * 0.62, y, 0]))));
    b = T(b.subtract(T(T(cylZ(T, r, t + 2, -1, 48)).rotate([0, 90, 0]).translate([t + 1, y, t + (L2 - t) * 0.62]))));
  }
  return [['Équerre', keep(b)]];
}

// ---------- bac à compartiments ----------
function genBin(p, T, keep) {
  const { L, W, H, wall: w, floor: fl, r, gap: g } = p;
  const nx = Math.max(1, Math.min(20, Math.round(p.nx))), ny = Math.max(1, Math.min(20, Math.round(p.ny)));
  if (4 * w >= Math.min(L, W) - 4 || fl >= H - 2) throw new Error('Paroi ou fond trop épais pour ces dimensions');
  const stack = p.stack === 'yes', k = w + g, s = stack ? Math.max(Math.min(4, H / 4), fl + 1) : 0;
  const slab = (off, z0, z1) => T(T(M.Manifold.extrude(rrect(T, L - 2 * off, W - 2 * off, Math.max(r - off, 0.3)), z1 - z0)).translate([0, 0, z0]));
  const shape = (off, z0, top) => {
    if (!stack) return slab(off, z0, top);
    // pied en retrait + transition à 45° : s'emboîte dans le bac du dessous, sans support
    return T(M.Manifold.union([slab(off + k, z0, s), T(M.Manifold.hull([slab(off + k, s - 0.01, s), slab(off, s + k - 0.01, s + k)])), slab(off, s + k - 0.02, top)]));
  };
  const outer = shape(0, 0, H);
  let bin = T(outer.subtract(shape(w, fl, H + 1)));
  const top = stack ? H - s - 0.5 : H, hd = fl + Math.max(0, top - fl) * Math.min(100, Math.max(0, p.div)) / 100;
  const dw = Math.max(0.8, w * 0.75), walls = [];
  if (hd > fl + 0.5) {
    for (let i = 1; i < nx; i++) { const x = -L / 2 + w + ((L - 2 * w) * i) / nx; walls.push(box(T, x - dw / 2, x + dw / 2, -W / 2, W / 2, 0, hd)); }
    for (let j = 1; j < ny; j++) { const y = -W / 2 + w + ((W - 2 * w) * j) / ny; walls.push(box(T, -L / 2, L / 2, y - dw / 2, y + dw / 2, 0, hd)); }
  }
  if (walls.length) bin = T(bin.add(T(T(M.Manifold.union(walls)).intersect(outer))));
  return [['Bac ' + nx + '×' + ny, keep(bin)]];
}

// ---------- tiroirs et caisson ----------
function genDrawer(p, T, keep) {
  const { W, D, H, wall: w, gap: g } = p, n = Math.max(1, Math.min(8, Math.round(p.n)));
  if (2 * w >= Math.min(W, D, H) - 2) throw new Error('Paroi trop épaisse pour ces dimensions');
  const drawer = () => {
    let b = box(T, -W / 2, W / 2, -D / 2, D / 2, 0, H);
    b = T(b.subtract(box(T, -W / 2 + w, W / 2 - w, -D / 2 + w, D / 2 - w, w, H + 1)));
    if (p.handle === 'pull') {
      const hd = Math.min(10, H * 0.35), hw = Math.min(W * 0.45, 45);
      b = T(b.add(prismX(T, [[-D / 2 + 0.5, H], [-D / 2 - hd, H], [-D / 2 + 0.5, H - hd - 0.5]], -hw / 2, hw / 2)));
    } else if (p.handle === 'notch') b = T(b.subtract(rod(T, [0, -D / 2 - 1, H], [0, -D / 2 + w + 1, H], Math.min(12, H * 0.4, W * 0.2))));
    return b;
  };
  const Wi = W + 2 * g, Hi = H + 2 * g, Di = D + g, Wc = Wi + 2 * w, Hc = n * Hi + (n + 1) * w, Dc = Di + w;
  let c = box(T, -Wc / 2, Wc / 2, -Dc / 2, Dc / 2, 0, Hc);
  for (let i = 0; i < n; i++) { const z0 = w + i * (Hi + w); c = T(c.subtract(box(T, -Wi / 2, Wi / 2, -Dc / 2 - 1, -Dc / 2 + Di, z0, z0 + Hi))); }
  if (p.orient !== 'use') c = T(T(c.rotate([-90, 0, 0])).translate([0, 0, Dc / 2]));
  const out = [['Caisson', keep(c)]];
  for (let i = 0; i < n; i++) out.push(['Tiroir ' + (i + 1), keep(T(drawer().translate([Wc / 2 + 12 + W / 2 + i * (W + 10), 0, 0])))]);
  return out;
}
// prisme : profil (y, z) étiré de x0 à x1
function prismX(T, pts, x0, x1) {
  return T(T(T(M.Manifold.extrude(poly(T, pts), x1 - x0)).rotate([90, 0, 90])).translate([x0, 0, 0]));
}

// ---------- vase ----------
function vaseSection(T, shape, R, n) {
  if (shape === 'round') return circ(T, R, 160);
  if (shape === 'poly') return soften(T, circ(T, R, Math.max(3, n)), 0, Math.min(R * 0.08, 3));
  const pts = [];
  if (shape === 'star') {
    const m = Math.max(3, n);
    for (let i = 0; i < 2 * m; i++) { const a = (Math.PI * i) / m, rr = i % 2 ? R * 0.74 : R; pts.push([rr * Math.cos(a), rr * Math.sin(a)]); }
    return soften(T, poly(T, pts), Math.min(R * 0.06, 2.5), Math.min(R * 0.05, 2));
  }
  const m = Math.max(3, n);
  for (let i = 0; i < 360; i++) { const a = (2 * Math.PI * i) / 360, rr = R * (0.88 + 0.12 * Math.cos(m * a)); pts.push([rr * Math.cos(a), rr * Math.sin(a)]); }
  return poly(T, pts);
}
function genVase(p, T, keep) {
  const { H, R1, R2, twist, wall, floor: fl } = p;
  const s = R2 / R1, nd = twist ? Math.max(16, Math.ceil(Math.abs(twist) / 2.5)) : 0;
  const cs = vaseSection(T, p.shape, R1, Math.round(p.n));
  let v = T(M.Manifold.extrude(cs, H, nd, twist, [s, s]));
  if (wall > 0) {
    if (fl >= H - 1) throw new Error('Fond trop épais');
    const ci = T(cs.offset(-wall / Math.min(1, s), 'Round', 2, 48));
    if (ci.isEmpty()) throw new Error('Paroi trop épaisse pour ce rayon');
    const e = 1.03, inner = T(M.Manifold.extrude(ci, H * e, nd ? Math.ceil(nd * e) : 0, twist * e, [1 + (s - 1) * e, 1 + (s - 1) * e]));
    v = T(v.subtract(T(inner.intersect(box(T, -1e4, 1e4, -1e4, 1e4, fl, H * 2)))));
  }
  if (p.drain > 0) v = T(v.subtract(cylZ(T, p.drain / 2, Math.max(fl, 1) + 2, -1, 48)));
  return [[wall > 0 ? 'Vase' : 'Vase (plein, mode vase)', keep(v)]];
}

// ---------- plaque / étiquette ----------
function genSign(p, T, keep) {
  const { size, t, relief, margin: m, r, dh } = p;
  const txt = textCS(T, p.text, size, p.font);
  const b = txt.bounds(), tw = b.max[0] - b.min[0], th = b.max[1] - b.min[1];
  if (p.style === 'cut') return [['Lettres', keep(T(M.Manifold.extrude(txt, t)))]];
  const extra = p.hole === 'none' ? 0 : dh * 1.6 + 1;
  const xL = -tw / 2 - m - extra, xR = tw / 2 + m + (p.hole === 'two' ? extra : 0), PW = xR - xL, PH = th + 2 * m;
  let plate = T(T(M.Manifold.extrude(rrect(T, PW, PH, r), t)).translate([(xL + xR) / 2, 0, 0]));
  const hx = [];
  if (p.hole !== 'none') hx.push(xL + (extra + m) / 2);
  if (p.hole === 'two') hx.push(xR - (extra + m) / 2);
  for (const x of hx) plate = T(plate.subtract(cylZ(T, dh / 2, t + 2, -1, 48).translate([x, 0, 0])));
  if (p.style === 'engraved') {
    const d = Math.min(relief, t - 0.6);
    if (d <= 0) throw new Error('Plaque trop fine pour graver');
    return [['Plaque', keep(T(plate.subtract(T(T(M.Manifold.extrude(txt, d + 0.01)).translate([0, 0, t - d])))))]];
  }
  const letters = T(T(M.Manifold.extrude(txt, relief)).translate([0, 0, t]));
  if (p.color === 'two') return [['Plaque', keep(plate)], ['Texte', keep(letters)]];
  return [['Plaque', keep(T(plate.add(letters)))]];
}

// ---------- support de téléphone / tablette ----------
function genStand(p, T, keep) {
  const { w, th, h, lip, t } = p, a = (Math.max(30, Math.min(85, p.angle)) * Math.PI) / 180, R = t / 2;
  const u = [-Math.cos(a), Math.sin(a)], nv = [Math.sin(a), Math.cos(a)];
  const P0 = [0, t], add = (A, v, k) => [A[0] + v[0] * k, A[1] + v[1] * k];
  const B1 = add(P0, u, h), Q = add(P0, nv, th + t), Q2 = add(Q, u, lip), S = add(P0, u, h * 0.55);
  const xb = Math.min(B1[0], S[0]) - t, xf = Math.max(Q[0], Q2[0]) + R;
  const parts = [capsule(T, P0, B1, R), capsule(T, P0, Q, R), capsule(T, Q, Q2, R), capsule(T, S, [S[0], R], R), capsule(T, Q, [Q[0], R], R),
    T(M.CrossSection.square([xf - xb, t]).translate([xb, 0]))];
  let cs = soften(T, unionCS(T, parts), Math.min(R, th / 3));
  cs = T(cs.intersect(T(M.CrossSection.square([1e4, 1e4]).translate([-5e3, 0]))));
  let st = slabZ(T, cs, w);
  if (p.cable === 'yes') { const cw = Math.min(14, w * 0.35); st = T(st.subtract(box(T, P0[0] + R + 0.5, xf + 1, t, Math.max(Q[1], Q2[1]) + t, w / 2 - cw / 2, w / 2 + cw / 2))); }
  return [['Support', keep(st)]];
}

// ---------- grille nid d'abeille ----------
function genHoney(p, T, keep) {
  const { t, cell, rib, border: bd, dh } = p, round = p.shape === 'round';
  const L = p.L, W = round ? p.L : p.W, r = round ? 0 : p.r;
  if (2 * bd >= Math.min(L, W) - cell) throw new Error('Bordure trop large');
  const outer = round ? circ(T, L / 2, 160) : rrect(T, L, W, r);
  const inner = round ? circ(T, L / 2 - bd, 160) : rrect(T, L - 2 * bd, W - 2 * bd, Math.max(r - bd, 0.5));
  const Rp = (cell + rib) / Math.sqrt(3), dx = 1.5 * Rp, dy = cell + rib, hex = [];
  const ni = Math.ceil(L / 2 / dx) + 1, nj = Math.ceil(W / 2 / dy) + 1;
  if ((2 * ni + 1) * (2 * nj + 1) > 4000) throw new Error('Trop d’alvéoles : augmentez leur taille');
  for (let i = -ni; i <= ni; i++) for (let j = -nj; j <= nj; j++) hex.push(T(hexCS(T, cell).translate([i * dx, j * dy + (Math.abs(i) % 2 ? dy / 2 : 0)])));
  let cells = T(unionCS(T, hex).intersect(inner));
  let plate = outer;
  const hp = [];
  if (!round && p.holes === 4) {
    const ox = L / 2 - Math.max(bd, dh) / 2 - 1, oy = W / 2 - Math.max(bd, dh) / 2 - 1;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) hp.push([sx * ox, sy * oy]);
    const pads = unionCS(T, hp.map((c) => T(circ(T, dh / 2 + 2.2, 48).translate(c))));
    cells = T(cells.subtract(pads)); plate = T(plate.add(T(pads.intersect(outer))));
  }
  let g = T(M.Manifold.extrude(T(plate.subtract(cells)), t));
  for (const c of hp) g = T(g.subtract(cylZ(T, dh / 2, t + 2, -1, 48).translate([c[0], c[1], 0])));
  return [['Grille', keep(g)]];
}

// ---------- crochet mural ----------
function genHook(p, T, keep) {
  const { w, h, depth, tip, t, dh } = p, R = t / 2;
  if (depth < 2 * t + 2) throw new Error('Avancée trop courte pour cette épaisseur');
  const plate = T(M.CrossSection.square([t, h - R]).translate([0, 0]));
  let cs = unionCS(T, [plate, capsule(T, [R, h - R], [R, R], R), capsule(T, [R, R], [depth - R, R], R), capsule(T, [depth - R, R], [depth - R, Math.max(tip, t) - R], R)]);
  cs = soften(T, cs, Math.min(t * 0.8, (depth - 2 * t) / 2 - 0.5));
  let hk = slabZ(T, cs, w);
  const nh = Math.round(p.holes);
  const ys = nh === 1 ? [h * 0.7] : nh === 2 ? [Math.max(tip + dh * 1.8, h * 0.4), h - Math.max(dh * 1.4, 6)] : [];
  for (const y of ys) {
    hk = T(hk.subtract(rod(T, [-1, y, w / 2], [t + 1, y, w / 2], dh / 2 + 0.15, 40)));
    if (p.cs === 'yes') hk = T(hk.subtract(rod(T, [t - dh * 0.55, y, w / 2], [t + 0.02, y, w / 2], dh / 2 + 0.15, 40, dh + 0.2)));
  }
  return [['Crochet', keep(hk)]];
}

// ---------- clip de câbles ----------
function genClip(p, T, keep) {
  const { dc, w, t, dh } = p, n = Math.max(1, Math.min(8, Math.round(p.n)));
  const rc = dc / 2 + 0.15, ro = rc + t, step = 2 * ro - t, yc = t + rc;
  const rings = [], holes = [];
  for (let i = 0; i < n; i++) {
    const x = i * step;
    rings.push(T(circ(T, ro, 72).translate([x, yc])));
    holes.push(T(circ(T, rc, 72).translate([x, yc])));
    const ow = Math.min(dc * Math.max(20, Math.min(95, p.open)) / 100, 2 * rc - 0.4);
    holes.push(T(M.CrossSection.square([ow, ro + 2]).translate([x - ow / 2, yc])));
  }
  const x0 = -ro, x1 = (n - 1) * step + ro;
  const parts = [...rings];
  let tabX = null;
  if (p.mount === 'screw') { tabX = x1 + dh * 1.4; parts.push(T(M.CrossSection.square([x1 - x0 + dh * 2.8 + 1, t]).translate([x0, 0]))); }
  else if (p.mount === 'flat') parts.push(T(M.CrossSection.square([x1 - x0 + 4, t]).translate([x0 - 2, 0])));
  else {
    const gap = p.desk * 0.97, jl = Math.max(15, x1 - x0);
    parts.push(T(M.CrossSection.square([x1 - x0, t]).translate([x0, 0])));
    parts.push(T(M.CrossSection.square([t, gap + 2 * t]).translate([x0 - t, -gap - t])));
    parts.push(T(M.CrossSection.square([jl + t, t]).translate([x0 - t, -gap - t])));
    parts.push(T(circ(T, t * 0.6, 24).translate([x0 + jl - t, -gap])));
  }
  let cs = soften(T, T(unionCS(T, parts).subtract(unionCS(T, holes))), 0, 0.4);
  let c = slabZ(T, cs, w);
  if (tabX !== null) c = T(c.subtract(rod(T, [tabX, -1, w / 2], [tabX, t + 1, w / 2], dh / 2 + 0.15, 32)));
  return [['Clip ' + n + ' câble' + (n > 1 ? 's' : ''), keep(c)]];
}

// ---------- bouton / molette ----------
function genKnob(p, T, keep) {
  const { D, H, ds, depth } = p, R = D / 2, c = Math.min(p.c, H / 3, R / 3);
  let cs;
  if (p.grip === 'knurl') {
    const nk = Math.max(12, Math.round((Math.PI * D) / 2.2)), pts = [];
    for (let i = 0; i < 2 * nk; i++) { const a = (Math.PI * i) / nk, rr = i % 2 ? R - 0.9 : R; pts.push([rr * Math.cos(a), rr * Math.sin(a)]); }
    cs = poly(T, pts);
  } else if (p.grip === 'flutes') {
    const nf = Math.max(3, Math.min(60, Math.round(p.n))), fr = Math.min((Math.PI * R) / nf * 0.42, R * 0.22), cut = [];
    for (let i = 0; i < nf; i++) { const a = (2 * Math.PI * i) / nf; cut.push(T(circ(T, fr, 32).translate([(R + fr * 0.35) * Math.cos(a), (R + fr * 0.35) * Math.sin(a)]))); }
    cs = soften(T, T(circ(T, R, 128).subtract(unionCS(T, cut))), 0, 0.5);
  } else if (p.grip === 'wing') {
    const c0 = circ(T, R * 0.38, 64), lob = (sx) => T(M.CrossSection.hull([c0, T(circ(T, R * 0.26, 48).translate([sx * R * 0.74, 0]))]));
    cs = soften(T, unionCS(T, [lob(1), lob(-1)]), R * 0.15);
  } else cs = circ(T, R, 128);
  let k = T(M.Manifold.extrude(cs, H));
  const big = R + H + 2;
  if (c > 0) k = T(k.intersect(T(M.Manifold.cylinder(H, R + H - c, R - c, 128))));
  k = T(k.intersect(T(M.Manifold.cylinder(H, R - 0.4, R - 0.4 + H, 128))));
  if (p.shaft !== 'none') {
    const dd = Math.min(depth, H - 1.2);
    if (ds >= D * 0.8) throw new Error('Axe trop gros pour ce bouton');
    let hole;
    if (p.shaft === 'd') hole = T(T(M.Manifold.extrude(T(circ(T, ds / 2 + 0.15, 64).intersect(T(M.CrossSection.square([ds * 0.83 + 0.15, ds + 2]).translate([-ds / 2 - 0.15, -ds / 2 - 1])))), dd + 0.01)).translate([0, 0, -0.01]));
    else if (p.shaft === 'round') hole = cylZ(T, ds / 2 + 0.15, dd + 0.01, -0.01, 64);
    else {
      const iso = isoOf(ds), m = Math.min(0.8 * ds + 0.4, dd);
      hole = T(T(T(M.Manifold.extrude(hexCS(T, iso.s + 0.3), m + 0.01)).translate([0, 0, -0.01])).add(cylZ(T, ds / 2 + 0.2, dd + 0.01, -0.01, 48)));
    }
    k = T(k.subtract(hole));
  }
  if (p.ptr === 'yes') k = T(k.subtract(box(T, R * 0.3, (p.grip === 'wing' ? R : R - c) + 1, -0.8, 0.8, H - 0.8, H + 1)));
  void big;
  return [['Bouton', keep(k)]];
}

// ---------- ressort ----------
function genSpring(p, T, keep) {
  const { D, d, L } = p, na = Math.max(1, p.turns), Rm = D / 2 - d / 2;
  if (d >= D / 2.5) throw new Error('Fil trop épais pour ce diamètre');
  const closed = p.ends === 'closed', pe = d * 1.08;
  let z0, span, Nt, zf;
  if (closed) {
    z0 = 0.2 * d; span = L - 0.4 * d; Nt = na + 2;
    const pa = (span - 2 * pe) / na;
    if (pa <= pe) throw new Error('Trop de spires pour cette longueur');
    zf = (u) => z0 + (u < 1 ? pe * u : u <= 1 + na ? pe + pa * (u - 1) : pe + pa * na + pe * (u - 1 - na));
  } else {
    z0 = d / 2; span = L - d; Nt = na;
    if (span / na <= pe) throw new Error('Trop de spires pour cette longueur');
    zf = (u) => z0 + (span * u) / na;
  }
  const seg = 48, ring = d >= 2 ? 20 : 14, nS = Math.ceil(Nt * seg), verts = [], tris = [];
  for (let k = 0; k <= nS; k++) {
    const u = (Nt * k) / nS, th = 2 * Math.PI * u, z = zf(u), e = 1e-4, dz = (zf(Math.min(Nt, u + e)) - zf(Math.max(0, u - e))) / ((Math.min(Nt, u + e) - Math.max(0, u - e)) * 2 * Math.PI);
    const cx = Rm * Math.cos(th), cy = Rm * Math.sin(th), Nx = -Math.cos(th), Ny = -Math.sin(th);
    let tx = -Rm * Math.sin(th), ty = Rm * Math.cos(th), tz = dz; const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const Bx = ty * 0 - tz * Ny, By = tz * Nx - tx * 0, Bz = tx * Ny - ty * Nx;
    for (let j = 0; j < ring; j++) { const f = (2 * Math.PI * j) / ring, a = Math.cos(f) * (d / 2), b = Math.sin(f) * (d / 2); verts.push([cx + a * Nx + b * Bx, cy + a * Ny + b * By, z + b * Bz]); }
  }
  const cb = verts.length; verts.push([Rm, 0, zf(0)]);
  const ct = verts.length; verts.push([Rm * Math.cos(2 * Math.PI * Nt), Rm * Math.sin(2 * Math.PI * Nt), zf(Nt)]);
  for (let k = 0; k < nS; k++) for (let j = 0; j < ring; j++) {
    const a = k * ring + j, b = k * ring + ((j + 1) % ring), c = (k + 1) * ring + ((j + 1) % ring), e = (k + 1) * ring + j;
    tris.push([a, b, c], [a, c, e]);
  }
  for (let j = 0; j < ring; j++) { tris.push([cb, (j + 1) % ring, j]); tris.push([ct, nS * ring + j, nS * ring + ((j + 1) % ring)]); }
  let sp = T(meshSolid(verts, tris));
  if (closed) sp = T(sp.intersect(box(T, -D, D, -D, D, 0, L)));
  return [['Ressort', keep(sp)]];
}

// ---------- raccord de tuyaux ----------
function genPipe(p, T, keep) {
  const { wall: wl, L, gap: g } = p, over = p.fit !== 'into', type = p.type;
  const dirs = { straight: [[0, 0, -1], [0, 0, 1]], reduc: [[0, 0, -1], [0, 0, 1]], elbow: [[-1, 0, 0], [0, 1, 0]], tee: [[-1, 0, 0], [1, 0, 0], [0, 1, 0]], cross: [[-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]] }[type];
  const arms = dirs.map((dv, i) => {
    const d = type === 'reduc' && i === 1 ? p.d2 : p.d1;
    if (over) { const rb = d / 2 + g / 2; return { dv, ro: rb + wl, rb, rp: Math.max(rb - Math.min(1.5, wl), 0.8) }; }
    const ro = d / 2 - g / 2; if (ro - wl < 0.8) throw new Error('Paroi trop épaisse pour ce diamètre');
    return { dv, ro, rb: 0, rp: ro - wl, rc: d / 2 + wl };
  });
  const vertical = type === 'straight' || type === 'reduc';
  const roMax = Math.max(...arms.map((a) => a.ro)), rcMax = over ? roMax : Math.max(...arms.map((a) => a.rc));
  const hc = vertical ? Math.max(3, Math.abs(arms[0].ro - arms[1].ro) + 2, over ? 2 : wl * 1.5) : rcMax;
  const pt = (dv, k) => [dv[0] * k, dv[1] * k, dv[2] * k];
  const solid = [], voids = [];
  if (vertical) {
    const [a, b] = arms;
    solid.push(T(M.Manifold.cylinder(2 * hc, over ? a.ro : a.rc, over ? b.ro : b.rc, 96).translate([0, 0, -hc])));
    voids.push(T(M.Manifold.cylinder(2 * hc + 0.02, a.rp, b.rp, 96).translate([0, 0, -hc - 0.01])));
  } else {
    solid.push(T(M.Manifold.sphere(rcMax, 96)));
    voids.push(T(M.Manifold.sphere(Math.max(...arms.map((a) => a.rp)), 64)));
  }
  for (const a of arms) {
    solid.push(rod(T, pt(a.dv, vertical ? hc - 0.01 : 0), pt(a.dv, hc + L), a.ro, 96));
    if (!over && !vertical) solid.push(rod(T, [0, 0, 0], pt(a.dv, hc), a.rc, 96));
    voids.push(rod(T, pt(a.dv, -0.01), pt(a.dv, hc + L + 1), a.rp, 96));
    if (over) voids.push(rod(T, pt(a.dv, hc), pt(a.dv, hc + L + 1), a.rb, 96));
    else if (p.barb === 'yes') for (let k = 0; k < Math.floor(L / 5); k++) { const z0 = hc + 2 + k * 5; if (z0 + 3 > hc + L) break; solid.push(rod(T, pt(a.dv, z0), pt(a.dv, z0 + 3), a.ro + 0.6, 96, a.ro)); }
  }
  let r = T(T(M.Manifold.union(solid)).subtract(T(M.Manifold.union(voids))));
  const bb = r.boundingBox();
  if (vertical) r = T(r.translate([0, 0, -bb.min[2]]));
  else {
    const fz = Math.min(wl * 0.4, rcMax * 0.15);
    r = T(T(r.intersect(box(T, -1e4, 1e4, -1e4, 1e4, bb.min[2] + fz, 1e4))).translate([0, 0, -bb.min[2] - fz]));
  }
  const nm = { straight: 'Manchon', reduc: 'Réduction', elbow: 'Coude', tee: 'Té', cross: 'Croix' }[type];
  return [[nm + ' Ø' + fmtN(p.d1) + (type === 'reduc' ? '/' + fmtN(p.d2) : ''), keep(r)]];
}

// ---------- dé ----------
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
function genDice(p, T, keep) {
  const s = p.s, k = Math.max(0, Math.min(100, p.round)) / 100, dep = Math.min(p.depth, s * 0.12);
  const R = (s / 2) * (Math.sqrt(3) - k * (Math.sqrt(3) - 1.22));
  let d = T(T(M.Manifold.cube([s, s, s], true)).intersect(T(M.Manifold.sphere(R, 128))));
  // face : rotation qui amène +Z sur la face
  const faces = [[1, [0, 0, 0]], [6, [180, 0, 0]], [3, [0, 90, 0]], [4, [0, -90, 0]], [2, [-90, 0, 0]], [5, [90, 0, 0]]];
  const tools = [];
  for (const [v, rot] of faces) {
    let tool;
    if (p.style === 'num') tool = T(T(M.Manifold.extrude(textCS(T, String(v), s * 0.5, 'sans'), dep + 0.01)).translate([0, 0, s / 2 - dep]));
    else {
      const pr = s * 0.085, g = s * 0.25, z = s / 2 + pr - dep;
      tool = T(M.Manifold.union(PIPS[v].map(([a, b]) => T(M.Manifold.sphere(pr, 32).translate([a * g, b * g, z])))));
    }
    tools.push(T(tool.rotate(rot)));
  }
  d = T(T(d.subtract(T(M.Manifold.union(tools)))).translate([0, 0, s / 2]));
  return [['Dé', keep(d)]];
}

// ---------- test de jeu ----------
function genTolerance(p, T, keep) {
  const { d, h, t } = p, gaps = numList(p.gaps).slice(0, 10);
  if (!gaps.length) throw new Error('Indiquez au moins un jeu, ex. 0,2 ; 0,3');
  const gm = Math.max(...gaps), sp = d + gm + 6, n = gaps.length, PL = n * sp + 4, PW = d + 14;
  let plate = T(M.Manifold.extrude(rrect(T, PL, PW, 3), t));
  const pegs = [];
  gaps.forEach((g, i) => {
    const x = -PL / 2 + 2 + sp * (i + 0.5);
    plate = T(plate.subtract(cylZ(T, (d + g) / 2, t + 2, -1, 96).translate([x, 3, 0])));
    const lab = T(T(M.Manifold.extrude(textCS(T, fmtN(g), 3.2, 'sans'), 0.61)).translate([x, -PW / 2 + 3.4, t - 0.6]));
    plate = T(plate.subtract(lab));
    let pg = cylZ(T, d / 2, h, 0, 96);
    pg = T(pg.intersect(T(M.Manifold.cylinder(h, d / 2 - 0.4, d / 2 - 0.4 + h, 96))));
    pegs.push(T(pg.translate([x, -PW / 2 - d / 2 - 6, 0])));
  });
  return [['Plaque de test', keep(plate)], ['Tiges', keep(T(M.Manifold.union(pegs)))]];
}

// Construit les pièces d'un assistant : [[nom, Manifold], ...] (l'appelant libère)
export function buildGen(kind, raw, scope) {
  const def = GENS[kind];
  if (!def) throw new Error('Assistant inconnu');
  const p = {};
  for (const [k, , dv, opts] of def.fields) {
    const v = raw[k] ?? dv;
    if (opts === 'text') p[k] = String(v ?? '');
    else if (opts && typeof dv === 'string') p[k] = v;
    else if (k === 'P' && (v === '' || v == null)) p[k] = 0;
    else { const n = N(v, scope, NaN); if (!isFinite(n)) throw new Error('Valeur invalide : ' + def.fields.find((f) => f[0] === k)[1]); p[k] = n; }
  }
  for (const fl of def.fields) {
    const [k, l, dv, , , any] = fl;
    if (typeof dv !== 'number' || any === 'any' || ['P', 'z2', 'holes', 'bore', 'gap', 'r'].includes(k) || !genFieldOn(fl, p, def.fields)) continue;
    if (any === 'zero' ? !(p[k] >= 0) : !(p[k] > 0)) throw new Error(l + (any === 'zero' ? ' ne peut pas être négatif' : ' doit être positif'));
  }
  const { T, keep, free } = arena();
  try {
    const f = { box: genBox, screw: genScrew, hinge: genHinge, gear: genGear, spacer: genSpacer, bracket: genBracket, bin: genBin, drawer: genDrawer, vase: genVase, sign: genSign, stand: genStand, honey: genHoney, hook: genHook, clip: genClip, knob: genKnob, spring: genSpring, pipe: genPipe, dice: genDice, tolerance: genTolerance }[kind];
    return f(p, T, keep);
  } finally { free(); }
}
