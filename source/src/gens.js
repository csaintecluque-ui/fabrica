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
      ['layout', 'Disposition', 'apart', [['apart', 'Tiroirs à côté (pour imprimer)'], ['inside', 'Tiroirs rangés (aperçu du meuble)']]],
      ['orient', 'Caisson', 'use', [['use', 'Debout'], ['print', 'Couché sur le dos (plus facile à imprimer)']], { k: 'layout', in: ['apart'] }]],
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
  jar: {
    label: 'Pot à couvercle vissé', icon: 'g_jar', cat: 'store', desc: 'Filetage imprimé, couvercle moleté',
    fields: [['D', 'Diamètre extérieur (mm)', 60], ['H', 'Hauteur du pot (mm)', 50], ['lidH', 'Hauteur du couvercle (mm)', 14], ['wall', 'Paroi (mm)', 2], ['floor', 'Fond (mm)', 2],
      ['P', 'Pas du filetage (mm)', 3], ['gap', 'Jeu (mm)', 0.4, null, null, 'zero'], ['grip', 'Couvercle', 'knurl', [['knurl', 'Moleté'], ['smooth', 'Lisse']]]],
  },
  holder: {
    label: 'Range-piles / porte-outils', icon: 'g_holder', cat: 'store', desc: 'AA, AAA, 18650, piles boutons, crayons…',
    fields: [['item', 'Pour ranger', 'aa', [['aa', 'Piles AA'], ['aaa', 'Piles AAA'], ['18650', 'Accus 18650'], ['cr2032', 'Piles boutons CR2032'], ['pen', 'Crayons / stylos'], ['custom', 'Trous sur mesure']]],
      ['nx', 'Colonnes', 5], ['ny', 'Rangées', 2], ['d', 'Diamètre des trous (mm)', 12, null, { k: 'item', in: ['custom'] }], ['depth', 'Profondeur des trous (mm)', 20, null, { k: 'item', in: ['custom'] }],
      ['wall', 'Paroi entre les trous (mm)', 1.6], ['r', 'Rayon des coins (mm)', 3, null, null, 'zero']],
  },
  handle: {
    label: 'Poignée de meuble', icon: 'g_handle', cat: 'fix', desc: 'Arche ou barre, entraxe standard',
    fields: [['L', 'Entraxe des vis (mm)', 96, [[64, '64 mm'], [96, '96 mm'], [128, '128 mm'], [160, '160 mm'], [192, '192 mm']]], ['h', 'Hauteur (mm)', 30], ['w', 'Largeur (mm)', 12], ['t', 'Épaisseur (mm)', 8],
      ['style', 'Forme', 'arch', [['arch', 'Arche arrondie'], ['bar', 'Barre droite']]], ['fix', 'Fixation', 'tap', [['tap', 'Trou pour vis M4 (vissée dans le plastique)'], ['nut', 'Écrou M4 prisonnier']]]],
  },
  foot: {
    label: 'Pied / patin de meuble', icon: 'g_foot', cat: 'fix', desc: 'Rond ou carré, vis fraisée ou tige filetée',
    fields: [['shape', 'Forme', 'round', [['round', 'Rond'], ['square', 'Carré']]], ['D', 'Largeur au sol (mm)', 32], ['D2', 'Largeur en haut (mm)', 26], ['H', 'Hauteur (mm)', 15],
      ['screw', 'Fixation', 'cs', [['cs', 'Vis fraisée traversante'], ['insert', 'Tige filetée / insert (trou borgne)'], ['none', 'Aucune (à coller)']]], ['dh', 'Diamètre de la vis (mm)', 4.5, null, { k: 'screw', in: ['cs', 'insert'] }],
      ['pad', 'Logement de feutrine (mm, 0 = aucun)', 0, null, null, 'zero']],
  },
  cap: {
    label: 'Embout de tube', icon: 'g_cap', cat: 'fix', desc: 'Bouchon à ailettes, tube rond ou carré',
    fields: [['shape', 'Tube', 'round', [['round', 'Rond'], ['square', 'Carré']]], ['D', 'Dimension extérieure du tube (mm)', 25], ['d', 'Dimension intérieure du tube (mm)', 21],
      ['t', 'Épaisseur du chapeau (mm)', 3], ['L', 'Longueur d’insertion (mm)', 12], ['fins', 'Ailettes de maintien', 'yes', [['yes', 'Oui'], ['no', 'Non']]]],
  },
  clamp: {
    label: 'Bride de tube', icon: 'g_clamp', cat: 'fix', desc: 'Fixe un tube ou un câble au mur',
    fields: [['d', 'Diamètre du tube (mm)', 20], ['w', 'Largeur (mm)', 12], ['t', 'Épaisseur (mm)', 3], ['n', 'Pattes', 2, [[1, 'Une patte'], [2, 'Deux pattes']]], ['dh', 'Diamètre des vis (mm)', 4]],
  },
  pulley: {
    label: 'Poulie GT2', icon: 'g_pulley', cat: 'mech', desc: 'Pour courroie crantée de 6 ou 9 mm',
    fields: [['n', 'Nombre de dents', 20], ['belt', 'Largeur de courroie (mm)', 6, [[6, '6 mm'], [9, '9 mm']]], ['bore', 'Alésage (mm)', 5], ['hub', 'Hauteur du moyeu (mm, 0 = aucun)', 7, null, null, 'zero'],
      ['hubD', 'Diamètre du moyeu (mm)', 16], ['flange', 'Flasques', 'yes', [['yes', 'Oui'], ['no', 'Non']]], ['screw', 'Vis de pression M3 dans le moyeu', 'yes', [['yes', 'Oui'], ['no', 'Non']]]],
  },
  rack: {
    label: 'Crémaillère', icon: 'g_rack', cat: 'mech', desc: 'S’engrène avec l’assistant Engrenage',
    fields: [['m', 'Module (comme l’engrenage)', 2], ['L', 'Longueur (mm)', 80], ['w', 'Épaisseur (mm)', 8], ['h', 'Hauteur sous les dents (mm)', 6], ['pa', 'Angle de pression (°)', 20], ['gap', 'Jeu (mm)', 0.15, null, null, 'zero'],
      ['holes', 'Trous de fixation', 2, [[0, 'Aucun'], [2, '2'], [3, '3']]]],
  },
  bagclip: {
    label: 'Pince à sac', icon: 'g_bagclip', cat: 'deco', desc: 'Tige + clip coulissant, ferme sachets et paquets',
    fields: [['L', 'Longueur (mm)', 100], ['d', 'Diamètre de la tige (mm)', 8], ['t', 'Épaisseur du clip (mm)', 2], ['bag', 'Épaisseur du sac (mm)', 0.3, null, null, 'zero']],
  },
  litho: {
    label: 'Lithophane (photo)', icon: 'g_litho', cat: 'deco', desc: 'Votre photo apparaît à contre-jour',
    fields: [['img', 'Photo', null, 'image'], ['W', 'Largeur (mm)', 100], ['tmin', 'Épaisseur la plus fine (mm)', 0.8], ['tmax', 'Épaisseur la plus forte (mm)', 3], ['border', 'Cadre (mm)', 3, null, null, 'zero'],
      ['shape', 'Forme', 'curved', [['curved', 'Courbée (tient debout)'], ['flat', 'Plate avec socle']]], ['res', 'Finesse', 0.4, [[0.5, 'Rapide (0,5 mm)'], [0.4, 'Normale (0,4 mm)'], [0.3, 'Fine (0,3 mm)']]]],
    note: 'À imprimer debout, en blanc, remplissage 100 %. Sans photo, une image d’exemple est utilisée.',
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
  const inside = p.layout === 'inside';
  if (!inside && p.orient === 'print') c = T(T(c.rotate([-90, 0, 0])).translate([0, 0, Dc / 2]));
  const out = [['Caisson', keep(c)]];
  for (let i = 0; i < n; i++) {
    const pos = inside ? [0, -Dc / 2 + D / 2, w + i * (Hi + w) + g] : [Wc / 2 + 12 + W / 2 + i * (W + 10), 0, 0];
    out.push(['Tiroir ' + (i + 1), keep(T(drawer().translate(pos)))]);
  }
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

// profil (u, v) étiré le long de X : u → Y, v → Z
const alongX = (T, cs, L) => T(T(M.Manifold.extrude(cs, L)).rotate([90, 0, 90]));
const knurlCS = (T, R) => {
  const nk = Math.max(12, Math.round((Math.PI * 2 * R) / 2.4)), pts = [];
  for (let i = 0; i < 2 * nk; i++) { const a = (Math.PI * i) / nk, rr = i % 2 ? R - 0.9 : R; pts.push([rr * Math.cos(a), rr * Math.sin(a)]); }
  return poly(T, pts);
};

// ---------- pot à couvercle vissé ----------
function genJar(p, T, keep) {
  const { D, H, lidH, wall: w, floor: fl, P, gap: g } = p, Ro = D / 2;
  if (P < 0.8 || P > 8) throw new Error('Pas entre 0,8 et 8 mm');
  const dep = 0.6134 * P * 0.85, lw = Math.max(w, 1.6), lt = 2;
  const rs = Ro - lw - g / 2, ri = rs - dep - w, hn = lidH - lt - 0.5;
  if (ri < 3) throw new Error('Diamètre trop petit pour ce pas et cette paroi');
  if (hn < P * 1.5) throw new Error('Couvercle trop bas pour ce pas');
  if (H - hn < fl + 4) throw new Error('Pot trop bas');
  const zn = H - hn, ci = Ro - w;
  // corps + col fileté
  let body = cylZ(T, Ro, zn, 0, 128);
  const c = dep * 1.2;
  let thread = T(threadSolid(rs, P, zn - 0.01, H, dep));
  thread = T(thread.intersect(T(M.Manifold.union([T(M.Manifold.cylinder(c, rs + 1, rs - dep, 128).translate([0, 0, H - c])), cylZ(T, rs + 1, H - c - zn + 0.02, zn - 0.01, 128)]))));
  body = T(body.add(thread));
  // cavité : large dans le corps, épaule à 45°, étroite dans le col
  const s45 = Math.max(0, ci - ri);
  const zs = Math.max(fl + 0.5, zn - s45 - 0.01);
  const cav = T(M.Manifold.union([cylZ(T, ci, zs - fl, fl, 128), T(M.Manifold.cylinder(s45 + 0.02, ci, ri, 128).translate([0, 0, zs - 0.01])), cylZ(T, ri, H - zs - s45 + 1, zs + s45 - 0.01, 128)]));
  body = T(body.subtract(cav));
  // couvercle, construit en place puis retourné pour l'impression
  const rl = rs + g / 2;
  const outer = p.grip === 'knurl' ? T(M.Manifold.extrude(knurlCS(T, Ro), hn + 0.5 + lt)) : cylZ(T, Ro, hn + 0.5 + lt, 0, 128);
  let lid = T(outer.translate([0, 0, zn]));
  const tool = T(T(threadSolid(rl, P, zn - P, H + 0.5 + P, dep)).add(cylZ(T, rl - dep + 0.001, hn + 0.5 + 2 * P, zn - P, 128)));
  const inner = T(tool.intersect(cylZ(T, rl + 1, hn + 0.5 + 0.01, zn - 0.01, 128)));
  lid = T(lid.subtract(inner));
  lid = T(lid.subtract(T(M.Manifold.cylinder(dep * 1.2, rl + 0.4, rl - dep, 128).translate([0, 0, zn - 0.01]))));
  lid = T(T(T(lid.rotate([180, 0, 0])).translate([0, 0, H + 0.5 + lt])).translate([D + 10, 0, 0]));
  return [['Pot', keep(body)], ['Couvercle', keep(lid)]];
}

// ---------- range-piles / porte-outils ----------
const HOLDERS = { aa: [15.1, 22, 'Range-piles AA'], aaa: [11.1, 20, 'Range-piles AAA'], '18650': [19, 28, 'Range-accus 18650'], pen: [9.5, 45, 'Pot à crayons'] };
function genHolder(p, T, keep) {
  const nx = Math.max(1, Math.min(30, Math.round(p.nx))), ny = Math.max(1, Math.min(30, Math.round(p.ny))), w = p.wall, fl = 1.6;
  let holes = [], L, W, H, name;
  if (p.item === 'cr2032') {
    const sw = 3.6, sl = 20.8, dep = 12;
    L = nx * (sw + w + 1) + w + 1; W = ny * (sl + w) + w; H = dep + fl; name = 'Range-piles boutons';
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = -L / 2 + w + 0.5 + (sw + w + 1) * i + sw / 2 + 0.5, y = -W / 2 + w + (sl + w) * j + sl / 2;
      holes.push(T(T(M.Manifold.cube([sw, sl, dep + 1], true)).translate([x, y, fl + (dep + 1) / 2])));
      holes.push(T(rod(T, [x - 5, y, H + 2], [x + 5, y, H + 2], sl * 0.38, 48)));
    }
  } else {
    const [d, dep, nm] = p.item === 'custom' ? [p.d, p.depth, 'Porte-outils'] : HOLDERS[p.item];
    const pitch = d + w;
    L = nx * pitch + w; W = ny * pitch + w; H = dep + fl; name = nm;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) holes.push(cylZ(T, d / 2, dep + 1, fl, 64).translate([-L / 2 + w + pitch * i + d / 2, -W / 2 + w + pitch * j + d / 2, 0]));
    holes = holes.map((h) => T(h));
  }
  let b = T(M.Manifold.extrude(rrect(T, L, W, p.r), H));
  b = T(b.subtract(T(M.Manifold.union(holes))));
  return [[name, keep(b)]];
}

