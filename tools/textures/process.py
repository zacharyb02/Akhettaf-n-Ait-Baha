#!/usr/bin/env python3
"""Post-traitement des textures Higgsfield (TEXTURES_AITBAHA.md §4).

Entrée : assets/textures/raw/*.png (sorties Higgsfield, jamais modifiées)
Sortie : assets/textures/*.webp + tools/textures/tile_preview_<nom>.png

    python tools/textures/process.py               # textures de la ville
    python tools/textures/process.py --set mosque  # les 9 textures de la mosquée (MOSQUE_AITBAHA.md §3)

Déterministe : mêmes entrées -> mêmes fichiers.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "assets" / "textures" / "raw"
OUT = ROOT / "assets" / "textures"
PREV = ROOT / "tools" / "textures"

# variantes choisies par l'utilisateur (30/11/2026) : toutes « a »
# kind: "both" = raccord sur les 2 axes, "x" = raccord horizontal seulement
TEXTURES = [
    # nom,                    variante, kind,  taille finale, recadrage,          couleur cible
    ("wall_render_ochre",      "a", "both", (1024, 1024), None,                "#C99A7A"),
    ("wall_render_sand",       "a", "both", (1024, 1024), None,                "#D9C3A0"),
    ("wall_render_terracotta", "a", "both", (1024, 1024), None,                "#B9775A"),
    ("wall_stone",             "a", "both", (1024, 1024), None,                None),
    ("wall_pise",              "a", "both", (1024, 1024), None,                None),
    # 16:9 -> 2:1 en gardant toute la largeur ; rez-de-chaussée : on coupe en haut pour ne pas couper la porte
    ("facade_res_ground",      "a", "x",    (1024, 512),  ("ratio", 2.0, "bottom"), None),
    ("facade_res_upper",       "a", "x",    (1024, 512),  ("ratio", 2.0, "center"), None),
    ("facade_shop_ground",     "a", "x",    (1024, 512),  ("ratio", 2.0, "center"), None),
    # bandes : on garde tout le motif (pas de recadrage), l'étirement vertical est compensé par les UV en jeu
    ("facade_unfinished_top",  "a", "x",    (1024, 256),  None,                None),
    ("trim_parapet",           "a", "x",    (1024, 128),  ("parapet",),        None),
    ("roof_concrete",          "a", "both", (512, 512),   None,                None),
    ("minaret_shaft",          "a", "x",    (512, 1024),  ("ratio", 0.5, "center"), None),
    # routes (ROAD_TEXTURES_AITBAHA.md) — variantes choisies : R1 b, R2 a, R3 a.
    # Bandes 752x1344 (plus larges que 1:2) : pas de recadrage, les bords gauche/droit SONT les bords de la route ;
    # on redimensionne en 512x1024 (étirement vertical de 12 %). Raccord vertical seulement ("y").
    ("road_main_strip",        "b", "y",    (512, 1024),  None,                "asphalt_lines"),
    ("road_street_strip",      "a", "y",    (512, 1024),  None,                "asphalt"),
    ("track_dirt_strip",       "a", "y",    (512, 1024),  None,                "dirt"),
    ("asphalt_tile",           "a", "both", (1024, 1024), None,                "asphalt"),
    ("dirt_tile",              "a", "both", (1024, 1024), None,                "dirt"),
    ("sidewalk_tile",          "a", "both", (1024, 1024), None,                None),
]
ARID = "#c9a97a"          # couleur du sol aride du terrain (OSM_MAP_INTEGRATION.md §7.2)
ASPHALT_LUM = 0.46        # luminance moyenne visée (sRGB) : gris délavé par le soleil, entre 0,42 et 0,50


# --------------------------------------------------------------------------- couleur
def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


M_RGB2XYZ = np.array([[0.4124564, 0.3575761, 0.1804375],
                      [0.2126729, 0.7151522, 0.0721750],
                      [0.0193339, 0.1191920, 0.9503041]])
WHITE = np.array([0.95047, 1.0, 1.08883])


def lin_to_lab(rgb):
    xyz = rgb @ M_RGB2XYZ.T / WHITE
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def lab_to_lin(lab):
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f > 6 / 29, f ** 3, 3 * (6 / 29) ** 2 * (f - 4 / 29)) * WHITE
    return xyz @ np.linalg.inv(M_RGB2XYZ).T


def hex_lin(h):
    return srgb_to_lin(np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=float) / 255)


# --------------------------------------------------------------------------- étapes
def crop(im: Image.Image, spec) -> Image.Image:
    if spec is None or spec[0] != "ratio":
        return im
    _, ratio, anchor = spec
    w, h = im.size
    if w / h < ratio:                        # trop haute : on réduit la hauteur
        nh = round(w / ratio)
        top = {"center": (h - nh) // 2, "bottom": h - nh, "top": 0}[anchor]
        return im.crop((0, top, w, top + nh))
    nw = round(h * ratio)                    # trop large : on réduit la largeur (centré)
    left = (w - nw) // 2
    return im.crop((left, 0, left + nw, h))


def flatten_light(lin: np.ndarray) -> np.ndarray:
    """Divise par un flou gaussien large de la luminance, remultiplie par la moyenne (supprime les dégradés)."""
    lum = lin[..., :3] @ np.array([0.2126, 0.7152, 0.0722])
    sigma = max(lum.shape) / 6
    blur = ndimage.gaussian_filter(lum, sigma, mode="wrap")
    out = lin.copy()
    out[..., :3] = np.clip(lin[..., :3] / np.maximum(blur, 1e-4)[..., None] * lum.mean(), 0, 1)
    return out


def match_color(lin: np.ndarray, target_hex: str) -> np.ndarray:
    lab = lin_to_lab(lin[..., :3])
    tgt = lin_to_lab(hex_lin(target_hex)[None, None, :])[0, 0]
    lab = lab - lab.reshape(-1, 3).mean(0) + tgt    # même moyenne que la couleur cible, écart-type d'origine
    out = lin.copy()
    out[..., :3] = np.clip(lab_to_lin(lab), 0, 1)
    return out


def flatten_light_y(lin: np.ndarray) -> np.ndarray:
    """Bandes de route : on ne corrige que le dégradé dans la longueur (profil des lignes), jamais le profil en
    travers (asphalte sombre au centre, bords sableux clairs)."""
    lum = lin[..., :3] @ np.array([0.2126, 0.7152, 0.0722])
    rows = ndimage.gaussian_filter1d(lum.mean(1), lum.shape[0] / 6, mode="wrap")
    out = lin.copy()
    out[..., :3] = np.clip(lin[..., :3] / np.maximum(rows, 1e-4)[:, None, None] * lum.mean(), 0, 1)
    return out


def match_road(lin: np.ndarray, mode: str) -> np.ndarray:
    """dirt : moyenne ramenée vers le sol aride du terrain, +15 % de chroma pour rester lisible comme une piste.
    asphalt : teinte neutre et luminance moyenne ASPHALT_LUM ; asphalt_lines : idem mais lignes blanches intactes.
    Pour l'asphalte, la correction est pondérée par (1 - « sable ») : les bords sableux gardent leur couleur."""
    out = lin.copy()
    lab = lin_to_lab(lin[..., :3])
    if mode == "dirt":
        tgt = lin_to_lab(hex_lin(ARID)[None, None, :])[0, 0]
        tgt[1:] *= 1.15
        lab = lab - lab.reshape(-1, 3).mean(0) + tgt
        out[..., :3] = np.clip(lab_to_lin(lab), 0, 1)
        return out
    chroma = np.hypot(lab[..., 1], lab[..., 2])
    srgb = lin_to_srgb(lin[..., :3])
    white = (srgb.mean(-1) > 0.72) & (chroma < 12) if mode == "asphalt_lines" else np.zeros(chroma.shape, bool)
    grey = (chroma < 14) & ~white                                   # pixels d'asphalte (référence de la correction)
    w = np.clip(1 - (chroma - 8) / 22, 0, 1) * ~white               # poids : 1 sur l'asphalte, 0 sur le sable / lignes
    shift_ab = -lab[grey][:, 1:].mean(0)                            # neutralise la dominante de couleur
    lab[..., 1:] += w[..., None] * shift_ab
    cur = (lin_to_srgb(lab_to_lin(lab)) @ np.array([0.2126, 0.7152, 0.0722]))[grey].mean()
    lab[..., 0] += w * (ASPHALT_LUM - cur) * 100                    # approx. : 1 point de L ≈ 0,01 de luminance sRGB
    out[..., :3] = np.clip(lab_to_lin(lab), 0, 1)
    return out


