# Akhettaf n Ait Baha

Jeu d'arcade 3D low-poly jouable dans le navigateur : conduis ton taxi dans les **vraies rues d'Aït Baha (Maroc)**,
récupère les clients qui attendent un peu partout, dépose-les à temps, puis dépense tes dirhams au garage pour
améliorer ton taxi… ou t'offrir un chameau.

![Le taxi dans une rue d'Aït Baha : barre de temps du client à bord, radio, alerte de direction, minimap avec garages et banques](docs/images/gameplay.jpg)

## Nouveautés

| | |
| --- | --- |
| ![Le garage : réparations, véhicules avec aperçu 3D et améliorations](docs/images/garage.jpg) | ![La grande carte : les clients en attente, leur trajet, leur prix et leur catégorie](docs/images/carte.jpg) |
| **Garage** : répare chaque pièce, achète des véhicules et des améliorations (GPS, Flèche, moteur, places, Radio…). | **Grande carte** (<kbd>M</kbd>) : choisis ton client selon la distance, le temps, le prix et sa catégorie. |
| ![Le tableau de bord des dégâts affiche « Va au garage réparer ton taxi ! »](docs/images/degats.jpg) | ![Course à dos de chameau, deux clients à bord](docs/images/chameau.jpg) |
| **Dégâts par pièce**, adoucis : dès 65 %, le jeu te dit d'aller au garage. | **11 véhicules** : tuk-tuk, petit et grand taxi, minibus, chameau, charrette à âne, voiture de rallye… |

![La grande mosquée d'Aït Baha et son minaret, reconstitués dans le jeu](docs/images/mosquee.jpg)

**La grande mosquée d'Aït Baha**, son minaret et son parc, reconstitués d'après une photo et la vue satellite.

## La ville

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

- **Profil de chaque chauffeur** : sur l'écran titre, chacun entre son nom. Sa progression (Banque, véhicules,
  améliorations, dégâts, meilleur score) est gardée d'une partie à l'autre, avec un classement des Banques. Le serveur
  garde les profils dans `.saves/players.json` (non versionné) : le même chauffeur retrouve tout depuis n'importe quel
  PC du réseau. Avec un autre serveur (`python -m http.server`) ou en `file://`, le profil est gardé dans le navigateur.
  Un ancien portefeuille (version d'avant la Banque) devient la Banque de départ du chauffeur.

- Une connexion internet est nécessaire (Three.js est chargé depuis un CDN). Aucun build, aucune installation.
- La carte est fournie dans `city.js` / `city.json` : aucun appel à une API pendant le jeu.
- **Double-clic sur `index.html`** (`file://`) : le jeu tourne, mais **sans les piétons** (le navigateur bloque le
  chargement des modèles `.glb`). L'écran titre l'indique et rappelle la commande ci-dessus.

## Règles

- **Des clients attendent un peu partout** (2 à 8 à la fois), chacun sous une colonne de lumière de la couleur de sa
  **catégorie** : vert, jaune, rouge (plus pressé, mieux payé) et, rarement, **shiny** arc-en-ciel (×10). Choisis-les
  sur la minimap ou la grande carte. Un client qui attend trop longtemps s'en va (anneau de patience).
- Arrête-toi dans la colonne : le client rejoint la portière et monte. Dépose-le ensuite dans l'**anneau à damier**,
  sous la flèche blanche. Avec l'amélioration Places, prends-en plusieurs à la fois (**covoiturage**, +50 % par client
  à bord) ; certains attendent en **groupe**.
- Environ une course sur deux mène à un **vrai lieu** d'Aït Baha : pharmacies, cafés, Hôtel Al Adarissa, Terminus, TOTAL…
- Le **chrono démarre quand le client monte**, calculé sur la distance par les rues et les virages (plus serré au fil
  de la partie) : arrive trop tard et la partie est perdue.
- **Chaque choc contre un bâtiment ou une voiture abîme un peu le taxi**, d'autant plus que tu roules vite : un choc à
  l'avant touche le moteur (vitesse max), sur le côté la direction (le volant tire d'un côté), à l'arrière les freins ;
  la carrosserie prend tous les coups (bosses et fumée, sans effet sur la conduite). Les dégâts sont **deux fois plus
  faibles** que dans Akhettaf : dès **65 %** sur une pièce, le jeu te dit d'**aller au garage** ; une pièce à 100 % et la partie est perdue.
- **Les dégâts restent d'une partie à l'autre** (une pièce à 100 % repart à 90 %) : répare-les au garage.
- **Tombe dans l'oued** et la partie est perdue : traverse par le pont.
- Touche un piéton : **−5 Dhs** (personne n'est blessé, il recule d'un pas) ; au-dessus de 15 km/h, la partie est perdue.
- Hors des routes, on roule au ralenti, sauf le chameau (pleine vitesse) et la charrette à âne (un peu ralentie) ;
  en montée on ralentit, en descente on accélère.
