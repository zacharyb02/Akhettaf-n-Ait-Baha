# tools/ — génération de la carte

`build_city.py` télécharge une fois les données ouvertes (OpenStreetMap via Overpass), les met en cache dans `tools/data/`, et produit :

- `city.json` : la ville (routes, bâtiments, POI) en mètres autour du centre ;
- `city.js` : la même chose sous forme `window.CITY_DATA = …`, pour que `index.html` marche en double-clic (`file://`) ;
- `tools/preview.png` : vue de dessus pour vérifier la carte contre OSM / la vue satellite.

## Aït Baha (carte actuelle)

```bash
python -m venv tools/.venv
tools/.venv/Scripts/python -m pip install -r tools/requirements.txt   # Windows
tools/.venv/Scripts/python tools/build_city.py --bbox 30.06492 -9.16189 30.07565 -9.14734 --fill satellite --out city.json
```

### Bâtiments d'après la vue satellite (`--fill satellite`)

Les zones bâties et les lieux nommés sont relevés sur une capture satellite (vue Google Maps) par
`tools/satellite/trace_builtup.py`. La capture elle-même n'est **pas** versionnée (`tools/data/satellite_google.png`) ;
seuls les relevés le sont, dans `tools/satellite/` :

```bash
tools/.venv/Scripts/python -m pip install scikit-learn
tools/.venv/Scripts/python tools/satellite/trace_builtup.py tools/data/satellite_google.png   # puis build_city.py ci-dessus
```

1. **Calage** : les rues grises de la capture sont posées sur les rues OSM (échelle, rotation, décalage cherchés
   automatiquement) : 1,43 m par pixel, ~80 % des rues OSM tombent sur une rue de la capture.
2. **Bâti** (`builtup.png`, 1 px = 1 m) : forêt aléatoire entraînée sur des zones repérées à l'œil dans la capture
   (rectangles `BUILT` / `EMPTY` du script), étiquettes et épingles de la carte masquées. `tools/data/satellite_check.png` montre le résultat.
3. **Bâtiments** : des parcelles le long des rues OSM (jusqu'à 4 rangs vers l'intérieur de l'îlot), puis les cœurs
   d'îlots, **seulement là où la capture montre du bâti**. Les rues de la capture absentes d'OSM (`alleys.png`)
   restent libres : ce sont des ruelles en terre. Rues désertes, champs, souk, l'intérieur du rond-point et une bande
   de 40 m le long de l'oued (`OUED_CLEAR`, le lit sec est bien plus large que le chenal OSM) restent vides.
4. **Lieux** (`places.json`) : les épingles de la capture (Pharmacie Adrar, PSM Market, Souk Arbaa, Café de Paris,
   Centre de Conseil Agricole, Cimetière, centre d'Aït Baha) et le nom des grandes rues (Avenue Mohammed V, P1011, R105).

La résolution de la capture (~1,4 m) ne permet pas de distinguer chaque maison : l'emprise du bâti est réelle,
le découpage en maisons est généré. Une autre capture se cale de la même façon, mais il faut redéfinir les rectangles
`BUILT` / `EMPTY` et les épingles `PLACES` du script.

**Pourquoi pas des empreintes réelles ?** Aucune source libre d'empreintes satellite ne couvre la ville
(vérifié le 30/11/2026 : VIDA partitions `MAR`, `ESH`, `None` — le fichier `MAR` n'a rien entre 28° et 31° N ;
index Microsoft `dataset-links.csv` ; Overture `2026-11-18.0`, qui n'a que les 7 bâtiments OSM).
Sans capture, `--fill streets` génère des lots (façade 6–11 m, profondeur 8–13 m) le long de toutes les rues de quartier,
hors champs, cimetière, terrain de sport, école et lit de la rivière. Ils sont marqués `"src": "gen"` dans `city.json`.
Si quelqu'un trace les bâtiments d'Aït Baha dans OpenStreetMap, il suffit de relancer le script : les bâtiments OSM
réels remplacent alors les lots générés à cet endroit.

## Une autre ville

Donne soit la boîte englobante (`--bbox S W N E`), soit le centre et la taille (`--lat … --lon … --size 1000`).
Le cache `tools/data/osm.json` est refait automatiquement quand la boîte change.
Deux exécutions sur le même cache donnent un `city.json` identique (le hash est affiché).

## Avancement (voir `OSM_MAP_INTEGRATION.md`)

- [x] Phase 1 : rues OSM, preview, jeu sur les vraies rues (plat)
- [x] Phase 2 : bâtiments + hauteurs — pipeline VIDA en place, mais 0 empreinte pour Aït Baha → lots générés là où la vue satellite montre du bâti (`--fill satellite`)
- [x] Phase 3 : relief Copernicus DEM (grille 5 m lissée, routes drapées, bâtiments en pente, taxi incliné + effet de pente)
- [x] Phase 4 : eau (oued bloquant sauf sur le pont), classes de sol, 829 arbres
- [x] Phase 5 : 12 lieux réels comme destinations (≈ 1 course sur 2), minaret de la mosquée, nom de rue (aucune rue nommée dans OSM pour l'instant)
- [x] Phase 6 : crédits complets (écran titre + ligne permanente), ville en 6 meshes, shaders précompilés,
  qualité adaptative < 50 fps, fenêtres procédurales. Mesuré sur Intel UHD (Edge sans affichage) :
  écran titre prêt en ~1 s (ville construite en ~0,45 s), ~64 fps en jeu, `city.json` 626 Ko.

## Critères d'acceptation (§9)

- [x] Script de bout en bout depuis le cache, sortie identique d'une exécution à l'autre
- [ ] `tools/preview.png` validé par l'utilisateur contre la vraie carte
- [~] Rues réelles, relief réel, oued avec pont franchissable — **mais 0 empreinte `ml`** (pas de couverture libre), bâtiments générés
- [x] Le taxi ne traverse ni bâtiments ni eau (contact = partie perdue, choix de gameplay), suit le terrain
- [x] Destinations vers des lieux réels nommés
- [x] Chargement < 3 s, `city.json` < 5 Mo, ~60 fps mesurés
- [x] Attribution dans le HUD et crédits complets sur l'écran titre