def feather(n: int, band: float) -> np.ndarray:
    """1 près des bords, 0 au centre, transition douce sur `band` (fraction de n)."""
    b = max(2, int(n * band))
    d = np.minimum(np.arange(n), np.arange(n)[::-1]).astype(float)
    return np.clip(1 - (d - b * 0.25) / (b * 0.75), 0, 1) ** 1.5


def seam_score(a: np.ndarray, axes) -> float:
    """Écart du raccord : différence bord gauche/droit (haut/bas) MOINS la différence moyenne entre deux colonnes
    (lignes) voisines à l'intérieur. Sur une matière granuleuse, deux colonnes voisines diffèrent déjà de ~10/255 :
    un raccord invisible a donc un excès ~0. Pixels transparents ignorés (prémultiplication par l'alpha)."""
    p = a[..., :3] * a[..., 3:4]
    s = []
    if "x" in axes:
        s.append(np.abs(p[:, 0] - p[:, -1]).mean() - np.abs(np.diff(p, axis=1)).mean())
    if "y" in axes:
        s.append(np.abs(p[0] - p[-1]).mean() - np.abs(np.diff(p, axis=0)).mean())
    return max(s)


AXES = {"both": "xy", "x": "x", "y": "y"}


def make_seamless(a: np.ndarray, kind: str, band: float = 0.12) -> np.ndarray:
    axes = AXES[kind]
    for _ in range(2):
        h, w = a.shape[:2]
        rolled, m = a, np.zeros((h, w))
        if "x" in axes:
            rolled = np.roll(rolled, w // 2, axis=1)
            m = np.maximum(m, feather(w, band)[None, :])
        if "y" in axes:                          # bandes de route : jamais de fondu sur les bords gauche/droit
            rolled = np.roll(rolled, h // 2, axis=0)
            m = np.maximum(m, feather(h, band)[:, None])
        a = a * (1 - m[..., None]) + rolled * m[..., None]
        if seam_score(a, axes) <= 4 / 255:
            break
    return a


def key_parapet(im: Image.Image) -> Image.Image:
    """Le parapet a été généré sur fond gris uni : on le rend transparent (flood-fill depuis le haut et le bas)
    puis on recadre sur la bande utile."""
    a = np.asarray(im.convert("RGB")).astype(float)
    bg = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), axis=0)
    close = np.abs(a - bg).max(-1) < 22
    lab, _ = ndimage.label(close)
    edge = set(np.unique(lab[0])) | set(np.unique(lab[-1]))
    edge.discard(0)
    bgmask = np.isin(lab, list(edge))
    rows = np.where((~bgmask).mean(1) > 0.02)[0]
    alpha = np.where(bgmask, 0, 255).astype(np.uint8)
    rgba = np.dstack([a.astype(np.uint8), alpha])[rows.min():rows.max() + 1]
    return Image.fromarray(rgba, "RGBA")