- Le revêtement compte : vitesse max 100 % sur la route principale, 90 % dans les rues, 75 % sur les pistes (et moins d'adhérence en virage).
- Tarif : 10 Dhs + 0,08 Dhs par mètre (+1 Dhs par virage) ; pourboire jusqu'à +50 % si tu arrives vite.
- **Frôle** une voiture ou un piéton à vive allure sans le toucher, un client à bord : pourboire en plus.
- **Klaxon** (Espace) : les voitures devant se rangent, les piétons regagnent le trottoir. Le **Klaxon fou** (garage)
  dégage tout autour du taxi pendant 2,5 s.
- **Argent** : chaque partie commence sans argent en poche. Ce que tu ne déposes pas à la Banque est perdu à la fin.
- **Stars** ⭐ : gagnées en covoiturage et avec les clients shiny, elles débloquent les niveaux du haut des améliorations.
- **Garages** (zone bleue, taxi vide) : réparations et améliorations (GPS, Flèche, moteur, pneus, places, **Radio**…),
  payées avec l'argent en poche puis la Banque. **Banques** (zone orange) : dépose ton argent, sinon il est perdu à la
  fin de la partie ; +5 % d'intérêts à chaque fin de partie.
- **Radio** : l'amélioration Radio du garage allume la radio du taxi (<kbd>R</kbd> : allumer / éteindre, <kbd>T</kbd> :
  changer de station) et fait venir plus de clients.
- **Véhicules** : tu commences en tuk-tuk ; au garage, achète petit taxi, grand taxi, minibus, chameau, charrette
  à âne, camion de glaces, ambulance, voiture de rallye… chacun a sa vitesse, ses places et ses défauts (le tuk-tuk
  penche, l'âne refuse parfois d'avancer, le chameau crache), et garde ses propres dégâts.

## Contrôles

| Touche | Action |
| --- | --- |
| Z / W ou ↑ | Accélérer |
| S ou ↓ | Freiner, puis marche arrière |
| Q / A, D ou ← → | Tourner |
| Espace | Klaxon (plus fort avec le Klaxon fou, au garage) |
| R | Radio : allumer / éteindre (amélioration Radio) |
| T | Radio : changer de station |
| M ou clic sur la minimap | Grande carte des clients |
| Échap | Pause |

## À l'écran

- **Minimap** (en bas à gauche) : carte tournante centrée sur le taxi, les clients qui attendent (couleur de leur
  catégorie), les destinations numérotées, les garages (« G ») et les banques (« $ »), le **tracé GPS** (amélioration)
  et les autres voitures (amélioration Trafic). Le « N » indique le nord.
- **Flèche** au-dessus du taxi vers la cible (amélioration du garage), **barre de temps** de chaque client à bord, **argent**, vitesse et nom de la rue.
- **Dégâts** (en bas à droite, au-dessus de la vitesse) : le taxi vu de dessus, chaque pièce verte (< 40 %), jaune (< 75 %) ou rouge ; « Va au garage » dès 65 %.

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
(densité, distances), `TRAFFIC` (`COUNT` voitures, vitesses). En cas de saccades, baisse `count` / `COUNT`.

## La carte

Zone de 1,4 km × 1,2 km (bbox S 30.06492, W -9.16189, N 30.07565, E -9.14734), générée par `tools/build_city.py` :

| Couche | Source | Réel ? |
| --- | --- | --- |
| Rues, pont, oued, sols, lieux | OpenStreetMap | Réel |
| Relief | Copernicus DEM GLO-30, lissé, grille 5 m | Réel (534–667 m) |
| Bâtiments | 6 bâtiments OSM + **3 270 générés** là où la vue satellite montre du bâti (îlots, ruelles, places vides comme sur la photo ; rien le long de l'oued ni dans le rond-point) | Emprise réelle, maisons **approximées** (la photo ne distingue pas chaque maison) |
| Hauteurs des bâtiments | R+2 en moyenne, comme à Aït Baha (R+1 20 %, R+2 60 %, R+3 20 %, annexes en R+0/R+1) | Approximé |
| Lieux | 12 lieux OSM + 4 relevés sur la vue satellite (PSM Market, Souk Arbaa, Café de Paris, Cimetière…), noms des grandes rues (Av. Mohammed V, P1011, R105) | Réel |
| Grande mosquée | Salle, minaret et parc modélisés d'après une photo et la vue satellite, textures générées | Reconstitué |
| Arbres | Arbres OSM + semis selon le sol (champs, vergers, cours), jamais sur une route | Approximé |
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
- **Règles pures** dans `rules.js` (tarifs, chronos, dégâts, Banque, améliorations, véhicules…), sans Three.js ni DOM,
  testées sous Node : `node --test "tests/*.test.js"`. Vocabulaire du jeu : [`GLOSSARY.md`](GLOSSARY.md).

## Crédits

- © OpenStreetMap contributors (ODbL)
- Relief : produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
- Bâtiments générés là où une vue satellite montre du bâti
- Textures : générées avec Higgsfield
- Road textures: generated with Higgsfield
- Taxi model: generated with Higgsfield (SAM 3D)
- Characters: generated with Higgsfield (GPT Image, SAM 3D, Meshy rigging)

## Remerciements

Merci à **[davfrt](https://github.com/davfrt)** pour le développement des fonctionnalités de la version roguelite
([Akhettaf-n-Ait-Baha](https://github.com/davfrt/Akhettaf-n-Ait-Baha)) reprises ici : garages et améliorations,
Banque et intérêts, véhicules, dégâts par pièce, grande carte, covoiturage et groupes, catégories de clients,
frôlements, Klaxon fou, et les règles testées de `rules.js`.
