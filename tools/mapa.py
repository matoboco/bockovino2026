#!/usr/bin/env python3
"""Nakreslí obe mapy na webe zo skutočných údajov OpenStreetMap.

    python3 tools/mapa.py            stiahne údaje a prepíše web/assets/mapa-*.svg
    python3 tools/mapa.py osm.json   použije už stiahnuté údaje

Stačí samotný Python, nič sa neinštaluje. Údaje: © prispievatelia OpenStreetMap (ODbL).
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

VINARSTVO = (48.29820, 17.3496664)
OUT = Path(__file__).resolve().parent.parent / "web" / "assets"
BOX = "48.255,17.26,48.345,17.44"
BLIZKO = "48.285,17.325,48.312,17.375"
QUERY = f"""[out:json][timeout:60];
(
  way["landuse"="vineyard"]({BOX});
  relation["landuse"="vineyard"]({BOX});
  way["highway"~"^(motorway|primary|secondary|tertiary|unclassified|residential|living_street|service|track|pedestrian|motorway_link)$"]({BOX});
  way["railway"="rail"]({BOX});
  way["waterway"~"stream|river|canal"]({BOX});
  way["natural"="water"]({BOX});
  way["landuse"="forest"]({BOX});
  relation["landuse"="forest"]({BOX});
  way["natural"="wood"]({BOX});
  way["building"]({BLIZKO});
);
out body geom;"""


def load():
    if len(sys.argv) > 1:
        return json.loads(Path(sys.argv[1]).read_text())["elements"]
    request = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": QUERY}).encode(),
        headers={"User-Agent": "map-build-script"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)["elements"]


def simplify(points, tolerance):
    """Douglas-Peucker."""
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = points[0], points[-1]
    length = math.hypot(bx - ax, by - ay)
    worst, index = 0, 0
    for i, (x, y) in enumerate(points[1:-1], 1):
        d = (abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length
             if length else math.hypot(x - ax, y - ay))
        if d > worst:
            worst, index = d, i
    if worst <= tolerance:
        return [points[0], points[-1]]
    return simplify(points[:index + 1], tolerance)[:-1] + simplify(points[index:], tolerance)


class Mapa:
    def __init__(self, south, west, east, width, height):
        self.k = math.cos(math.radians(VINARSTVO[0]))
        self.scale = width / ((east - west) * self.k)
        self.north, self.west = south + height / self.scale, west
        self.width, self.height = width, height

    def xy(self, lat, lon):
        return (lon - self.west) * self.k * self.scale, (self.north - lat) * self.scale

    def lines(self, element):
        ways = [element] if element["type"] == "way" else [
            m for m in element.get("members", []) if m.get("geometry") and m.get("role") != "inner"]
        for way in ways:
            points = [self.xy(p["lat"], p["lon"]) for p in way.get("geometry", []) if p]
            if len(points) > 1 and self.visible(points):
                yield points

    def visible(self, points, margin=12):
        xs, ys = [p[0] for p in points], [p[1] for p in points]
        return (max(xs) > -margin and min(xs) < self.width + margin
                and max(ys) > -margin and min(ys) < self.height + margin)


def path(points, closed=False, digits=1):
    def n(value):
        return f"{value:.{digits}f}".rstrip("0").rstrip(".") if digits else str(round(value))
    first, *rest = points
    out, (px, py) = f"M{n(first[0])} {n(first[1])}", first
    px, py = round(px, digits), round(py, digits)
    out += "l" if rest else ""
    parts = []
    for x, y in rest:
        x, y = round(x, digits), round(y, digits)
        parts.append(f"{n(x - px)} {n(y - py)}")
        px, py = x, y
    return out + " ".join(parts).replace(" -", "-") + ("z" if closed else "")


def rows(polygon, gap):
    """Riadky viniča: rovnobežky s najdlhšou stranou pozemku, orezané jeho hranicou."""
    edges = list(zip(polygon, polygon[1:]))
    if not edges:
        return
    (ax, ay), (bx, by) = max(edges, key=lambda e: math.dist(*e))
    angle = math.atan2(by - ay, bx - ax)
    cos, sin = math.cos(-angle), math.sin(-angle)
    turned = [(x * cos - y * sin, x * sin + y * cos) for x, y in polygon]
    low, high = min(p[1] for p in turned), max(p[1] for p in turned)
    y = low + gap / 2
    while y < high:
        hits = sorted(x1 + (y - y1) * (x2 - x1) / (y2 - y1)
                      for (x1, y1), (x2, y2) in zip(turned, turned[1:]) if (y1 <= y) != (y2 <= y))
        for x1, x2 in zip(hits[::2], hits[1::2]):
            if x2 - x1 > gap:
                yield [(x * cos + y * sin, -x * sin + y * cos) for x in (x1, x2)]
        y += gap


def draw(elements, area, style, kinds, tolerance, digits=1, gap=None):
    groups = {name: [] for name, _ in kinds}
    for element in elements:
        tags = element.get("tags", {})
        for name, test in kinds:
            if not test(tags):
                continue
            for points in area.lines(element):
                closed = points[0] == points[-1]
                small = simplify(points[:len(points) // 2 + 1], tolerance)[:-1] + simplify(
                    points[len(points) // 2:], tolerance) if closed else simplify(points, tolerance)
                if closed and len(small) < 4:
                    continue
                if name == "vinice":
                    groups[name] += [path(r, digits=digits) for r in rows(small, gap)]
                else:
                    groups[name].append(path(small, closed, digits))
            break
    body = "".join(f'<path class="{name}" d="{"".join(d)}"/>' for name, d in groups.items() if d)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {area.width} {area.height}">'
            f"<style>path{{fill:none;stroke-linejoin:round;stroke-linecap:round}}{style}</style>{body}</svg>\n")


def road(*values):
    return lambda t: t.get("highway") in values


def main():
    elements = load()
    forest = lambda t: t.get("landuse") == "forest" or t.get("natural") == "wood"
    water = lambda t: t.get("natural") == "water"
    stream = lambda t: "waterway" in t
    rail = lambda t: t.get("railway") == "rail" and "service" not in t

    okolie = Mapa(48.2760, 17.2750, 17.4060, 1920, 860)
    svg = draw(elements, okolie, (
        ".les{fill:#b4bcc6}.voda{fill:#98a6bb}.potok{stroke:#98a6bb;stroke-width:1.2}"
        ".polna{stroke:#a9b1bf;stroke-width:.7}.ulica{stroke:#8d95a5;stroke-width:1.1}"
        ".cesta{stroke:#5c6272;stroke-width:2}.trat{stroke:#5c6272;stroke-width:1.6;stroke-dasharray:7 4;stroke-linecap:butt}"
        ".vinice{stroke:#23262f;stroke-width:1}"), [
        ("les", forest), ("voda", water), ("potok", stream),
        ("polna", road("track")), ("ulica", road("residential", "unclassified", "living_street", "tertiary")),
        ("cesta", road("motorway", "primary", "secondary")), ("trat", rail),
        ("vinice", lambda t: t.get("landuse") == "vineyard")], .6, 1, gap=4.2)
    (OUT / "mapa-vinice.svg").write_text(svg)

    obec = Mapa(48.2937, 17.3385, 17.3572, 1200, 900)
    svg = draw(elements, obec, (
        ".les{fill:#c9cfd8}.voda{fill:#98a6bb}.potok{stroke:#98a6bb;stroke-width:3}"
        ".polna{stroke:#c3c9d4;stroke-width:2;stroke-dasharray:8 6}.sluzobna{stroke:#fff;stroke-width:4}"
        ".domy{fill:#c0c6d2}.ulica{stroke:#fff;stroke-width:10}.cesta{stroke:#fff;stroke-width:16}"
        ".trat{stroke:#5c6272;stroke-width:3;stroke-dasharray:14 7;stroke-linecap:butt}.vinice{stroke:#7e8797;stroke-width:1.2}"), [
        ("les", forest), ("voda", water), ("vinice", lambda t: t.get("landuse") == "vineyard"),
        ("potok", stream), ("polna", road("track")), ("domy", lambda t: "building" in t),
        ("sluzobna", road("service")),
        ("ulica", road("residential", "unclassified", "living_street", "pedestrian")),
        ("cesta", road("primary", "secondary", "tertiary")), ("trat", rail)], .5, 0, gap=9)
    (OUT / "mapa-obec.svg").write_text(svg)

    for name, area in (("mapa-vinice", okolie), ("mapa-obec", obec)):
        x, y = area.xy(*VINARSTVO)
        size = (OUT / f"{name}.svg").stat().st_size // 1024
        print(f"{name}.svg  {size} kB, vinárstvo na {x / area.width:.2%} {y / area.height:.2%}")
        for place, lat, lon in (("Šenkvice", 48.3000, 17.3475), ("Modra", 48.3357, 17.3088), ("Vinosady", 48.31055, 17.29264),
                                ("Viničné", 48.2715, 17.3017), ("Pezinok", 48.28545, 17.2702), ("stanica", 48.30175, 17.34617)):
            x, y = area.xy(lat, lon)
            print(f"    {place}: {x / area.width:.1%} {y / area.height:.1%}")


main()
