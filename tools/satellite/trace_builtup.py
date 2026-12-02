#!/usr/bin/env python3
"""Zones bâties et lieux nommés d'Aït Baha, relevés sur une capture satellite (vue Google Maps).

    python tools/satellite/trace_builtup.py [tools/data/satellite_google.png]

La capture elle-même n'est pas versionnée (tools/data/ est ignoré) : seuls les relevés dérivés le sont.

1. Calage : les rues grises de la capture sont détectées, puis on cherche l'échelle, la rotation et le décalage qui
   posent le mieux les rues OSM de city.json dessus (recherche globale puis affinage).
2. Bâti : forêt aléatoire entraînée sur des zones repérées à l'œil dans CETTE capture (rectangles BUILT / EMPTY,
   en pixels), sur des indices de couleur et de texture ; lissage, petits îlots retirés.
3. Lieux : les épingles de la capture (pointe de l'épingle, en pixels) converties en mètres est/nord.

Écrit, dans tools/satellite/ :
- builtup.png : masque bâti, 1 px = 1 m, (0,0) = coin nord-ouest de la carte du jeu ;
- alleys.png  : rues visibles sur la capture (y compris celles absentes d'OSM), amincies, même grille ;
- satellite.json : grille + calage ; places.json : lieux nommés ;
et tools/data/satellite_check.png (non versionné : contient la capture) : bâti détecté, en rose, sur la capture.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy import optimize
from sklearn.ensemble import RandomForestClassifier

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

# zones repérées à l'œil sur la capture (x0, y0, x1, y1 en pixels)
BUILT = [(480, 330, 520, 370), (600, 300, 640, 340), (660, 420, 700, 460), (700, 520, 740, 560), (520, 560, 560, 590),
         (330, 270, 370, 300), (440, 190, 480, 230), (930, 700, 990, 760), (230, 740, 290, 790), (640, 170, 680, 200),
         (580, 250, 620, 290), (420, 360, 460, 390), (740, 160, 790, 200), (540, 420, 580, 450), (600, 560, 640, 590)]
EMPTY = [(870, 380, 950, 460), (400, 20, 480, 70), (850, 40, 950, 110), (20, 220, 90, 290), (60, 330, 130, 390),
         (100, 170, 200, 200), (410, 540, 470, 600), (600, 720, 700, 790), (740, 690, 800, 740), (820, 500, 880, 560),
         (130, 720, 190, 780), (250, 625, 285, 660), (880, 560, 960, 640), (170, 380, 230, 420), (680, 30, 740, 70),
         (560, 690, 620, 740), (500, 700, 540, 740), (820, 420, 860, 470), (900, 260, 960, 300),
         (320, 40, 380, 90), (650, 0, 720, 50), (560, 100, 620, 150), (240, 30, 280, 60), (760, 0, 820, 50)]

# lieux nommés de la capture : (nom, catégorie, x, y de la pointe de l'épingle)
PLACES = [
    ("Pharmacie Adrar", "pharmacy", 396, 372),
    ("PSM Market Ait Baha", "supermarket", 646, 424),
    ("Souk Arbaa Ait Baha", "marketplace", 437, 534),
    ("Café de Paris", "cafe", 852, 205),
    ("Centre de Conseil Agricole d'Ait Baha", "government", 170, 556),
    ("Cimetière", "grave_yard", 795, 731),
    ("Centre d'Aït Baha", "town_centre", 641, 522),
]
# noms des grandes rues (étiquettes de la capture) : points (x, y) le long de chaque rue
STREETS = [
    ("Avenue Mohammed V", [(190, 570), (270, 505), (350, 440), (420, 385), (480, 330)]),
    ("Route P1011", [(530, 285), (600, 245), (660, 215), (712, 188), (85, 560), (40, 600)]),
    ("Route P1013", [(272, 715), (250, 650), (300, 770)]),
    ("Route R105", [(640, 40), (700, 100), (790, 165), (880, 210), (960, 240)]),
]


def label_mask(im):
    """Étiquettes et épingles de la carte (texte blanc, pictos saturés) : ni bâti ni rue."""
    mx, mn = im.max(2), im.min(2)
    return nd.binary_dilation((mn > 215) | (((mx - mn) > 90) & (mx > 150)), iterations=3)


def road_mask(im):
    mx, mn = im.max(2), im.min(2)
    grey = ((mx - mn) < 14) & (mx > 120) & (mx < 215)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    yellow = (r > 200) & (g > 170) & (r - b > 45)            # route nationale (jaune)
    return grey, yellow


def register(grey, roads):
    """(m par pixel, x0, y0, rotation) : pixel = (x0, y0) + R(rot) · (e, -n) / s."""
    dt = nd.distance_transform_edt(~grey)
    H, W = grey.shape
    pts = []
    for rd in roads:
        P = np.asarray(rd["pts"], float)
        for a, b in zip(P[:-1], P[1:]):
            n = max(1, int(np.hypot(*(b - a)) / 3))
            pts.extend(a + (b - a) * t for t in np.linspace(0, 1, n, endpoint=False))
    pts = np.asarray(pts)

    def tf(p, P):
        s, cx, cy, th = p
        c, sn = np.cos(th), np.sin(th)
        x, y = P[:, 0] / s, -P[:, 1] / s
        return cx + c * x - sn * y, cy + sn * x + c * y

    def score(p):
        x, y = tf(p, pts)
        ok = (x >= 0) & (x < W - 1) & (y >= 0) & (y < H - 1)
        if ok.sum() < 800:
            return 0.0
        return float((dt[y[ok].astype(int), x[ok].astype(int)] <= 3).sum() / len(pts))

    cands = []
    for s in np.arange(0.7, 2.4, 0.05):
        for th in np.radians([-4, -2, 0, 2, 4]):
            for cx in range(0, W, 15):
                for cy in range(0, H, 15):
                    sc = score([s, cx, cy, th])
                    if sc > 0.25:
                        cands.append((sc, [s, cx, cy, th]))
    cands.sort(key=lambda c: -c[0])
    best = min((optimize.minimize(lambda p: -score(p), c[1], method="Nelder-Mead", options={"xatol": 1e-3, "maxiter": 800})
                for c in cands[:10]), key=lambda o: o.fun)
    return list(map(float, best.x)), -best.fun


def classify(im, grey, yellow, labels):
    H, W, _ = im.shape
    g = im.mean(2)
    F = []
    for sc in (3, 9, 21):
        for k in range(3):
            F.append(nd.uniform_filter(im[..., k], sc))
        m = nd.uniform_filter(g, sc)
        F.append(np.sqrt(np.maximum(nd.uniform_filter(g * g, sc) - m * m, 0)))
    gm = np.hypot(nd.sobel(g, 1), nd.sobel(g, 0))
    for sc in (5, 11, 21):
        F.append(nd.uniform_filter(gm, sc))
    dark = (g < 70).astype(float)
    for sc in (5, 11):
        F.append(nd.uniform_filter(dark, sc))
    F.append(nd.uniform_filter(im[..., 0] - im[..., 2], 9))
    X = np.stack(F, -1).reshape(-1, len(F))
    y = np.full((H, W), -1)
    for rects, v in ((BUILT, 1), (EMPTY, 0)):
        for x0, y0, x1, y1 in rects:
            y[y0:y1, x0:x1] = v
    idx = np.flatnonzero(((y >= 0) & ~grey & ~yellow & ~labels).ravel())
    clf = RandomForestClassifier(n_estimators=80, max_depth=12, min_samples_leaf=20, n_jobs=-1, random_state=0)
    clf.fit(X[idx], y.ravel()[idx])
    p = nd.uniform_filter(clf.predict_proba(X)[:, 1].reshape(H, W), 5)
    built = (p > 0.5) & ~nd.binary_dilation(yellow, iterations=2) & ~labels
    # toits jointifs : on bouche les petits trous (ombres, cours) et les coupures laissées par les étiquettes
    built = nd.binary_closing(built, iterations=2)
    holes = nd.binary_fill_holes(built) & ~built
    hl, hn = nd.label(holes)
    hs = nd.sum(holes, hl, range(1, hn + 1))
    built |= np.isin(hl, 1 + np.flatnonzero(hs < 40))
    lab, n = nd.label(built)
    sizes = nd.sum(built, lab, range(1, n + 1))
    built &= np.isin(lab, 1 + np.flatnonzero(sizes >= 120))          # îlots < ~250 m² retirés
    return built


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "tools" / "data" / "satellite_google.png"
    city = json.loads((ROOT / "city.json").read_text(encoding="utf-8"))
    he, hn = city["meta"]["half"]
    im = np.asarray(Image.open(src).convert("RGB")).astype(float)
    H, W, _ = im.shape
    grey, yellow = road_mask(im)
    labels = label_mask(im)
    grey &= ~labels
    (s, cx, cy, th), sc = register(grey, city["roads"])
    print(f"calage : {s:.4f} m/px, origine du jeu au pixel ({cx:.1f}, {cy:.1f}), rotation {np.degrees(th):.2f}°, "
          f"{sc * 100:.0f} % des rues OSM tombent sur une rue de la capture")
    built = classify(im, grey, yellow, labels)

    # rééchantillonnage sur la grille du jeu : 1 m, (0, 0) = coin nord-ouest
    nx, ny = int(np.ceil(2 * he)), int(np.ceil(2 * hn))
    E, N = np.meshgrid(-he + np.arange(nx) + 0.5, hn - np.arange(ny) - 0.5)
    c, sn = np.cos(th), np.sin(th)
    px = cx + (c * E / s - sn * (-N) / s)
    py = cy + (sn * E / s + c * (-N) / s)
    inside = (px >= 0) & (px < W) & (py >= 0) & (py < H)
    pxi, pyi = np.clip(px.astype(int), 0, W - 1), np.clip(py.astype(int), 0, H - 1)
    b_game = built[pyi, pxi] & inside
    # rues de la capture amincies d'1 px de chaque côté (Google les dessine plus larges que nature) : ~5–8 m
    a_game = nd.binary_erosion(grey | yellow)[pyi, pxi] & inside
    Image.fromarray((b_game * 255).astype(np.uint8)).save(HERE / "builtup.png", optimize=True)
    Image.fromarray((a_game * 255).astype(np.uint8)).save(HERE / "alleys.png", optimize=True)

    def to_en(x, y):
        dx, dy = (x - cx) * s, (y - cy) * s
        e, m = c * dx + sn * dy, -sn * dx + c * dy
        return round(float(e), 2), round(float(-m), 2)

    meta = {"grid": {"res": 1.0, "e0": -he, "n0": hn, "w": nx, "h": ny, "origin": "north-west corner, rows go south"},
            "registration": {"m_per_px": s, "origin_px": [cx, cy], "rotation_deg": float(np.degrees(th)), "osm_match": sc},
            "source": "capture d'écran Google Maps (satellite), non redistribuée", "coverage": float(inside.mean())}
    (HERE / "satellite.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    places = [{"name": n, "kind": k, "pos": list(to_en(x, y))} for n, k, x, y in PLACES]
    streets = [{"name": n, "pts": [list(to_en(x, y)) for x, y in pts]} for n, pts in STREETS]
    (HERE / "places.json").write_text(json.dumps({"places": places, "streets": streets}, ensure_ascii=False, indent=1),
                                      encoding="utf-8")

    chk = im.copy()
    chk[built] = chk[built] * 0.5 + np.array([255, 60, 200]) * 0.5
    Image.fromarray(chk.astype(np.uint8)).save(ROOT / "tools" / "data" / "satellite_check.png")
    print(f"bâti : {b_game.sum() / 1e4:.1f} ha sur la carte ({inside.mean() * 100:.0f} % de la carte couverte par la capture)")
    for p in places:
        print(f"  lieu  {p['name']:<40} {p['pos']}")


if __name__ == "__main__":
    main()
