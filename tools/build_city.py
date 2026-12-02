#!/usr/bin/env python3
"""Build city.json for Taxi n'Ait Baha from free open data.

Phase 1 (this version): OpenStreetMap streets (+ OSM buildings and POIs, extracted
for later phases), top-down preview. See OSM_MAP_INTEGRATION.md for the full plan.

Usage:
    python tools/build_city.py --bbox 30.06492 -9.16189 30.07565 -9.14734 --out city.json
    python tools/build_city.py --lat 30.0703 --lon -9.1546 --size 1000 --out city.json

Raw downloads are cached in tools/data/ so reruns are offline and deterministic.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import zlib
from collections import Counter
from math import ceil, cos, radians
from pathlib import Path

import numpy as np
import requests
import shapely
from shapely import STRtree, contains_xy, make_valid
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
OVERPASS = "https://overpass-api.de/api/interpreter"
HEADERS = {"User-Agent": "taxi-game-city-builder/1.0"}
R = 6378137.0

ROAD_W = {
    "primary": 12, "secondary": 10, "tertiary": 9,
    "unclassified": 7, "residential": 7,
    "living_street": 6, "pedestrian": 6,
    "service": 4.5, "track": 4,
}
PAVED_BY_DEFAULT = {"primary", "secondary", "tertiary", "unclassified", "residential"}
PAVED_VALUES = {"paved", "asphalt", "concrete", "concrete:plates", "concrete:lanes",
                "paving_stones", "sett", "cobblestone", "chipseal", "metal", "wood"}
POI_KEEP_UNNAMED = {"place_of_worship", "school", "pharmacy", "hospital", "clinic",
                    "post_office", "bank", "marketplace", "bus_station", "fuel"}

VIDA_BUCKET = "us-west-2.opendata.source.coop"
VIDA_PREFIX = "vida/google-microsoft-open-buildings/geoparquet/by_country_s2/country_iso={c}/"

DEM_URL = "https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif"
DEM_RES = 5.0
# texte officiel, copié de la page de licence COP-DEM (dataspace.copernicus.eu)
ATTRIBUTION_DEM = ("produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
                   "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved")

ATTRIBUTION_OSM = "© OpenStreetMap contributors (ODbL)"
ATTRIBUTION_BUILDINGS = ("Buildings: Google Open Buildings (CC BY 4.0) & Microsoft Global ML Building Footprints (ODbL), "
                         "merged by VIDA (ODbL)")


def log(*a):
    print(*a, file=sys.stderr)


# --------------------------------------------------------------------------- frame
class Frame:
    """Bounding box + local east/north projection (metres from the centre)."""

    def __init__(self, S: float, W: float, N: float, E: float):
        self.S, self.W, self.N, self.E = S, W, N, E
        self.lat0, self.lon0 = (S + N) / 2, (W + E) / 2
        self.kx = radians(1) * R * cos(radians(self.lat0))
        self.ky = radians(1) * R
        self.half_e = (E - W) / 2 * self.kx
        self.half_n = (N - S) / 2 * self.ky
        self.clip = box(-self.half_e, -self.half_n, self.half_e, self.half_n)

    @classmethod
    def from_center(cls, lat0, lon0, size):
        half = size / 2
        dlat = half / 111320
        dlon = half / (111320 * cos(radians(lat0)))
        return cls(lat0 - dlat, lon0 - dlon, lat0 + dlat, lon0 + dlon)

    def to_en(self, lat, lon):
        return ((lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky)

    def to_latlon(self, e, n):
        return (self.lat0 + n / self.ky, self.lon0 + e / self.kx)

    def key(self):
        return f"{self.S:.6f},{self.W:.6f},{self.N:.6f},{self.E:.6f}"


def r2(v):
    return round(float(v) + 0.0, 2)


def pts_out(coords):
    return [[r2(x), r2(y)] for x, y in coords]


def seed_of(s: str) -> int:
    return zlib.crc32(("aitbaha-" + s).encode())


def num(v):
    if v is None:
        return None
    try:
        return float(str(v).replace(",", ".").split()[0].rstrip("m"))
    except (ValueError, IndexError):
        return None


# --------------------------------------------------------------------------- OSM
def overpass_query(f: Frame) -> str:
    bb = f"{f.S},{f.W},{f.N},{f.E}"
    return f"""[out:json][timeout:120];
