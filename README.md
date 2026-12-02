# Taxi n'Ait Baha

Jeu d'arcade 3D low-poly jouable dans le navigateur : conduis ton taxi dans les **vraies rues d'Aït Baha (Maroc)**,
récupère les passants qui te font signe et dépose-les à temps pour gagner un maximum d'argent.

![Le taxi dans une rue d'Aït Baha, avec le chrono, la minimap et le tracé vers le client](docs/images/gameplay.jpg)

## Aperçu

| | |
| --- | --- |
| ![Un client fait signe au bord du trottoir pendant que le taxi arrive](docs/images/client.jpg) | ![Le taxi suit une voiture à la sortie de la ville](docs/images/route.jpg) |
| **Un client te fait signe** : arrête-toi dans la zone verte, il monte. | **De vraies rues**, des voitures à suivre… et à ne pas accrocher. |
| ![Une passante marche sur le trottoir d'une rue du centre](docs/images/pietons.jpg) | ![Aït Baha vue du ciel : la ville, l'oued et les champs](docs/images/aerien.jpg) |
| **Des passants partout**, qui marchent, traversent et ne t'esquivent pas. | **Aït Baha** reconstituée depuis OpenStreetMap et le relief Copernicus. |

## Lancer le jeu

Depuis le dossier du jeu, lance le serveur du jeu puis ouvre la page :

```bash
python tools/serve_lan.py --local   # ce PC seulement : http://localhost:8000
python tools/serve_lan.py           # + les PC du même réseau local (l'adresse à leur donner s'affiche)
```

- **Portefeuille de chaque joueur** : sur l'écran titre, chacun entre son nom de chauffeur. L'argent gagné à chaque
  partie s'ajoute à ce qu'il avait déjà, partie après partie, avec un classement des chauffeurs. Le serveur garde les
  portefeuilles dans `.saves/players.json` (non versionné) : le même joueur retrouve son argent depuis n'importe quel
  PC du réseau. Avec un autre serveur (`python -m http.server`) ou en `file://`, l'argent est gardé dans le navigateur.

- Une connexion internet est nécessaire (Three.js est chargé depuis un CDN). Aucun build, aucune installation.
- La carte est fournie dans `city.js` / `city.json` : aucun appel à une API pendant le jeu.
- **Double-clic sur `index.html`** (`file://`) : le jeu tourne, mais **sans les piétons** (le navigateur bloque le
  chargement des modèles `.glb`). L'écran titre l'indique et rappelle la commande ci-dessus.

## Règles

- **Balade libre** : tu roules où tu veux, sans chrono. Au fil de la route, des passants te **demandent une course**
  (jusqu'à 3 à la fois, chacun avec sa **zone verte**). Prends-les… ou pas : un client ignoré finit par renoncer.
- Arrête-toi dans une zone verte : le client rejoint la portière et monte. Dépose-le ensuite dans la **zone jaune**.
  Les autres clients prennent un autre taxi, et de nouvelles demandes arrivent après la dépose.
- Environ une course sur deux mène à un **vrai lieu** d'Aït Baha : pharmacies, cafés, Hôtel Al Adarissa, Terminus, TOTAL…
- Le **chrono démarre quand le client monte** : 60 s maximum, calculé sur la distance réelle par les rues. Arrive trop tard et la partie est perdue.
- **Touche un bâtiment ou tombe dans l'oued** et la partie est perdue : traverse par le pont.
- **Accroche une voiture : −10 Dhs.** Touche un piéton : **−5 Dhs** (personne n'est blessé ; il ne s'écarte pas, c'est à toi de l'éviter).
  Les amendes se paient toujours : l'argent de la partie (et le portefeuille) peut passer **sous zéro**.
- Hors des routes, le taxi ne dépasse pas **20 km/h** ; en montée il ralentit, en descente il accélère.
- Le revêtement compte : vitesse max 100 % sur la route principale, 90 % dans les rues, 75 % sur les pistes (et moins d'adhérence en virage).
- Tarif en dirhams : **6 à 25 Dhs** selon la distance de la course par les rues (6 Dhs jusqu'à 150 m, 25 Dhs à partir de 550 m) ; pourboire d'environ 20 % si tu arrives vite.

## Contrôles

| Touche | Action |
| --- | --- |
| Z / W ou ↑ | Accélérer |
| S ou ↓ | Freiner, puis marche arrière |
| Q / A, D ou ← → | Tourner |
| Espace | Frein à main |
| R | Radio : allumer / éteindre |
| T | Radio : changer de station |
| Échap | Pause |

## À l'écran

- **Minimap** (en bas à gauche) : carte tournante centrée sur le taxi, les clients qui attendent (verts) puis la destination (jaune),
  le **tracé GPS** par les rues et les autres voitures (points gris). Le « N » indique le nord.
- **Flèche** au-dessus du taxi vers le client le plus proche puis la destination, **chrono** (pendant une course), **argent**, vitesse et nom de la rue.

## La ville vivante

![Les six habitants d'Aït Baha : homme âgé en djellaba, femme âgée au châle, femme en djellaba bleue, commerçant, étudiante, adolescent au maillot rouge](docs/images/personnages.jpg)

- **60 piétons** marchent sur les trottoirs, traversent aux carrefours, s'arrêtent devant les vitrines et tournent la
  tête vers le taxi. Ils ne s'écartent pas : à toi de les éviter.
- **Les clients sont des piétons** : chacun a un prénom (Lahcen, Fadma, Aicha, Youssef…), rejoint le trottoir,
  fait signe, monte à l'arrière, puis descend à destination et repart à pied.
- **32 voitures** roulent à droite sur le réseau routier, ralentissent dans les virages, freinent derrière le taxi,
  les autres voitures et les piétons, et font demi-tour si la rue reste bouchée.
- Piétons et voitures restent autour du taxi : ceux qui s'éloignent trop réapparaissent derrière la caméra, hors champ.

Réglages dans `index.html` : `NPC_MODELS` (nombre d'instances par personnage, méthode de marche), `PED`
(densité, distances), `TRAFFIC` (`COUNT` voitures, vitesses, `PENALTY`). En cas de saccades, baisse `count` / `COUNT`.

## La carte

Zone de 1,4 km × 1,2 km (bbox S 30.06492, W -9.16189, N 30.07565, E -9.14734), générée par `tools/build_city.py` :

| Couche | Source | Réel ? |
| --- | --- | --- |
| Rues, pont, oued, sols, lieux | OpenStreetMap | Réel |
| Relief | Copernicus DEM GLO-30, lissé, grille 5 m | Réel (534–667 m) |
| Bâtiments | 6 bâtiments OSM + **3 270 générés** là où la vue satellite montre du bâti (îlots, ruelles, places vides comme sur la photo ; rien le long de l'oued ni dans le rond-point) | Emprise réelle, maisons **approximées** (la photo ne distingue pas chaque maison) |
| Hauteurs des bâtiments | R+2 en moyenne, comme à Aït Baha (R+1 20 %, R+2 60 %, R+3 20 %, annexes en R+0/R+1) | Approximé |
| Lieux | 12 lieux OSM + 4 relevés sur la vue satellite (PSM Market, Souk Arbaa, Café de Paris, Cimetière…), noms des grandes rues (Av. Mohammed V, P1011, R105) | Réel |
| Arbres | Semés dans les champs et le long de l'oued | Approximé |
| Façades, toits, minaret | 12 textures générées avec Higgsfield (style Anti-Atlas occidental) | Généré |
| Revêtements | Route principale (2,7 km), rues goudronnées (15,0 km), pistes (1,7 km), carrefours, trottoirs : 6 textures Higgsfield, classe déduite d'OSM (type, `surface`, position en ville) | Généré, classement approximé |
| Taxi | Grand taxi du Souss, modèle 3D généré avec Higgsfield (SAM 3D) | Généré |
| Piétons | 6 personnages générés avec Higgsfield (image → SAM 3D → rig Meshy), marche partagée | Généré |
| Voitures | Berlines, citadines, fourgons, pick-up en boîtes, construits dans le code | Procédural |

Pour régénérer la carte ou l'adapter à une autre ville : voir [`tools/README.md`](tools/README.md).
Sur la minimap, les lieux nommés (pharmacies, cafés, souk…) sont affichés avec leur nom.

## Assets et outils

| Commande | Rôle |
| --- | --- |
| `python tools/textures/process.py` | Textures de façades et de routes (voir [`assets/textures/PROMPTS.md`](assets/textures/PROMPTS.md)) |
| `python tools/models/optimize_taxi.py` | Taxi 3D + `taxi.js` / `textures.js` pour le mode `file://` |
| `python tools/models/inspect_npcs.py` | Inspecte les 6 personnages riggés, compare leurs squelettes → `tools/models/npc_skeletons.txt` |
| `python tools/models/optimize_npcs.py` | `assets/models/npc01–06.glb` (textures WebP 512 px, attributs quantifiés, ≤ 1 Mo chacun) + `npcs.js` |

Les sorties brutes Higgsfield (`assets/models/raw/`, `assets/textures/raw/`) ne sont pas versionnées : elles se
téléchargent depuis `textures_manifest.json`.

**Banc d'essai des personnages** : `tools/models/npc_test.html` (s'ouvre en double-clic) montre les 6 modèles côte à
côte, au repos et en marche selon trois méthodes, avec plateau tournant et squelettes.

## Technique

- `index.html` unique, Three.js 0.160 en module ES via CDN, aucun build.
- **Routes** en 6 meshes (route principale, rues, pistes, patchs de carrefour asphalte / terre, trottoirs), bords
  fondus dans le terrain par le shader.
- **Bâtiments** : un seul mesh à 12 groupes (un draw call par texture), murs construits arête par arête avec des UV en
  mètres (modules de 3,2 m, jamais de porte coupée). Un bâtiment qui ne peut pas être dessiné est signalé dans la
  console (il resterait sinon un mur invisible).
- **Physique arcade** maison ; collisions rectangle orienté contre polygones (bâtiments, oued), séparation par axes
  (voitures), cercle (piétons). Le taxi est poussé hors d'une voiture heurtée : jamais bloqué.
- **Courses** : plus court chemin (Dijkstra) sur le réseau routier pour le chrono et le tracé GPS de la minimap.
- **Piétons** : graphe de trottoirs construit au chargement (deux trottoirs par rue du centre, coupés aux carrefours,
  passages piétons). Un seul clip de marche (npc01) partagé par les 6 squelettes : rotations copiées directement, ou
  recalculées en espace monde pour npc02 dont les axes d'os diffèrent (`walkMode`). Respiration, regard et signe de
  la main ajoutés par code. Animation à pleine cadence sous 80 m, une image sur 3 jusqu'à 200 m, figée au-delà.
- **Voitures** : un mesh par voiture (couleurs par sommet, un draw call), itinéraire tiré au hasard sur le graphe
  routier (tout droit plus probable), suivi de voie lissé, freinage selon la distance à l'obstacle.
- **Qualité adaptative** : ombres 1024 px et résolution 1x si le jeu passe sous 50 fps.

## Crédits

- © OpenStreetMap contributors (ODbL)
- Relief : produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
- Bâtiments générés là où une vue satellite montre du bâti
- Textures : générées avec Higgsfield
- Road textures: generated with Higgsfield
- Taxi model: generated with Higgsfield (SAM 3D)
- Characters: generated with Higgsfield (GPT Image, SAM 3D, Meshy rigging)