// ---------- poignée ----------
function genHandle(p, T, keep) {
  const { L, h, w, t } = p, fw = Math.max(t * 1.3, 10);
  if (h < t + 6) throw new Error('Poignée trop basse pour cette épaisseur');
  const r = p.style === 'arch' ? Math.min(h - 0.5, L / 2) * 0.95 : t * 0.7;
  const outer = rrect(T, L + fw, 2 * h, r), inner = rrect(T, L - fw, 2 * (h - t), Math.max(r - t, 0.5));
  let cs = T(T(outer.subtract(inner)).intersect(T(M.CrossSection.square([L * 2, h + 1]).translate([-L, 0]))));
  cs = soften(T, cs, 0, 0.8);
  let hd = slabZ(T, cs, w);
  for (const x of [-L / 2, L / 2]) {
    hd = T(hd.subtract(rod(T, [x, -1, w / 2], [x, Math.min(h - t * 0.35, 14), w / 2], 1.7, 32)));
    if (p.fix === 'nut') hd = T(hd.subtract(rod(T, [x, -0.01, w / 2], [x, 3.6, w / 2], 7.3 / Math.sqrt(3), 6)));
  }
  return [['Poignée ' + L + ' mm', keep(hd)]];
}

// ---------- pied / patin ----------
function genFoot(p, T, keep) {
  const { D, D2, H, dh } = p, k = D2 / D;
  let f = p.shape === 'square' ? T(M.Manifold.extrude(rrect(T, D, D, D * 0.12), H, 0, 0, [k, k])) : T(M.Manifold.cylinder(H, D / 2, D2 / 2, 128));
  if (p.pad > 0) f = T(f.subtract(cylZ(T, Math.min(p.pad, D - 3) / 2, 1.6, -0.01, 96)));
  const z0 = p.pad > 0 ? 1.6 : 0;
  if (p.screw === 'cs') {
    f = T(f.subtract(cylZ(T, dh / 2 + 0.15, H + 2, -1, 48)));
    f = T(f.subtract(T(M.Manifold.cylinder(dh * 0.6, dh + 0.3, dh / 2 + 0.15, 48).translate([0, 0, z0 - 0.01]))));
    if (z0 > 0) f = T(f.subtract(cylZ(T, dh + 0.3, z0 + 0.02, -0.01, 48)));
  } else if (p.screw === 'insert') f = T(f.subtract(cylZ(T, dh / 2 + 0.1, H - 3 + 0.01, 3, 48)));
  return [['Pied', keep(f)]];
}