def tile_preview(img: Image.Image, kind: str, path: Path):
    nx, ny = {"both": (3, 3), "y": (1, 4)}.get(kind, (4, 1) if img.width >= img.height else (4, 2))
    t = img.convert("RGBA")
    if t.width > 512:
        t = t.resize((512, round(512 * t.height / t.width)), Image.LANCZOS)
    canvas = Image.new("RGBA", (t.width * nx, t.height * ny), (255, 0, 255, 255))
    for i in range(nx):
        for j in range(ny):
            canvas.alpha_composite(t, (i * t.width, j * t.height))
    canvas.convert("RGB").save(path, optimize=True)


# --------------------------------------------------------------------------- mosquée (MOSQUE_AITBAHA.md §3)
RENDER = "#E3CC86"   # enduit jaune beurre : même cible pour la salle, le minaret, la lanterne et le portail
# nom,                 kind,   taille finale, recadrage (x0, y0, x1, y1) en px de l'image brute ou None,
#                      verrou de couleur sur l'enduit, alpha au-dessus des merlons
MOSQUE_TEXTURES = [
    # M1 : de l'axe du pilastre gauche (x 14–53) à celui du pilastre droit (x 696–736) : 683 × 1344 ≈ 1:2,
    # deux travées côte à côte reforment un pilastre entier (raccord sans fondu)
    ("mosque_hall_bay",      "x",    (512, 1024), (33, 0, 716, 1344),   True,  False),
    # M2 : recadrage centré 1:2, les filets blancs des bords (x 7–16, 735–744) tombent : angles du fût unis
    ("mosque_minaret_shaft", "y",    (512, 1024), (40, 0, 712, 1344),   True,  False),
    ("mosque_minaret_top",   None,   (512, 1024), (40, 0, 712, 1344),   True,  True),
    # M4 : marges blanches à gauche / droite (x < 29, x > 851) : on recadre sur le mur, sinon elles deviennent transparentes
    ("mosque_lantern",       None,   (512, 683),  (30, 0, 850, 1168),   True,  True),
    ("roof_green_tile",      "both", (1024, 1024), None,                False, False),
    ("eave_green_tile",      "x",    (1024, 128), ("eave",),            False, False),
    ("mosque_portal",        None,   (512, 683),  None,                 True,  False),
    ("plaza_pavers",         "both", (1024, 1024), None,                False, False),
    ("grass_lawn",           "both", (1024, 1024), None,                False, False),
]


