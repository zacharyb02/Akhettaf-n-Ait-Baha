# Radio du taxi

Déposer ici les deux stations (lues en boucle pendant la conduite) :

- `1.mp3` : Amarg Aqbur
- `2.mp3` : Radio Tamazight

Touches en jeu : **R** allume / éteint la radio, **T** change de station.
Noms, fichiers et volume : objet `RADIO` dans `index.html`. Un fichier absent est signalé dans le HUD, le jeu continue.

Le départ au hasard demande un serveur qui accepte les requêtes « Range » : c'est le cas de `tools/serve_lan.py`.