// ---------- embout de tube ----------
function genCap(p, T, keep) {
  const { D, d, t, L } = p, sq = p.shape === 'square';
  if (d >= D) throw new Error('L’intérieur doit être plus petit que l’extérieur');
  const sect = (s) => (sq ? rrect(T, s, s, Math.min(1.5, s / 6)) : circ(T, s / 2, 128));
  // chapeau avec bord chanfreiné (posé côté chapeau sur le plateau)
  const c = Math.min(1, t / 3);
  let cap = T(T(M.Manifold.extrude(sect(D), t - c)).add(T(T(M.Manifold.extrude(sect(D), c, 0, 0, [(D - 2 * c) / D, (D - 2 * c) / D])).translate([0, 0, t - c]))));
  cap = T(cap.rotate([180, 0, 0]).translate([0, 0, t]));
  const ins = d - 0.2, wall = Math.max(1.6, d * 0.1);
  let plug = T(T(M.Manifold.extrude(sect(p.fins === 'yes' ? ins - 0.8 : ins), L)).translate([0, 0, t - 0.01]));
  if (p.fins === 'yes') {
    const nf = Math.max(1, Math.floor((L - 1) / 3.5));
    for (let i = 0; i < nf; i++) {
      const z = t + 0.5 + i * 3.5, s0 = (ins + 0.7) / (ins - 0.8);
      plug = T(plug.add(T(T(M.Manifold.extrude(sect(ins - 0.8), 3, 0, 0, [1 / s0, 1 / s0])).scale([s0, s0, 1])).translate([0, 0, z])));
    }
  }
  if (d - 2 * wall > 3) plug = T(plug.subtract(T(T(M.Manifold.extrude(sect(d - 2 * wall - 0.8), L + 1)).translate([0, 0, t + 0.8]))));
  return [['Embout', keep(T(cap.add(plug)))]];
}