def lock_render(lin: np.ndarray, target_hex: str = RENDER):
    """Verrou de couleur : seule la moyenne de l'enduit jaune est ramenée sur la cible (masque doux : teinte jaune,
    chroma > 15, assez clair). Les moulures blanches, grilles et portes gardent leur couleur. Renvoie (image, écart)."""
    lab = lin_to_lab(lin[..., :3])
    chroma = np.hypot(lab[..., 1], lab[..., 2])
    hue = np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    w = np.clip((chroma - 15) / 15, 0, 1) * np.clip((lab[..., 0] - 55) / 10, 0, 1) * ((hue > 60) & (hue < 105))
    if lin.shape[-1] == 4:
        w = w * (lin[..., 3] > 0.5)
    sel = w > 0.9
    tgt = lin_to_lab(hex_lin(target_hex)[None, None, :])[0, 0]
    shift = tgt - lab[sel].mean(0)
    lab = lab + w[..., None] * shift
    out = lin.copy()
    out[..., :3] = np.clip(lab_to_lin(lab), 0, 1)
    return out, shift


def key_sky(rgb: np.ndarray, tol: float = 12) -> np.ndarray:
    """Alpha au-dessus des merlons : remplissage depuis le bord haut sur les pixels quasi blancs (écart <= tol/255
    au fond mesuré sur la première ligne). Les merlons, ombrés (<= 235), arrêtent le remplissage. Alpha érodé d'1 px
    (pas de liseré blanc avec alphaTest)."""
    bg = np.median(rgb[:4].reshape(-1, 3), axis=0)
    near = np.abs(rgb - bg).max(-1) <= tol
    lab, _ = ndimage.label(near)
    top = set(np.unique(lab[0])); top.discard(0)
    sky = np.isin(lab, list(top))
    sky = ndimage.binary_dilation(sky, iterations=1)          # = érosion d'1 px du masque opaque
    return np.where(sky, 0, 255).astype(np.uint8)


