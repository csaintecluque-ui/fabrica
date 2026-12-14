# Fabrica

CAO simple pour l'impression 3D, dans le navigateur (PC, tablette, iPhone), hors ligne.

- Esquisses contraintes façon Fusion : lignes, arcs, rectangles, cercles, fentes, polygones, texte, main levée, photo calibrée avec détourage automatique.
- Cotes pilotantes et paramètres nommés (`largeur/2 + 3`).
- Extrusion par zones choisies, révolution, tirer une face, trou, congés et chanfreins, coque, miroir, réseau, déplacement / pose à plat.
- **Assistants** : boîte à couvercle (emboîtable ou coulissant), vis et écrou filetés ISO, charnière imprimée montée, engrenage et pignon, entretoises, équerre — tout reste modifiable.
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