// ---------- bride de tube ----------
function genClamp(p, T, keep) {
  const { d, w, t, dh } = p, r = d / 2 + 0.2, n = Math.round(p.n) === 1 ? 1 : 2;
  const tab = r + t + dh * 1.4 + 1.5;
  const ring = T(T(circ(T, r + t, 128).subtract(circ(T, r, 128))).translate([0, r]));
  const half = T(M.CrossSection.square([1e3, 1e3]).translate([-500, 0]));
  const tabs = T(T(M.CrossSection.square([n === 2 ? 2 * tab : tab + r, t]).translate([n === 2 ? -tab : -r, 0])).subtract(T(circ(T, r, 128).translate([0, r]))));
  let cs = soften(T, T(T(ring.add(tabs)).intersect(half)), t * 0.6);
  cs = T(cs.subtract(T(circ(T, r, 128).translate([0, r]))));
  let c = slabZ(T, cs, w);
  for (const sx of n === 2 ? [-1, 1] : [1]) {
    const x = sx * (r + t + dh * 0.7 + 0.75);
    c = T(c.subtract(rod(T, [x, -1, w / 2], [x, t + 1, w / 2], dh / 2 + 0.15, 32)));
    c = T(c.subtract(rod(T, [x, t - dh * 0.5, w / 2], [x, t + 0.02, w / 2], dh / 2 + 0.15, 32, dh + 0.2)));
  }
  return [['Bride Ø' + fmtN(d), keep(c)]];
}

