# Fabrica

CAO simple pour l'impression 3D, dans le navigateur (PC, tablette, iPhone), hors ligne.

- Esquisses contraintes façon Fusion : lignes, arcs, rectangles, cercles, fentes, polygones, texte, main levée, photo calibrée avec détourage automatique.
- Cotes pilotantes et paramètres nommés (`largeur/2 + 3`).
- Extrusion par zones choisies, révolution, tirer une face, trou, congés et chanfreins, coque, miroir, réseau, déplacement / pose à plat.
- **29 assistants** avec aperçu 3D, par catégorie et avec recherche : boîte à couvercle, bac à compartiments empilable, tiroirs et caisson, pot à couvercle vissé, range-piles / porte-outils, vis et écrou ISO, charnière imprimée montée, engrenage, crémaillère, poulie GT2, ressort, bouton/molette, raccords de tuyaux, crochet mural, clip de câbles, bride de tube, poignée de meuble, pied de meuble, embout de tube, entretoises, équerre, vase torsadé, plaque/étiquette à texte, support de téléphone, grille nid d'abeille, pince à sac, **lithophane à partir d'une photo**, dé, test de jeu pour calibrer l'imprimante — tout reste modifiable.
- **Manipulation directe** : toucher une pièce la sélectionne ; on la fait glisser, une flèche la monte ou la descend, avec aimantation pour l'aligner ou l'empiler sur une autre. Anneaux de rotation étiquetés (À plat, Avant / arrière, Gauche / droite ; crans de 15°), boutons +90° pour mettre une pièce debout, pose sur une face, retour à la position de départ, centrage sur le plateau. Copier / coller (Ctrl+C / Ctrl+V), poser au sol, fusionner, soustraire, supprimer.
- **Import STL / 3MF** pour modifier un modèle téléchargé (percer, couper, ajouter, mettre à l'échelle).
- Formes organiques : **lissage** entre contours à différentes hauteurs, **balayage** d'un profil le long d'un chemin, **arrondir toute la pièce**.
- Plusieurs pièces par projet, export **3MF** (une pièce = un objet) ou STL.
- Thème clair / sombre, sauvegarde automatique dans le navigateur.

## Utilisation

Ouvrir `index.html` (ou la page GitHub Pages). Sur iPhone : Partager → « Sur l'écran d'accueil » pour l'installer comme une appli.

## Développement

Le code est dans `source/` :

```bash
cd source
npm install
node build.mjs        # produit dist/fabrica.html et dist/pwa/
```

Copier ensuite le contenu de `source/dist/pwa/` à la racine du dépôt.