(
  way["highway"]({bb});
  way["building"]({bb});
  way["landuse"]({bb});
  way["leisure"]({bb});
  way["natural"]({bb});
  way["waterway"]({bb});
  node["natural"="tree"]({bb});
  node["amenity"]({bb});  way["amenity"]({bb});
  node["shop"]({bb});     way["shop"]({bb});
  node["tourism"]({bb});  node["office"]({bb});
  node["highway"="bus_stop"]({bb});
);
out geom tags;"""


def fetch_osm(f: Frame) -> dict:
    cache, cache_key = DATA / "osm.json", DATA / "osm.bbox.txt"
    if cache.exists() and (not cache_key.exists() or cache_key.read_text().strip() == f.key()):
        log(f"[osm] using cache {cache}")
        return json.loads(cache.read_text(encoding="utf-8"))
    log("[osm] querying Overpass API…")
    try:
        r = requests.post(OVERPASS, data={"data": overpass_query(f)}, headers=HEADERS, timeout=180)
        r.raise_for_status()
        data = r.json()
    except Exception as e:  # noqa: BLE001
        log(f"[osm] Overpass unreachable: {e}")
        log("  -> Run this query on https://overpass-turbo.eu (replace the bbox by {{bbox}}),")
        log(f"     export 'raw OSM data (JSON)' to {cache} and rerun.")
        log(overpass_query(f))
        sys.exit(2)
    DATA.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(data), encoding="utf-8")
    cache_key.write_text(f.key())
    log(f"[osm] cached {len(data.get('elements', []))} elements")
    return data


def way_coords(f: Frame, el) -> list[tuple[float, float]]:
    return [f.to_en(g["lat"], g["lon"]) for g in el.get("geometry", []) if g]


def extract_roads(f: Frame, osm: dict) -> list[dict]:
    roads = []
    for el in osm["elements"]:
        if el["type"] != "way":
            continue
        t = el.get("tags", {})
        typ = t.get("highway")
        if typ not in ROAD_W:
            continue
        coords = way_coords(f, el)
        if len(coords) < 2:
            continue
        clipped = LineString(coords).intersection(f.clip)
        if clipped.is_empty:
            continue
        parts = [clipped] if isinstance(clipped, LineString) else [
            g for g in getattr(clipped, "geoms", []) if isinstance(g, LineString)]
        w = num(t.get("width")) or ROAD_W[typ]
        w = max(3.0, min(w, 20.0))
        surf = t.get("surface")
        if typ == "track":
            surface = "unpaved"
        elif surf is None:
            surface = "paved" if typ in PAVED_BY_DEFAULT else "unpaved"
        else:
            surface = "paved" if surf in PAVED_VALUES else "unpaved"
        bridge = t.get("bridge") in ("yes", "viaduct")
        name = t.get("name:fr") or t.get("name") or ""
        for k, part in enumerate(parts):
            if part.length < 1:
                continue
            roads.append({
                "id": el["id"] if len(parts) == 1 else f"{el['id']}.{k}",
                "type": typ, "w": r2(w), "surface": surface, "surface_raw": surf or "", "bridge": bridge,
                "name": name, "pts": pts_out(part.coords),
            })
    roads.sort(key=lambda r: str(r["id"]))
    return roads


def storeys_from_area(a: float, rng) -> int:
    """Niveaux (rez-de-chaussée compris). À Aït Baha les maisons sont en moyenne en R+2 (3 niveaux)."""
    u = rng.random()
    if a < 50:                                   # annexes, boutiques isolées
        return 1 if u < 0.5 else 2
    if a < 400:                                  # maisons de ville : R+1 20 %, R+2 60 %, R+3 20 %
        return 2 if u < 0.2 else 3 if u < 0.8 else 4
    return 2 if u < 0.5 else 3                   # grands bâtiments (entrepôts, équipements)


def building_height(tags: dict, area: float, bid: str) -> float:
    h = num(tags.get("height"))
    if h:
        return h
    lv = num(tags.get("building:levels"))
    if lv:
        return lv * 3.2 + 0.6
    if tags.get("building") == "mosque" or tags.get("amenity") == "place_of_worship":
        return 7.0
    rng = np.random.default_rng(seed_of(bid))
    return storeys_from_area(area, rng) * 3.2 + 0.6


def extract_osm_buildings(f: Frame, osm: dict) -> list[dict]:
    out = []
    for el in osm["elements"]:
        if el["type"] != "way" or "building" not in el.get("tags", {}):
            continue
        coords = way_coords(f, el)
        if len(coords) < 4:
            continue
        poly = make_valid(Polygon(coords)).intersection(f.clip)
        if poly.geom_type == "MultiPolygon" or poly.geom_type == "GeometryCollection":
            polys = [g for g in getattr(poly, "geoms", []) if g.geom_type == "Polygon"]
            if not polys:
                continue
            poly = max(polys, key=lambda p: p.area)
        if poly.geom_type != "Polygon" or poly.area < 15:
            continue
        poly = orient(poly.simplify(0.3, preserve_topology=True), 1.0)
        bid = f"osm-{el['id']}"
        out.append({"id": bid, "src": "osm",
                    "h": r2(building_height(el["tags"], poly.area, bid)),
                    "pts": pts_out(list(poly.exterior.coords)[:-1])})
    out.sort(key=lambda b: b["id"])
    return out


def extract_pois(f: Frame, osm: dict) -> list[dict]:
    out = []
    for el in osm["elements"]:
        t = el.get("tags", {})
        kind = None
        for k in ("amenity", "shop", "tourism", "office"):
            if k in t:
                kind = t[k]
                break
        if kind is None and t.get("highway") == "bus_stop":
            kind = "bus_stop"
        if kind is None:
            continue
        name = t.get("name:fr") or t.get("name") or t.get("name:ar") or ""
        if not name and kind not in POI_KEEP_UNNAMED:
            continue
        if el["type"] == "node":
            e, n = f.to_en(el["lat"], el["lon"])
        else:
            coords = way_coords(f, el)
            if not coords:
                continue
            c = (Polygon(coords) if len(coords) >= 4 else LineString(coords)).centroid
            e, n = c.x, c.y
        if not (abs(e) <= f.half_e and abs(n) <= f.half_n):
            continue
        out.append({"id": f"{el['type'][0]}{el['id']}", "kind": kind, "name": name, "pos": [r2(e), r2(n)]})
    out.sort(key=lambda p: p["id"])
    return out


# --------------------------------------------------------------------------- footprints (VIDA)
def list_vida_files(country: str) -> list[str]:
    prefix = VIDA_PREFIX.format(c=country)
    url = f"https://s3.us-west-2.amazonaws.com/{VIDA_BUCKET}?list-type=2&prefix={prefix}"
    r = requests.get(url, headers=HEADERS, timeout=60)
    r.raise_for_status()
    keys = sorted(re.findall(r"<Key>([^<]+\.parquet)</Key>", r.text))
    log(f"[vida] {len(keys)} file(s) under {prefix}")
    for k in keys:
        log(f"        s3://{VIDA_BUCKET}/{k}")
    return [f"s3://{VIDA_BUCKET}/{k}" for k in keys]


def fetch_footprints(f: Frame, country: str) -> list[dict]:
    cache, cache_key = DATA / "footprints.geojson", DATA / "footprints.bbox.txt"
    if cache.exists() and cache_key.exists() and cache_key.read_text().strip() == f.key():
        feats = json.loads(cache.read_text(encoding="utf-8"))["features"]
        log(f"[vida] using cache {cache} ({len(feats)} footprints{' — NO COVERAGE for this bbox' if not feats else ''})")
        return feats
    try:
        import duckdb
        files = list_vida_files(country)
        if not files:
            raise RuntimeError("no parquet file found")
        con = duckdb.connect()
        for s in ("INSTALL spatial", "LOAD spatial", "INSTALL httpfs", "LOAD httpfs", "SET s3_region='us-west-2'"):
            con.execute(s)
        log("[vida] schema: " + ", ".join(f"{c[0]} {c[1]}" for c in
                                          con.execute(f"DESCRIBE SELECT * FROM read_parquet('{files[0]}')").fetchall()))
        rows = []
        for url in files:
            log(f"[vida] querying bbox in {url.rsplit('/', 1)[-1]} …")
            rows += con.execute(f"""
                SELECT bf_source, confidence, ST_AsGeoJSON(geometry)
                FROM read_parquet('{url}')
                WHERE bbox.xmin <= {f.E} AND bbox.xmax >= {f.W} AND bbox.ymin <= {f.N} AND bbox.ymax >= {f.S}
            """).fetchall()
    except Exception as e:  # noqa: BLE001
        log(f"[vida] S3 / DuckDB failed: {e}")
        log(f"  -> Download the {country} parquet file(s) from s3://{VIDA_BUCKET}/{VIDA_PREFIX.format(c=country)}")
        log(f"     into {DATA} and adapt read_parquet() to the local path, then rerun.")
        sys.exit(2)
    if not rows:
        log("[vida] 0 footprints in this bbox: the dataset has no coverage here (checked: MAR, ESH, None partitions;")
        log("       Microsoft dataset-links.csv and Overture buildings have nothing either for Aït Baha).")
        log(f"       Empty result cached; delete {cache} to query again.")
    feats = [{"type": "Feature", "properties": {"bf_source": s, "confidence": c}, "geometry": json.loads(g)}
             for s, c, g in rows]
    feats.sort(key=lambda ft: json.dumps(ft, sort_keys=True))
    DATA.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
    cache_key.write_text(f.key())
    log(f"[vida] cached {len(feats)} footprints")
    return feats


def largest_polygon(g):
    if g is None or g.is_empty:
        return None
    g = make_valid(g)
    if g.geom_type == "Polygon":
        return g
    polys = [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon"]
    if not polys:
        polys = [q for p in getattr(g, "geoms", []) if p.geom_type == "MultiPolygon" for q in p.geoms]
    return max(polys, key=lambda p: p.area) if polys else None


def road_union(roads, extra: float):
    return unary_union([LineString(r["pts"]).buffer(r["w"] / 2 + extra) for r in roads])


def clean_footprints(f: Frame, feats, osm_buildings, road_buf) -> list[dict]:
    srcs = Counter(ft["properties"]["bf_source"] for ft in feats)
    log("[vida] bf_source: " + ", ".join(f"{k}={v}" for k, v in sorted(srcs.items())))
    proj = lambda a: np.column_stack(((a[:, 0] - f.lon0) * f.kx, (a[:, 1] - f.lat0) * f.ky))  # noqa: E731

    cands = []
    dropped = Counter()
    for ft in feats:
        src, conf = (ft["properties"]["bf_source"] or "").lower(), ft["properties"]["confidence"]
        if "google" in src and (conf is None or conf < 0.70):
            dropped["google<0.70"] += 1
            continue
        p = largest_polygon(shapely.transform(shape(ft["geometry"]), proj).intersection(f.clip))
        if p is None or p.area < 15:
            dropped["tiny/outside"] += 1
            continue
        p = orient(p.simplify(0.3, preserve_topology=True), 1.0)
        cands.append(p)

    osm_polys = [Polygon(b["pts"]) for b in osm_buildings]
    osm_tree = STRtree(osm_polys) if osm_polys else None
    kept_vs_osm = []
    for p in cands:  # OSM wins
        if osm_tree is not None and any(p.intersection(osm_polys[j]).area > 0.3 * p.area for j in osm_tree.query(p)):
            dropped["overlaps OSM"] += 1
            continue
        kept_vs_osm.append(p)

    # Google vs Microsoft: larger wins; then remove streets and residual overlaps
    order = sorted(range(len(kept_vs_osm)), key=lambda i: (-kept_vs_osm[i].area, kept_vs_osm[i].wkt))
    tree = STRtree(kept_vs_osm)
    final: dict[int, Polygon] = {}
    for i in order:
        p = kept_vs_osm[i]
        neigh = [final[j] for j in tree.query(p) if j in final]
        if any(p.intersection(q).area > 0.3 * min(p.area, q.area) for q in neigh):
            dropped["duplicate ML"] += 1
            continue
        cut = [road_buf] + neigh + ([osm_polys[j] for j in osm_tree.query(p)] if osm_tree is not None else [])
        p = largest_polygon(p.difference(unary_union(cut)))
        if p is None or p.area < 15:
            dropped["on street / too small"] += 1
            continue
        p = orient(p.simplify(0.2, preserve_topology=True), 1.0)
        final[i] = p
    log("[vida] dropped: " + ", ".join(f"{k}={v}" for k, v in sorted(dropped.items())))

    polys = sorted(final.values(), key=lambda p: (round(p.centroid.y, 1), round(p.centroid.x, 1)))
    out = []
    for k, p in enumerate(polys):
        bid = f"ml-{k}"
        out.append({"id": bid, "src": "ml", "h": r2(building_height({}, p.area, bid)),
                    "pts": pts_out(list(p.exterior.coords)[:-1])})
    return out


# --------------------------------------------------------------------------- procedural fill
def residential_zones(f: Frame, osm: dict):
    zones = []
    for el in osm["elements"]:
        t = el.get("tags", {})
        if el["type"] == "way" and t.get("landuse") in ("residential", "commercial", "retail"):
            c = way_coords(f, el)
            if len(c) >= 4 and c[0] == c[-1]:
                p = make_valid(Polygon(c)).intersection(f.clip)
                if not p.is_empty:
                    zones.append(p)
    return unary_union(zones) if zones else None


BUILTUP_ROADS = {"residential", "living_street", "tertiary", "unclassified"}


def builtup_zone(f: Frame, osm: dict, roads, reach: float = 40.0):
    """Zone bâtie quand OSM n'a pas de landuse=residential au centre : bande autour des rues de quartier,
    moins les terrains non bâtis connus (champs, cimetière, terrain de sport, école, rivière)."""
    zone = unary_union([LineString(r["pts"]).buffer(reach) for r in roads if r["type"] in BUILTUP_ROADS])
    res = residential_zones(f, osm)
    if res is not None:
        zone = zone.union(res)
    holes = []
    for el in osm["elements"]:
        t = el.get("tags", {})
        if el["type"] != "way":
            continue
        c = way_coords(f, el)
        if (t.get("landuse") in ("farmland", "meadow", "grass", "cemetery", "orchard", "forest")
                or t.get("leisure") in ("pitch", "stadium", "sports_centre", "park")
                or t.get("amenity") in ("school", "public_building", "grave_yard", "hospital")
                or t.get("natural") in ("water", "wood", "scrub")) and len(c) >= 4 and c[0] == c[-1]:
            holes.append(make_valid(Polygon(c)))
        elif t.get("waterway") in ("river", "stream", "canal") and len(c) >= 2:
            holes.append(LineString(c).buffer(15))
    if holes:
        zone = zone.difference(unary_union(holes))
    return zone.intersection(f.clip)


def procedural_fill(f: Frame, roads, real_buildings, road_buf, zone) -> list[dict]:
    if zone is None or zone.is_empty:
        log("[gen] no residential landuse zone: nothing to fill")
        return []
    nx, nz = ceil(2 * f.half_e), ceil(2 * f.half_n)
    occ = np.zeros((nz, nx), dtype=bool)
    xs = -f.half_e + np.arange(nx) + 0.5
    zs = -f.half_n + np.arange(nz) + 0.5

    def window(g):
        x0, y0, x1, y1 = g.bounds
        i0, i1 = max(0, int(x0 + f.half_e)), min(nx, int(ceil(x1 + f.half_e)) + 1)
        j0, j1 = max(0, int(y0 + f.half_n)), min(nz, int(ceil(y1 + f.half_n)) + 1)
        return i0, i1, j0, j1

    def raster(g):
        i0, i1, j0, j1 = window(g)
        if i1 <= i0 or j1 <= j0:
            return
        X, Y = np.meshgrid(xs[i0:i1], zs[j0:j1])
        occ[j0:j1, i0:i1] |= contains_xy(g, X, Y)

    raster(road_buf)
    real_polys = [Polygon(b["pts"]) for b in real_buildings]
    for p in real_polys:
        raster(p)

    # 50 m cells of the residential zone with < 10 % real building coverage
    built = unary_union(real_polys) if real_polys else Polygon()
    low = set()
    for ci in range(int(-f.half_e // 50), int(f.half_e // 50) + 1):
        for cj in range(int(-f.half_n // 50), int(f.half_n // 50) + 1):
            cell = box(ci * 50, cj * 50, ci * 50 + 50, cj * 50 + 50).intersection(zone)
            if cell.area < 200:
                continue
            if built.intersection(cell).area / cell.area < 0.10:
                low.add((ci, cj))
    log(f"[gen] {len(low)} low-coverage 50 m cells in residential zones")

    lots, placed = [], {}
    for rd in sorted(roads, key=lambda r: str(r["id"])):
        if rd["bridge"]:          # pas de maisons le long d'un pont (le tablier de 87 m passe au-dessus du lit de l'oued)
            continue
        rng = np.random.default_rng(seed_of("road-" + str(rd["id"])))
        pts = np.asarray(rd["pts"], dtype=float)
        setback = rd["w"] / 2 + 1.5
        for side in (1, -1):
            for a, b in zip(pts[:-1], pts[1:]):
                seg = b - a
                L = float(np.hypot(*seg))
                if L < 16:
                    continue
                u = seg / L
                n = np.array([-u[1], u[0]]) * side
                s = 5.0
                while True:
                    fr, dp = rng.uniform(6, 11), rng.uniform(8, 13)
                    gap = 0.0 if rng.random() < 0.8 else rng.uniform(1, 4)
                    if s + fr > L - 5:
                        break
                    o = a + u * s + n * setback
                    corners = [o, o + u * fr, o + u * fr + n * dp, o + n * dp]
                    c = o + u * fr / 2 + n * dp / 2
                    s += fr + gap
                    if (int(c[0] // 50), int(c[1] // 50)) not in low or not zone.contains(Point(c)):
                        continue
                    rect = Polygon(corners)
                    if not f.clip.contains(rect):
                        continue
                    i0, i1, j0, j1 = window(rect)
                    X, Y = np.meshgrid(xs[i0:i1], zs[j0:j1])
                    dx, dy = X - o[0], Y - o[1]
                    pa, pb = dx * u[0] + dy * u[1], dx * n[0] + dy * n[1]
                    inside = (pa >= 0) & (pa <= fr) & (pb >= 0) & (pb <= dp)
                    sub = occ[j0:j1, i0:i1]
                    if sub[inside].any():
                        continue
                    # contrôle exact (la grille de 1 m laisse passer des chevauchements obliques)
                    hk = (int(c[0] // 20), int(c[1] // 20))
                    near = [q for di in (-1, 0, 1) for dj in (-1, 0, 1) for q in placed.get((hk[0] + di, hk[1] + dj), [])]
                    if any(rect.intersection(q).area > 0.25 for q in near):
                        continue
                    sub[inside] = True
                    placed.setdefault(hk, []).append(rect)
                    lots.append(orient(rect, 1.0))
    lots.sort(key=lambda p: (round(p.centroid.y, 1), round(p.centroid.x, 1)))
    out = []
    for k, p in enumerate(lots):
        bid = f"gen-{k}"
        out.append({"id": bid, "src": "gen", "h": r2(building_height({}, p.area, bid)),
                    "pts": pts_out(list(p.exterior.coords)[:-1])})
    return out


# --------------------------------------------------------------------------- remplissage d'après la capture satellite
SAT = HERE / "satellite"


def load_satellite(f: Frame):
    """Masques de tools/satellite/ (trace_builtup.py) remis sur la grille de procedural_fill : ligne 0 = sud."""
    meta = json.loads((SAT / "satellite.json").read_text(encoding="utf-8"))["grid"]
    from PIL import Image
    built = np.flipud(np.asarray(Image.open(SAT / "builtup.png")) > 0)
    alleys = np.flipud(np.asarray(Image.open(SAT / "alleys.png")) > 0)
    nx, nz = ceil(2 * f.half_e), ceil(2 * f.half_n)
    if built.shape != (nz, nx) or abs(meta["e0"] + f.half_e) > 0.5:
        raise SystemExit(f"[sat] tools/satellite/ a été tracé pour une autre carte ({built.shape} au lieu de {(nz, nx)}) : "
                         "relance tools/satellite/trace_builtup.py")
    return built, alleys


OUED_CLEAR = 40.0   # m : pas de maisons à moins de 40 m du lit de l'oued (lit sec bien plus large que le chenal OSM)


def satellite_fill(f: Frame, osm: dict, roads, real_buildings, road_buf) -> list[dict]:
    """Bâtiments là où la capture satellite montre du bâti, et seulement là.
    1) le long des rues OSM : des parcelles en façade, puis d'autres derrière (jusqu'à 4 rangs), tant que le bâti continue ;
    2) les cœurs d'îlots restants (bordés par des ruelles absentes d'OSM) : pavés de parcelles alignées sur l'îlot.
    Les rues visibles sur la capture mais absentes d'OSM restent libres : ce sont des ruelles en terre."""
    built, alleys = load_satellite(f)
    nx, nz = ceil(2 * f.half_e), ceil(2 * f.half_n)
    occ = np.zeros((nz, nx), dtype=bool)
    xs = -f.half_e + np.arange(nx) + 0.5
    zs = -f.half_n + np.arange(nz) + 0.5

    def window(g):
        x0, y0, x1, y1 = g.bounds
        i0, i1 = max(0, int(x0 + f.half_e)), min(nx, int(ceil(x1 + f.half_e)) + 1)
        j0, j1 = max(0, int(y0 + f.half_n)), min(nz, int(ceil(y1 + f.half_n)) + 1)
        return i0, i1, j0, j1

    def raster(g):
        i0, i1, j0, j1 = window(g)
        if i1 > i0 and j1 > j0:
            X, Y = np.meshgrid(xs[i0:i1], zs[j0:j1])
            occ[j0:j1, i0:i1] |= contains_xy(g, X, Y)

    raster(road_buf)
    for b in real_buildings:
        raster(Polygon(b["pts"]))
    for rd in roads:                      # pas de maisons sur le pont
        if rd["bridge"]:
            raster(LineString(rd["pts"]).buffer(rd["w"] / 2 + 8))
    # ni le long de l'oued, ni au milieu d'un rond-point
    rings = []
    for el in osm["elements"]:
        t = el.get("tags", {})
        if el["type"] != "way":
            continue
        if t.get("waterway") in WATERWAY_W:
            raster(LineString(way_coords(f, el)).buffer(OUED_CLEAR + 1))   # +1 : grille de 1 m
        elif t.get("junction") in ("roundabout", "circular"):
            rings.extend(way_coords(f, el))
        elif t.get("leisure") in ("pitch", "stadium", "park") or t.get("landuse") == "cemetery" \
                or t.get("amenity") == "grave_yard":
            # terrain de foot (sa pelouse ressemble à du bâti pour le classifieur), parc, cimetière : jamais de maisons
            c = way_coords(f, el)
            if len(c) >= 4 and c[0] == c[-1]:
                raster(make_valid(Polygon(c)).buffer(1.0))
    if len(rings) >= 3:
        raster(shapely.MultiPoint(rings).convex_hull.buffer(1.0))
    # ruelles de la capture : tracé approximatif (largeur dessinée par la carte) -> une parcelle peut les mordre un peu
    soft = alleys & ~occ

    lots, placed = [], {}

    def try_lot(o, u, n, fr, dp, min_built):
        """Parcelle rectangle d'origine o, de fr m le long de u et dp m le long de n."""
        corners = [o, o + u * fr, o + u * fr + n * dp, o + n * dp]
        rect = Polygon(corners)
        if not f.clip.contains(rect):
            return False
        i0, i1, j0, j1 = window(rect)
        if i1 <= i0 or j1 <= j0:
            return False
        X, Y = np.meshgrid(xs[i0:i1], zs[j0:j1])
        dx, dy = X - o[0], Y - o[1]
        pa, pb = dx * u[0] + dy * u[1], dx * n[0] + dy * n[1]
        inside = (pa >= 0) & (pa <= fr) & (pb >= 0) & (pb <= dp)
        if inside.sum() < 8:
            return False
        sub = occ[j0:j1, i0:i1]
        if sub[inside].any() or built[j0:j1, i0:i1][inside].mean() < min_built                 or soft[j0:j1, i0:i1][inside].mean() > 0.15:
            return False
        c = rect.centroid
        hk = (int(c.x // 20), int(c.y // 20))
        near = [q for di in (-1, 0, 1) for dj in (-1, 0, 1) for q in placed.get((hk[0] + di, hk[1] + dj), [])]
        if any(rect.intersection(q).area > 0.25 for q in near):
            return False
        sub[inside] = True
        placed.setdefault(hk, []).append(rect)
        lots.append(orient(rect, 1.0))
        return True

    # 1) façades sur les rues OSM, puis rangs arrière
    for rd in sorted(roads, key=lambda r: str(r["id"])):
        if rd["bridge"]:
            continue
        rng = np.random.default_rng(seed_of("sat-" + str(rd["id"])))
        pts = np.asarray(rd["pts"], dtype=float)
        setback = rd["w"] / 2 + 1.5
        for side in (1, -1):
            for a, b in zip(pts[:-1], pts[1:]):
                seg = b - a
                L = float(np.hypot(*seg))
                if L < 12:
                    continue
                u = seg / L
                n = np.array([-u[1], u[0]]) * side
                s = 4.0
                while True:
                    fr = rng.uniform(6, 11)
                    if s + fr > L - 4:
                        break
                    off = setback
                    for row in range(4):
                        need = 0.6 if row == 0 else 0.7
                        for dp in (rng.uniform(8, 13), 7.0, 5.0):          # si ça ne rentre pas : moins profond
                            if try_lot(a + u * s + n * off, u, n, fr, dp, need):
                                off += dp
                                break
                        else:
                            break
                    s += fr
    n_front = len(lots)

    # 2) cœurs d'îlots : composantes bâties encore libres, pavées parallèlement à la rue OSM la plus proche
    #    (axes principaux de l'îlot s'il n'y a pas de rue à moins de 60 m)
    from scipy import ndimage as nd
    segs = [(np.asarray(a, float), np.asarray(b, float)) for rd in roads if not rd["bridge"]
            for a, b in zip(rd["pts"][:-1], rd["pts"][1:]) if np.hypot(b[0] - a[0], b[1] - a[1]) > 3]
    SA = np.array([a for a, _ in segs]); SB = np.array([b for _, b in segs])

    def street_dir(c):
        d = SB - SA
        t = np.clip(((c - SA) * d).sum(1) / (d * d).sum(1), 0, 1)
        dist = np.hypot(*(SA + d * t[:, None] - c).T)
        k = int(dist.argmin())
        return (d[k] / np.hypot(*d[k])) if dist[k] < 60 else None

    free = built & ~occ
    lab, nlab = nd.label(free)
    for k in range(1, nlab + 1):
        jj, ii = np.nonzero(lab == k)
        if len(ii) < 60:
            continue
        P = np.stack([xs[ii], zs[jj]], 1)
        c0 = P.mean(0)
        u = street_dir(c0)
        if u is None:
            u = np.linalg.eigh(np.cov((P - c0).T))[1][:, 1]
        n = np.array([-u[1], u[0]])
        pu, pn = (P - c0) @ u, (P - c0) @ n
        rng = np.random.default_rng(seed_of(f"core-{int(c0[0])}-{int(c0[1])}"))
        # grandes parcelles, puis de plus en plus petites dans les restes (deux calages de grille chacune)
        for fr, dp, need in ((9, 11, 0.8), (6, 7, 0.7), (4.5, 5, 0.65)):
            for phase in (0.0, 0.5):
                t = pn.min() - phase * dp
                while t < pn.max():
                    d = dp * rng.uniform(0.85, 1.15)
                    sx = pu.min() - phase * fr
                    while sx < pu.max():
                        w_ = fr * rng.uniform(0.8, 1.2)
                        try_lot(c0 + u * sx + n * t, u, n, w_, d, need)
                        sx += w_
                    t += d
    log(f"[sat] {len(lots)} parcelles : {n_front} sur les rues OSM, {len(lots) - n_front} en cœur d'îlot")

    lots.sort(key=lambda p: (round(p.centroid.y, 1), round(p.centroid.x, 1)))
    out = []
    for k, p in enumerate(lots):
        bid = f"sat-{k}"
        out.append({"id": bid, "src": "gen", "h": r2(building_height({}, p.area, bid)),
                    "pts": pts_out(list(p.exterior.coords)[:-1])})
    return out


def satellite_places(f: Frame, pois: list[dict], roads: list[dict]):
    """Lieux nommés de la capture (tools/satellite/places.json) : remplacent les lieux OSM de même nom (position de la
    capture), s'ajoutent sinon ; les grandes rues reçoivent leur nom (affiché sous le compteur)."""
    data = json.loads((SAT / "places.json").read_text(encoding="utf-8"))
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().replace("é", "e").replace("ï", "i").replace("du ", "de "))
    for k, pl in enumerate(data["places"]):
        same = [p for p in pois if p["name"] and norm(p["name"]) == norm(pl["name"])]
        if same:
            for p in same:
                p["pos"] = pl["pos"]
                p["name"] = pl["name"]
        else:
            pois.append({"id": f"sat{k}", "kind": pl["kind"], "name": pl["name"], "pos": pl["pos"]})
    named = 0
    for st in data["streets"]:
        marks = [Point(*q) for q in st["pts"]]
        for rd in roads:
            if rd["type"] in ("track", "service", "footway", "path"):
                continue
            line = LineString(rd["pts"])
            if line.length > 15 and sum(line.distance(m) < 18 for m in marks) >= 1 and not rd["name"]:
                # la rue doit suivre la direction de l'étiquette : au moins 60 % de sa longueur près du tracé
                trace = LineString([tuple(q) for q in st["pts"]]) if len(st["pts"]) > 1 else marks[0]
                if line.intersection(trace.buffer(25)).length >= 0.6 * line.length:
                    rd["name"] = st["name"]
                    named += 1
    log(f"[sat] lieux : {len(data['places'])} de la capture ; {named} tronçons de rue nommés")


def check_buildings(buildings, roads) -> list[str]:
    errs = []
    polys = [Polygon(b["pts"]) for b in buildings]
    tree = STRtree(polys)
    over = 0
    for i, p in enumerate(polys):
        for j in tree.query(p):
            if j > i and p.intersection(polys[j]).area > 1:
                over += 1
                if over <= 5:
                    errs.append(f"overlap {buildings[i]['id']} / {buildings[j]['id']}: "
                                f"{p.intersection(polys[j]).area:.1f} m²")
    road = road_union(roads, 0)
    on_road = [(b["id"], p.intersection(road).area) for b, p in zip(buildings, polys) if p.intersection(road).area > 1]
    for bid, a in on_road[:5]:
        errs.append(f"on road {bid}: {a:.1f} m²")
    if over > 5 or len(on_road) > 5:
        errs.append(f"(total: {over} overlaps, {len(on_road)} buildings on roads)")
    return errs


# --------------------------------------------------------------------------- terrain (Copernicus DEM)
def dem_tile_name(lat: int, lon: int) -> str:
    ns, ew = ("N" if lat >= 0 else "S"), ("E" if lon >= 0 else "W")
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"


def fetch_dem(f: Frame):
    """Fenêtre du DEM couvrant la bbox + 300 m, mise en cache dans tools/data/dem.tif."""
    import rasterio
    from rasterio.merge import merge

    cache, cache_key = DATA / "dem.tif", DATA / "dem.bbox.txt"
    if cache.exists() and cache_key.exists() and cache_key.read_text().strip() == f.key():
        log(f"[dem] using cache {cache}")
        with rasterio.open(cache) as ds:
            return ds.read(1).astype(np.float64), ds.transform
    mlat, mlon = 300 / f.ky, 300 / f.kx
    W, S, E, N = f.W - mlon, f.S - mlat, f.E + mlon, f.N + mlat
    names = sorted({dem_tile_name(int(np.floor(la)), int(np.floor(lo))) for la in (S, N) for lo in (W, E)})
    urls = []
    for n in names:
        url = DEM_URL.format(n=n)
        code = requests.head(url, headers=HEADERS, timeout=30).status_code
        log(f"[dem] {n}: HTTP {code}")
        if code != 200:
            log("  -> tile missing (ocean or not public). Download it manually into tools/data/ and rerun.")
            sys.exit(2)
        urls.append(url)
    try:
        srcs = [rasterio.open(u) for u in urls]
        arr, transform = merge(srcs, bounds=(W, S, E, N))
        profile = srcs[0].profile
        for s in srcs:
            s.close()
    except Exception as e:  # noqa: BLE001
        log(f"[dem] reading remote COG failed: {e}")
        log(f"  -> download {urls} into {DATA} and rerun.")
        sys.exit(2)
    DATA.mkdir(parents=True, exist_ok=True)
    profile.update(driver="GTiff", height=arr.shape[1], width=arr.shape[2], transform=transform,
                   count=1, tiled=False, compress="deflate")
    profile.pop("blockxsize", None)
    profile.pop("blockysize", None)
    with rasterio.open(cache, "w", **profile) as dst:
        dst.write(arr[0], 1)
    cache_key.write_text(f.key())
    log(f"[dem] cached window {arr.shape[2]}x{arr.shape[1]} px")
    return arr[0].astype(np.float64), transform


def build_terrain(f: Frame) -> dict:
    from scipy.ndimage import gaussian_filter, map_coordinates

    dem, tr = fetch_dem(f)
    nx = int(ceil(2 * f.half_e / DEM_RES)) + 1
    nz = int(ceil(2 * f.half_n / DEM_RES)) + 1
    E, Nn = np.meshgrid(-f.half_e + DEM_RES * np.arange(nx), -f.half_n + DEM_RES * np.arange(nz))  # [j, i]
    lat, lon = f.to_latlon(E, Nn)
    col = (lon - tr.c) / tr.a - 0.5     # centres de pixels
    row = (lat - tr.f) / tr.e - 0.5
    z = map_coordinates(dem, [row, col], order=1, mode="nearest")
    z = gaussian_filter(z, sigma=1.5)   # GLO-30 est un modèle de surface : on lisse les bâtiments / arbres
    base = float(z.min())
    h = np.rint((z - base) * 10).astype(int)
    log(f"[dem] grid {nx}x{nz} @ {DEM_RES:g} m, altitude {base:.1f}-{z.max():.1f} m (range {z.max() - base:.1f} m)")
    return {"res": DEM_RES, "nx": nx, "nz": nz, "base": round(base, 1),
            "e0": r2(-f.half_e), "n0": r2(-f.half_n), "h": h.ravel().tolist()}  # h[j*nx+i], j = sud -> nord


# --------------------------------------------------------------------------- water, ground classes, trees
WATERWAY_W = {"river": 10, "stream": 4, "canal": 3}


def closed_poly(f: Frame, el):
    c = way_coords(f, el)
    if len(c) >= 4 and c[0] == c[-1]:
        p = make_valid(Polygon(c)).intersection(f.clip)
        return None if p.is_empty else p
    return None


def extract_water(f: Frame, osm: dict, roads):
    lines, polys = [], []
    for el in osm["elements"]:
        if el["type"] != "way":
            continue
        t = el.get("tags", {})
        if t.get("waterway") in WATERWAY_W:
            w = num(t.get("width")) or WATERWAY_W[t["waterway"]]
            g = LineString(way_coords(f, el)).intersection(f.clip)
            for part in ([g] if isinstance(g, LineString) else [p for p in getattr(g, "geoms", []) if isinstance(p, LineString)]):
                if part.length >= 1:
                    lines.append({"id": el["id"], "w": r2(w), "pts": pts_out(part.coords)})
        elif t.get("natural") == "water":
            p = closed_poly(f, el)
            if p is not None:
                polys.append(p)
    lines.sort(key=lambda l: (l["id"], l["pts"][0]))
    water = unary_union(polys + [LineString(l["pts"]).buffer(l["w"] / 2) for l in lines]) if (polys or lines) else Polygon()
    bridges = [LineString(r["pts"]).buffer(r["w"] / 2 + 2) for r in roads if r["bridge"]]
    coll = water.difference(unary_union(bridges)) if bridges else water
    colliders = []
    for p in sorted([g for g in getattr(coll, "geoms", [coll]) if g.geom_type == "Polygon" and g.area > 1],
                    key=lambda g: (round(g.centroid.y, 1), round(g.centroid.x, 1))):
        p = orient(p.simplify(0.3, preserve_topology=True), 1.0)
        colliders.append(pts_out(list(p.exterior.coords)[:-1]))
    log(f"[water] {len(lines)} waterway line(s), {len(polys)} water polygon(s), {len(colliders)} collider(s), "
        f"{len(bridges)} bridge cut(s)")
    return {"lines": [{"w": l["w"], "pts": l["pts"]} for l in lines], "colliders": colliders}, water


def ground_classes(f: Frame, osm: dict, water, terrain, extra_residential=None) -> dict:
    """Classe de sol par nœud de la grille du terrain ; priorité haute -> basse : 6 eau … 1 bâti, 0 aride."""
    cls_polys = {k: [] for k in range(1, 7)}
    for el in osm["elements"]:
        if el["type"] != "way":
            continue
        t = el.get("tags", {})
        lu, le, na, am = t.get("landuse"), t.get("leisure"), t.get("natural"), t.get("amenity")
        k = (5 if le in ("pitch", "stadium", "sports_centre") else
             4 if lu == "cemetery" or am == "grave_yard" else
             3 if lu in ("orchard", "forest") or na == "wood" else
             2 if lu in ("farmland", "meadow", "grass") or na in ("scrub", "grassland") else
             1 if lu in ("residential", "commercial", "retail") else None)
        if k:
            p = closed_poly(f, el)
            if p is not None:
                cls_polys[k].append(p)
    if not water.is_empty:
        cls_polys[6].append(water)
    if extra_residential is not None and not extra_residential.is_empty:
        cls_polys[1].append(extra_residential)
    nx, nz, res = terrain["nx"], terrain["nz"], terrain["res"]
    X, Y = np.meshgrid(terrain["e0"] + res * np.arange(nx), terrain["n0"] + res * np.arange(nz))
    c = np.zeros((nz, nx), dtype=int)
    for k in range(1, 7):  # priorité croissante : la classe la plus haute écrase les autres
        if cls_polys[k]:
            c[contains_xy(unary_union(cls_polys[k]), X, Y)] = k
    counts = Counter(c.ravel().tolist())
    log("[ground] " + ", ".join(f"class{k}={counts.get(k, 0)}" for k in range(7)))
    return {"res": res, "nx": nx, "nz": nz, "c": c.ravel().tolist()}, cls_polys


def build_trees(f: Frame, osm: dict, cls_polys, water_lines, roads, buildings, water) -> list:
    rng = np.random.default_rng(seed_of("trees"))
    pts = []
    for el in osm["elements"]:
        if el["type"] == "node" and el.get("tags", {}).get("natural") == "tree":
            e, n = f.to_en(el["lat"], el["lon"])
            if abs(e) <= f.half_e and abs(n) <= f.half_n:
                pts.append((e, n))

    def scatter(geoms, per_m2):
        if not geoms:
            return
        g = unary_union(geoms)
        want = int(g.area / per_m2)
        x0, y0, x1, y1 = g.bounds
        got = 0
        for _ in range(60):  # tirages par lots, déterministes
            if got >= want:
                break
            xs, ys = rng.uniform(x0, x1, 2000), rng.uniform(y0, y1, 2000)
            ok = contains_xy(g, xs, ys)
            for x, y in zip(xs[ok], ys[ok]):
                if got >= want:
                    break
                pts.append((x, y))
                got += 1

    scatter(cls_polys[3], 60)
    scatter(cls_polys[2], 400)
    for wl in water_lines:  # rangées le long des cours d'eau : tous les 12 m, à 6 m du bord
        line = LineString(wl["pts"])
        off = wl["w"] / 2 + 6
        for s in np.arange(6, line.length, 12):
            p0, p1 = line.interpolate(max(0, s - 0.5)), line.interpolate(min(line.length, s + 0.5))
            dx, dy = p1.x - p0.x, p1.y - p0.y
            L = float(np.hypot(dx, dy)) or 1.0
            c = line.interpolate(s)
            for sgn in (1, -1):
                pts.append((c.x - dy / L * off * sgn, c.y + dx / L * off * sgn))
    if not pts:
        return []
    P = np.asarray(pts)
    block = unary_union([road_union(roads, 2.5)] + [Polygon(b["pts"]).buffer(2) for b in buildings]
                        + ([water] if not water.is_empty else []))
    keep = ~contains_xy(block, P[:, 0], P[:, 1])
    keep &= (np.abs(P[:, 0]) <= f.half_e) & (np.abs(P[:, 1]) <= f.half_n)
    P = P[keep][:4000]
    scales = rng.uniform(0.7, 1.3, len(P))
    trees = sorted([[r2(x), r2(y), round(float(s), 2)] for (x, y), s in zip(P, scales)])
    log(f"[trees] {len(trees)} (from {len(pts)} candidates)")
    return trees


# --------------------------------------------------------------------------- classes de revêtement (ROAD_TEXTURES §3)
DIRT_SURFACES = {"unpaved", "dirt", "earth", "ground", "gravel", "fine_gravel", "compacted", "sand", "pebblestone", "mud"}
PAVED_SURFACES = {"asphalt", "paved", "concrete", "concrete:plates", "paving_stones", "sett"}
MAIN_TYPES = {"primary", "secondary", "tertiary"}
TOWN_TYPES = {"residential", "unclassified", "living_street", "pedestrian", "service"}


def mark_in_town(roads, cls_polys):
    town = unary_union(cls_polys[1]) if cls_polys[1] else Polygon()
    for r in roads:
        r["in_town"] = bool(not town.is_empty and town.contains(LineString(r["pts"]).interpolate(0.5, normalized=True)))


def road_class(r) -> str:
    s, t = r["surface_raw"], r["type"]
    if s in DIRT_SURFACES or t == "track":
        c = "R3"
    elif s in PAVED_SURFACES:
        c = "R1" if t in MAIN_TYPES else "R2"
    elif t in MAIN_TYPES:
        c = "R1"
    elif t in TOWN_TYPES and r["in_town"]:
        c = "R2"
    else:
        c = "R3"
    return "R2" if r["bridge"] and c == "R3" else c   # un tablier de pont est revêtu


# --------------------------------------------------------------------------- preview
def render_preview(city: dict, path: Path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.collections import PolyCollection
    from matplotlib.patches import Rectangle

    he, hn = city["meta"]["half"]
    fig = plt.figure(figsize=(10, 10 * hn / he), dpi=200, facecolor="#e9dcc4")
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_facecolor("#e9dcc4")
    ax.add_patch(Rectangle((-he, -hn), 2 * he, 2 * hn, fill=False, ec="#444", lw=1))
    if "ground" in city:  # classes de sol en image de fond
        from matplotlib.colors import ListedColormap
        g = city["ground"]
        C = np.asarray(g["c"]).reshape(g["nz"], g["nx"])
        cmap = ListedColormap(["#e9dcc4", "#dcc9ad", "#cfcf8a", "#9fb173", "#cdc3b0", "#8fcf7a", "#9cc3d6"])
        x0, y0 = city["terrain"]["e0"], city["terrain"]["n0"]
        ax.imshow(C, origin="lower", cmap=cmap, vmin=0, vmax=6, interpolation="nearest", zorder=0,
                  extent=[x0 - g["res"] / 2, x0 + g["res"] * (g["nx"] - 0.5), y0 - g["res"] / 2, y0 + g["res"] * (g["nz"] - 0.5)])
    for wl in city.get("water", {}).get("lines", []):
        p = LineString(wl["pts"]).buffer(wl["w"] / 2)
        for q in getattr(p, "geoms", [p]):
            ax.fill(*q.exterior.xy, color="#3f88c5", alpha=0.85, lw=0, zorder=1.5)
    if city.get("trees"):
        T = np.asarray(city["trees"])
        ax.scatter(T[:, 0], T[:, 1], s=1.2, c="#2e7d32", lw=0, zorder=4)
    if "terrain" in city:  # courbes de niveau tous les 5 m
        t = city["terrain"]
        H = np.asarray(t["h"], dtype=float).reshape(t["nz"], t["nx"]) / 10
        xs = t["e0"] + t["res"] * np.arange(t["nx"])
        ys = t["n0"] + t["res"] * np.arange(t["nz"])
        cs = ax.contour(xs, ys, H, levels=np.arange(0, H.max() + 5, 5), colors="#9a7b55", linewidths=0.4, zorder=1)
        ax.clabel(cs, cs.levels[::4], fontsize=4, fmt=lambda v: f"{v + t['base']:.0f} m")

    polys, cols = [], []
    for rd in city["roads"]:
        g = LineString(rd["pts"]).buffer(rd["w"] / 2, cap_style="flat", join_style="round")
        for p in (g.geoms if hasattr(g, "geoms") else [g]):
            polys.append(np.asarray(p.exterior.coords))
            cols.append("#5a5a5a" if rd["surface"] == "paved" else "#a88f6e")
    ax.add_collection(PolyCollection(polys, facecolors=cols, edgecolors="none", zorder=2))

    bcol = {"osm": "#3b3b3b", "ml": "#8b5a2b", "gen": "#e08a2e"}
    if city["buildings"]:
        ax.add_collection(PolyCollection([np.asarray(b["pts"]) for b in city["buildings"]],
                                         facecolors=[bcol[b["src"]] for b in city["buildings"]],
                                         edgecolors="none", zorder=3))
    seen = set()
    for rd in city["roads"]:
        if rd["name"] and rd["name"] not in seen and len(rd["pts"]) >= 2:
            seen.add(rd["name"])
            p = rd["pts"][len(rd["pts"]) // 2]
            ax.text(p[0], p[1], rd["name"], fontsize=5, color="#1a1a6a", zorder=5, ha="center")
    for poi in city["pois"]:
        ax.plot(*poi["pos"], "o", ms=2.5, color="#d62828", zorder=6)
        if poi["name"]:
            ax.text(poi["pos"][0] + 4, poi["pos"][1] + 4, poi["name"], fontsize=4.5, color="#8a0000", zorder=6)
    ax.set_xlim(-he - 20, he + 20)
    ax.set_ylim(-hn - 20, hn + 20)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.savefig(path)
    plt.close(fig)


# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"))
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--size", type=float, default=1000)
    ap.add_argument("--out", default="city.json")
    ap.add_argument("--country", default="MAR", help="ISO3 partition of the VIDA buildings dataset")
    ap.add_argument("--fill", choices=["zones", "streets", "satellite"], default="zones",
                    help="procedural fill: only in OSM residential zones (spec), along all neighbourhood streets "
                         "(when no satellite footprints exist), or where tools/satellite/builtup.png shows buildings "
                         "(traced from a satellite view by tools/satellite/trace_builtup.py, e.g. Aït Baha)")
    ap.add_argument("--no-check", action="store_true", help="do not fail on sanity checks")
    a = ap.parse_args()
    if a.bbox:
        f = Frame(*a.bbox)
    elif a.lat is not None and a.lon is not None:
        f = Frame.from_center(a.lat, a.lon, a.size)
    else:
        ap.error("give --bbox S W N E, or --lat and --lon (never guess the centre)")

    log(f"[frame] centre {f.lat0:.6f}, {f.lon0:.6f}  extent {2 * f.half_e:.0f} m (E-W) x {2 * f.half_n:.0f} m (N-S)")
    osm = fetch_osm(f)
    roads = extract_roads(f, osm)
    osm_buildings = extract_osm_buildings(f, osm)
    pois = extract_pois(f, osm)

    # phase 2 : empreintes satellite + remplissage procédural
    road_buf = road_union(roads, 0.5)
    ml = clean_footprints(f, fetch_footprints(f, a.country), osm_buildings, road_buf)
    if a.fill in ("streets", "satellite"):
        zone = builtup_zone(f, osm, roads)
        log(f"[gen] fill mode '{a.fill}': built-up zone {zone.area / 1e4:.1f} ha")
    else:
        zone = residential_zones(f, osm)
    if a.fill == "satellite":
        gen = satellite_fill(f, osm, roads, osm_buildings + ml, road_buf)
        satellite_places(f, pois, roads)
    else:
        gen = procedural_fill(f, roads, osm_buildings + ml, road_buf, zone)
    buildings = osm_buildings + ml + gen

    # phase 3 : relief
    terrain = build_terrain(f)

    # phase 4 : eau, sols, arbres
    water, water_geom = extract_water(f, osm, roads)
    ground, cls_polys = ground_classes(f, osm, water_geom, terrain, zone if a.fill != "zones" else None)
    trees = build_trees(f, osm, cls_polys, water["lines"], roads, buildings, water_geom)
    mark_in_town(roads, cls_polys)
    lengths = Counter()
    for rd in roads:
        lengths[road_class(rd)] += LineString(rd["pts"]).length
    log("[road classes] " + ", ".join(f"{k} {lengths[k] / 1000:.1f} km" for k in ("R1", "R2", "R3")))

    city = {
        "meta": {"center": {"lat": round(f.lat0, 6), "lon": round(f.lon0, 6)},
                 "bbox": {"S": f.S, "W": f.W, "N": f.N, "E": f.E},
                 "half": [r2(f.half_e), r2(f.half_n)], "version": 2, "phase": 4},
        "attribution": [ATTRIBUTION_OSM] + ([ATTRIBUTION_BUILDINGS] if ml else [])
                       + ((["Bâtiments générés là où une vue satellite montre du bâti (emprises approximées)"]
                           if a.fill == "satellite" else
                           ["Bâtiments générés procéduralement le long des rues OSM (pas de données satellite libres pour cette zone)"])
                          if gen else []) + [ATTRIBUTION_DEM],
        "terrain": terrain,
        "ground": ground,
        "roads": roads,
        "buildings": buildings,
        "water": water,
        "trees": trees,
        "pois": pois,
    }

    out = Path(a.out)
    text = json.dumps(city, ensure_ascii=False, separators=(",", ":"))
    out.write_text(text, encoding="utf-8")
    # file:// friendly copy: the game loads it with a plain <script> tag
    out.with_suffix(".js").write_text("window.CITY_DATA=" + text + ";\n", encoding="utf-8")
    render_preview(city, HERE / "preview.png")

    by_type = {}
    for rd in roads:
        by_type[rd["type"]] = by_type.get(rd["type"], 0) + 1
    log(f"[roads] {len(roads)}  " + ", ".join(f"{k}={v}" for k, v in sorted(by_type.items())))
    log(f"[roads] total length {sum(LineString(r['pts']).length for r in roads) / 1000:.1f} km, "
        f"named: {sum(1 for r in roads if r['name'])}, bridges: {sum(r['bridge'] for r in roads)}")
    hs = [b["h"] for b in buildings]
    log(f"[buildings] {len(buildings)}: osm={len(osm_buildings)} ml={len(ml)} gen={len(gen)}  "
        f"height {min(hs):.1f}-{max(hs):.1f} m, footprint {sum(Polygon(b['pts']).area for b in buildings) / 1e4:.1f} ha")
    log(f"[pois] {len(pois)} (named {sum(1 for p in pois if p['name'])})")
    log(f"[out] {out} {len(text.encode()) / 1024:.0f} KB  sha256 {hashlib.sha256(text.encode()).hexdigest()[:16]}")
    log(f"[out] preview {HERE / 'preview.png'}")

    errs = []
    if len(roads) < 100:
        errs.append("fewer than 100 roads — wrong bbox or empty OSM response")
    if len(ml) < 300:
        if a.fill != "zones":
            log(f"[check] WARN: only {len(ml)} ml buildings — accepted because --fill {a.fill} was chosen "
                "(no free footprint coverage for this town)")
        else:
            errs.append(f"only {len(ml)} ml buildings (expected >= 300) — coverage or query problem; "
                        "if the dataset really has no coverage here, rerun with --fill streets")
    errs += check_buildings(buildings, roads)
    t_range = max(terrain["h"]) / 10
    if not 5 <= t_range <= 200:
        errs.append(f"terrain range {t_range:.1f} m outside 5-200 m — wrong tile or projection")
    for e in errs:
        log(f"[check] FAIL: {e}")
    if not errs:
        log("[check] all sanity checks passed")
    elif not a.no_check:
        sys.exit(1)


if __name__ == "__main__":
    main()