// ---------- poulie GT2 ----------
function genPulley(p, T, keep) {
  const n = Math.round(p.n), belt = p.belt, bore = p.bore;
  if (n < 10 || n > 120) throw new Error('Entre 10 et 120 dents');
  const PD = (n * 2) / Math.PI, Ro = PD / 2 - 0.254, hb = belt + 1;
  const gaps = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n, cs = Math.cos(a), sn = Math.sin(a);
    gaps.push(T(M.CrossSection.hull([T(circ(T, 0.555, 24).translate([(Ro - 0.195) * cs, (Ro - 0.195) * sn])), T(circ(T, 0.7, 24).translate([(Ro + 0.4) * cs, (Ro + 0.4) * sn]))])));
  }
  const teeth = T(circ(T, Ro, 4 * n).subtract(unionCS(T, gaps)));
  const hub = p.hub > 0 ? p.hub : 0, hubR = Math.max(p.hubD / 2, bore / 2 + 3);
  const fl = p.flange === 'yes', ft = 1, fo = 1.5;
  const parts = [];
  let z = 0;
  if (hub) { parts.push(cylZ(T, hubR, hub + 0.01, 0, 96)); z = hub; }
  if (fl) { parts.push(cylZ(T, Ro + fo, ft + 0.01, z, 96)); z += ft; }
  parts.push(T(T(M.Manifold.extrude(teeth, hb + 0.02)).translate([0, 0, z ? z - 0.01 : 0])));
  z += hb;
  if (fl) { parts.push(T(M.Manifold.cylinder(fo + 0.02, Ro - 0.6, Ro + fo, 96).translate([0, 0, z - 0.01]))); parts.push(cylZ(T, Ro + fo, 0.6, z + fo, 96)); z += fo + 0.6; }
  let pu = T(M.Manifold.union(parts));
  pu = T(pu.subtract(cylZ(T, bore / 2 + 0.1, z + 2, -1, 64)));
  if (hub && p.screw === 'yes') pu = T(pu.subtract(rod(T, [0, 0, hub / 2], [hubR + 1, 0, hub / 2], 1.45, 24)));
  return [['Poulie GT2 ' + n + ' dents', keep(pu)]];
}