def crop_eave(im: Image.Image) -> Image.Image:
    """M6 : la bande (tuiles + corniche) occupe le tiers central sur fond gris. On garde les lignes qui diffèrent
    du fond, sans la bande d'enduit jaune du bas (c'est le mur lui-même en jeu)."""
    a = np.asarray(im.convert("RGB")).astype(float)
    bg = np.median(a[:5].reshape(-1, 3), axis=0)
    rows = np.where((np.abs(a - bg).max(-1) > 20).mean(1) > 0.3)[0]
    y0, y1 = rows.min(), rows.max()
    m = a[y0:y1 + 1].mean(1)
    yellow = np.where((m[:, 0] > 200) & (m[:, 2] < 160))[0]      # enduit : R haut, B bas
    low = yellow[yellow > 0.75 * len(m)]                         # bande jaune du bas (quelques lignes de fondu après)
    if len(low):
        y1 = y0 + int(low.min()) - 1
    return im.crop((0, int(y0), im.width, int(y1) + 1))


def mosque_previews(out: dict, prev: Path):
    """Aperçus de tuilage (M1 ×4 en largeur, M2 ×3 en hauteur, M5/M8/M9 3×3, le reste seul) + planche commune."""
    rep = {"mosque_hall_bay": (4, 1), "mosque_minaret_shaft": (1, 3), "roof_green_tile": (3, 3),
           "plaza_pavers": (3, 3), "grass_lawn": (3, 3), "eave_green_tile": (2, 1)}
    tiles = {}
    for name, img in out.items():
        nx, ny = rep.get(name, (1, 1))
        t = img.convert("RGBA")
        scale = 256 / max(t.width, t.height) if (nx, ny) != (1, 1) else 512 / max(t.width, t.height)
        if name == "eave_green_tile":
            scale = 512 / t.width
        t = t.resize((max(1, round(t.width * scale)), max(1, round(t.height * scale))), Image.LANCZOS)
        c = Image.new("RGBA", (t.width * nx, t.height * ny), (135, 175, 215, 255))   # bleu ciel derrière l'alpha
        for i in range(nx):
            for j in range(ny):
                c.alpha_composite(t, (i * t.width, j * t.height))
        c.convert("RGB").save(prev / f"tile_preview_{name}.png", optimize=True)
        tiles[name] = c.convert("RGB")
    return tiles


def process_mosque():
    OUT.mkdir(parents=True, exist_ok=True)
    out, total = {}, 0
    for name, kind, size, crop_spec, lock, alpha in MOSQUE_TEXTURES:
        src = RAW / f"{name}_a.png"
        if not src.exists():
            print(f"missing {src}", file=sys.stderr)
            sys.exit(1)
        im = Image.open(src).convert("RGB")
        if crop_spec and crop_spec[0] == "eave":
            im = crop_eave(im)
        elif crop_spec:
            im = im.crop(crop_spec)
        rgb = np.asarray(im).astype(float)
        a = np.dstack([rgb / 255, (key_sky(rgb) if alpha else np.full(rgb.shape[:2], 255)) / 255])
        lin = a.copy()
        lin[..., :3] = srgb_to_lin(a[..., :3])
        note = ""
        if kind == "both":
            lin = flatten_light(lin)
        if lock:
            lin, shift = lock_render(lin)
            note = f"render shift dL {shift[0]:+.1f} da {shift[1]:+.1f} db {shift[2]:+.1f}"
        before = after = 0.0
        if kind:
            before = seam_score(lin, AXES[kind])
            # la travée M1 est coupée dans l'axe des pilastres : un fondu y créerait un pilastre fantôme
            if before > 4 / 255 and name != "mosque_hall_bay":
                lin = make_seamless(lin, kind)
            after = seam_score(lin, AXES[kind])
        o = lin.copy()
        o[..., :3] = lin_to_srgb(lin[..., :3])
        img = Image.fromarray(np.round(o * 255).astype(np.uint8), "RGBA").resize(size, Image.LANCZOS)
        if alpha:   # après le redimensionnement, l'alpha redevient binaire (alphaTest 0,5 en jeu)
            arr = np.asarray(img).copy(); arr[..., 3] = np.where(arr[..., 3] >= 128, 255, 0); img = Image.fromarray(arr, "RGBA")
        else:
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=88, method=6, exact=alpha)
        (OUT / f"{name}.webp").write_bytes(buf.getvalue())
        out[name] = img
        total += len(buf.getvalue())
        extra = f"  crop {im.width}x{im.height} (ratio {im.width / im.height:.2f})" if crop_spec else ""
        print(f"{name:22s} {size[0]}x{size[1]} {'RGBA' if alpha else 'RGB '} {len(buf.getvalue()) / 1024:5.0f} KB"
              + (f"  seam {before * 255:4.1f} -> {after * 255:4.1f} /255" if kind else "") + extra + ("  " + note if note else ""))
    print(f"total {total / 1024 / 1024:.2f} MB")
    return mosque_previews(out, PREV)


# --------------------------------------------------------------------------- main
def main():
    if "--set" in sys.argv and sys.argv[sys.argv.index("--set") + 1] == "mosque":
        process_mosque()
        return
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for name, var, kind, size, crop_spec, target in TEXTURES:
        src = RAW / f"{name}_{var}.png"
        if not src.exists():
            print(f"missing {src}", file=sys.stderr)
            sys.exit(1)
        im = Image.open(src)
        im = key_parapet(im) if crop_spec and crop_spec[0] == "parapet" else crop(im, crop_spec)
        arr = np.asarray(im.convert("RGBA")).astype(float) / 255
        lin = arr.copy()
        lin[..., :3] = srgb_to_lin(arr[..., :3])
        if kind == "both":                      # éclairage aplati seulement sur les matières unies :
            lin = flatten_light(lin)            # sur une façade, la porte sombre fausserait le flou
        elif kind == "y":
            lin = flatten_light_y(lin)
        if target and target.startswith("#"):
            lin = match_color(lin, target)
        elif target:
            lin = match_road(lin, target)
        before = seam_score(lin, AXES[kind])
        # déjà raccord : le fondu ne ferait qu'ajouter des fantômes ; trottoir : un fondu ne peut pas aligner des joints
        if before > 4 / 255 and name not in ("sidewalk_tile",):
            lin = make_seamless(lin, kind)
        after = seam_score(lin, AXES[kind])
        out = lin.copy()
        out[..., :3] = lin_to_srgb(lin[..., :3])
        has_alpha = name in ("facade_unfinished_top", "trim_parapet")
        img = Image.fromarray(np.round(out * 255).astype(np.uint8), "RGBA").resize(size, Image.LANCZOS)
        if not has_alpha:
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=88, method=6, exact=has_alpha)
        (OUT / f"{name}.webp").write_bytes(buf.getvalue())
        tile_preview(img, kind, PREV / f"tile_preview_{name}.png")
        total += len(buf.getvalue())
        print(f"{name:24s} {size[0]}x{size[1]} {'RGBA' if has_alpha else 'RGB '} {len(buf.getvalue()) / 1024:6.0f} KB  "
              f"seam {before * 255:5.1f} -> {after * 255:4.1f} /255")
    print(f"total {total / 1024 / 1024:.2f} MB (target < 6 MB)")


if __name__ == "__main__":
    main()