// ---------- crémaillère ----------
function genRack(p, T, keep) {
  const { m, L, w, h, gap } = p, a = (p.pa * Math.PI) / 180, pitch = Math.PI * m, pl = h + 1.25 * m;
  const s = (pitch / 2 - gap) / 2, ta = Math.tan(a), nt = Math.floor(L / pitch);
  if (nt < 1) throw new Error('Trop court pour ce module');
  const parts = [T(M.CrossSection.square([L, pl - 1.25 * m]))];
  for (let i = 0; i < nt; i++) {
    const x = (L - nt * pitch) / 2 + pitch * (i + 0.5), y0 = pl - 1.25 * m - 0.01, y1 = pl + m, b0 = s + 1.25 * m * ta, b1 = Math.max(0.1, s - m * ta);
    parts.push(poly(T, [[x - b0, y0], [x + b0, y0], [x + b1, y1], [x - b1, y1]]));
  }
  let cs = T(unionCS(T, parts).intersect(T(M.CrossSection.square([L, pl + m + 1]))));
  let r = T(T(M.Manifold.extrude(cs, w)).translate([-L / 2, 0, 0]));
  const nh = Math.round(p.holes), dh = 3.4;
  if (nh && h >= dh + 2.4) for (let i = 0; i < nh; i++) { const x = -L / 2 + (L * (i + 0.5)) / nh; r = T(r.subtract(rod(T, [x, -1, w / 2], [x, h * 0.75, w / 2], dh / 2, 32))); }
  return [['Crémaillère module ' + fmtN(m), keep(r)]];
}

// ---------- pince à sac ----------
function genBagclip(p, T, keep) {
  const { L, d, t, bag } = p, r = d / 2, flat = r * 0.25;
  const rodCS = T(circ(T, r, 64).intersect(T(M.CrossSection.square([d + 2, d + 2]).translate([-r - 1, -r + flat]))));
  const rodS = T(T(alongX(T, rodCS, L)).translate([-L / 2, 0, r - flat]));
  const ri = r + bag + 0.15, ro = ri + t, open = 2 * r * 0.72;
  let ccs = T(T(circ(T, ro, 96).subtract(circ(T, ri, 96))).subtract(T(M.CrossSection.square([open, ro + 1]).translate([-open / 2, 0]))));
  ccs = T(ccs.intersect(T(M.CrossSection.square([2 * ro + 2, 2 * ro]).translate([-ro - 1, -ro + flat * 0.6]))));
  ccs = soften(T, ccs, 0, 0.3);
  let clip = T(T(alongX(T, ccs, L - 4)).translate([-L / 2 + 2, 2 * ro + 8, ro - flat * 0.6]));
  // poignée : petite languette au bout pour tirer le clip
  clip = T(clip.add(T(box(T, L / 2 - 2, L / 2 + 4, 2 * ro + 8 - ro * 0.7, 2 * ro + 8 + ro * 0.7, 0, 2))));
  return [['Tige', keep(rodS)], ['Clip', keep(clip)]];
}

// ---------- lithophane ----------
function b64ToBytes(s) {
  if (typeof atob === 'function') { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return Uint8Array.from(Buffer.from(s, 'base64'));
}
// image d'exemple : coucher de soleil sur les montagnes (luminosité 0..1)
function demoLum(u, v) {
  const sky = 0.35 + 0.55 * v;
  const sun = Math.hypot(u - 0.66, v - 0.58) < 0.12 ? 1 : 0;
  const glow = Math.max(0, 1 - Math.hypot(u - 0.66, v - 0.58) / 0.35) * 0.25;
  const m1 = 0.38 + 0.12 * Math.sin(u * 7.5) + 0.06 * Math.sin(u * 19 + 1), m2 = 0.22 + 0.08 * Math.sin(u * 11 + 2) + 0.04 * Math.sin(u * 31);
  if (v < m2) return 0.08;
  if (v < m1) return 0.28 + 0.1 * Math.sin(u * 40) * Math.sin(v * 30);
  return Math.min(1, sky + glow + sun);
}
function genLitho(p, T, keep) {
  const { W, tmin, tmax, border: bd } = p, res = Math.max(0.25, +p.res || 0.4);
  if (tmax <= tmin) throw new Error('L’épaisseur forte doit dépasser la fine');
  let iw = 4, ih = 3, px = null;
  if (p.img && p.img.d) { iw = p.img.w; ih = p.img.h; px = b64ToBytes(p.img.d); }
  const Hm = (W * ih) / iw;
  const nx = Math.min(400, Math.max(8, Math.round(W / res) + 1)), nz = Math.min(400, Math.max(8, Math.round(Hm / res) + 1));
  const lum = (u, v) => {
    if (!px) return demoLum(u, v);
    const x = u * (iw - 1), y = (1 - v) * (ih - 1), x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(iw - 1, x0 + 1), y1 = Math.min(ih - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const g = (a, b) => px[b * iw + a] / 255;
    return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
  };
  const curved = p.shape === 'curved', Rc = W / (Math.PI * 0.55);
  const place = (x, y, z) => {
    if (!curved) return [x - W / 2, y, z];
    const th = (x - W / 2) / Rc, rr = Rc - y;
    return [rr * Math.sin(th), Rc - rr * Math.cos(th), z];
  };
  const verts = [], tris = [];
  const F = (i, k) => i * nz + k, B = (i, k) => nx * nz + i * nz + k;
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) verts.push(place((W * i) / (nx - 1), 0, (Hm * k) / (nz - 1)));
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const x = (W * i) / (nx - 1), z = (Hm * k) / (nz - 1);
    const inFrame = x < bd || x > W - bd || z < bd || z > Hm - bd;
    const t = inFrame ? tmax : tmin + (1 - Math.max(0, Math.min(1, lum(x / W, z / Hm)))) * (tmax - tmin);
    verts.push(place(x, -t, z));
  }
  for (let i = 0; i < nx - 1; i++) for (let k = 0; k < nz - 1; k++) {
    tris.push([F(i, k), F(i + 1, k), F(i + 1, k + 1)], [F(i, k), F(i + 1, k + 1), F(i, k + 1)]);
    tris.push([B(i, k), B(i + 1, k + 1), B(i + 1, k)], [B(i, k), B(i, k + 1), B(i + 1, k + 1)]);
  }
  const top = nz - 1, R = nx - 1;
  for (let i = 0; i < nx - 1; i++) {
    tris.push([F(i + 1, 0), F(i, 0), B(i, 0)], [F(i + 1, 0), B(i, 0), B(i + 1, 0)]);
    tris.push([F(i, top), F(i + 1, top), B(i + 1, top)], [F(i, top), B(i + 1, top), B(i, top)]);
  }
  for (let k = 0; k < nz - 1; k++) {
    tris.push([F(0, k), F(0, k + 1), B(0, k + 1)], [F(0, k), B(0, k + 1), B(0, k)]);
    tris.push([F(R, k + 1), F(R, k), B(R, k)], [F(R, k + 1), B(R, k), B(R, k + 1)]);
  }
  let lit = T(meshSolid(verts, tris));
  if (!curved) {
    const foot = box(T, -W / 2, W / 2, -tmax - 8, 8, 0, 3);
    lit = T(T(lit.translate([0, 0, 3])).add(foot));
  }
  return [['Lithophane', keep(lit)]];
}

// Construit les pièces d'un assistant : [[nom, Manifold], ...] (l'appelant libère)
export function buildGen(kind, raw, scope) {
  const def = GENS[kind];
  if (!def) throw new Error('Assistant inconnu');
  const p = {};
  for (const [k, , dv, opts] of def.fields) {
    const v = raw[k] ?? dv;
    if (opts === 'image') p[k] = v || null;
    else if (opts === 'text') p[k] = String(v ?? '');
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
    const f = { box: genBox, screw: genScrew, hinge: genHinge, gear: genGear, spacer: genSpacer, bracket: genBracket, bin: genBin, drawer: genDrawer, vase: genVase, sign: genSign, stand: genStand, honey: genHoney, hook: genHook, clip: genClip, knob: genKnob, spring: genSpring, pipe: genPipe, dice: genDice, tolerance: genTolerance, jar: genJar, holder: genHolder, handle: genHandle, foot: genFoot, cap: genCap, clamp: genClamp, pulley: genPulley, rack: genRack, bagclip: genBagclip, litho: genLitho }[kind];
    return f(p, T, keep);
  } finally { free(); }
}
