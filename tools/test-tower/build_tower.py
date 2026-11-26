"""
Builds the synthetic TEST-TOWER as a detailed web model from the fixture's own floor bands
(src/lib/explore/fixtures.ts, exported by export-tower.mts): a stone podium with a glazed
colonnade and a pool terrace, four residential floors of curtain wall with slab edges,
mullions, spandrels and balconies, and a rooftop plant room behind bronze louvres.

Every floor stands exactly in its band, and the model keeps the fixture's frame (1:10, centred
where `frame.originM` says), so floor picking, the floor outline in Google's scene and the
model's placement there are unchanged. Synthetic and lab-only: not a real building.

Usage (Blender 5.2):
  Blender --background --factory-startup --python build_tower.py -- --tower tower.json --out <dir> [--still]

Building frame: metres, x east, y up, z south. Model units: (building - originM) / metresPerUnit.
"""

import argparse
import json
import math
import os
import sys
import time

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sample-flat"))
import pbr_textures as PT  # noqa: E402  (generated, seamless PBR sets)
from blender_pbr import box_uv, texset, textured  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
parser = argparse.ArgumentParser()
parser.add_argument("--tower", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--still", action="store_true", help="also render a preview still")
args = parser.parse_args(argv)

TOWER = json.load(open(args.tower))
os.makedirs(args.out, exist_ok=True)
FRAME = TOWER["frame"]
OX, OY, OZ = FRAME["originM"]
S = FRAME["metresPerUnit"]
FLOORS = {f["id"]: f for f in TOWER["floors"]}
started = time.time()


def M(x, y, z):
    """Building metres to Blender model units (Blender: x east, y north, z up)."""
    return Vector(((x - OX) / S, -(z - OZ) / S, (y - OY) / S))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = bpy.data.collections.new("tower")
scene.collection.children.link(COL)


# ── Materials (plain PBR, so the GLB carries them to PlayCanvas and to Google's scene) ──

def srgb(r, g, b):
    return tuple((c / 255) ** 2.2 for c in (r, g, b))


def pbr(name, rgb, roughness, metallic=0.0, alpha=1.0, emission=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*srgb(*rgb), 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        try:
            mat.surface_render_method = "BLENDED"
        except AttributeError:
            mat.blend_method = "BLEND"
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*srgb(*emission[0]), 1)
        bsdf.inputs["Emission Strength"].default_value = emission[1]
    return mat


texset("travertine", lambda: PT.travertine(1024), normal=3.0)
texset("concrete", lambda: PT.concrete(512), normal=1.5)
texset("concrete-dark", lambda: PT.concrete(512, seed=44, base=(0.33, 0.32, 0.31)), normal=1.5)
texset("decking", lambda: PT.decking(1024), normal=3.0)
texset("mosaic", lambda: PT.pool_mosaic(512), normal=2.0)
texset("ripples", lambda: PT.ripples(512), normal=3.0)
texset("foliage", lambda: PT.foliage(512), normal=6.0)
texset("brushed", lambda: PT.brushed(512), normal=0.8)
texset("veneer", lambda: PT.veneer(512), normal=2.0)
texset("plaster", lambda: PT.plaster(512), normal=0.5)
texset("linen", lambda: PT.linen(512), normal=2.0)
texset("oak", lambda: PT.oak_planks(512, 2.0, 0.19, base=(0.72, 0.58, 0.43)), normal=2.0)

MAT = {
    # Names the lab's material looks refer to are kept (src/app/labs/[lab]/page.tsx).
    # Google's 3D scene renders the file's own materials (the lab's looks apply only in the PlayCanvas
    # viewer) with no sky to reflect, so a strongly metallic glass reads black there. A tinted,
    # low-metal glass keeps a blue-grey facade in both.
    "glass": pbr("curtain-glass", (104, 132, 146), 0.08, 0.22),
    "spandrel": pbr("spandrel", (52, 60, 66), 0.32, 0.2),
    "slab": textured("slab-white", "concrete", 3.0, srgb(230, 226, 216)),
    "stone": textured("podium-stone", "travertine", 2.4),
    "bronze": textured("bronze", "brushed", 0.5, srgb(138, 106, 74), metallic=0.9),
    "frame": textured("mullion-aluminium", "brushed", 0.5, srgb(70, 72, 74), metallic=0.85),
    "rail-glass": pbr("balustrade-glass", (190, 214, 214), 0.04, 0.0, alpha=0.3),
    "core": pbr("plant-core", (74, 76, 78), 0.7),
    "deck": textured("timber-deck", "decking", 2.0),
    "planter": textured("planter", "concrete-dark", 1.5),
    "green": textured("planting", "foliage", 1.2),
    "bark": pbr("bark", (74, 58, 44), 0.9),
    "water": textured("pool-water", "ripples", 2.0, srgb(70, 160, 178)),
    "pool-tile": textured("pool-tile", "mosaic", 0.5),
    "coping": textured("pool-coping", "concrete", 1.5, srgb(240, 236, 228)),
    "lounger": textured("lounger", "linen", 0.6, srgb(238, 232, 220)),
    "soffit": textured("soffit-timber", "veneer", 1.2, srgb(176, 128, 88)),
    "lobby-glow": pbr("lobby-light", (250, 236, 210), 0.5, emission=((255, 214, 160), 1.2)),
    "interior": pbr("lobby-interior", (120, 104, 90), 0.8),
    # Behind the glass: rooms rather than an empty shell.
    "room-floor": textured("interior-floor", "oak", 2.0),
    "room-ceiling": textured("interior-ceiling", "plaster", 2.0, srgb(238, 234, 228)),
    "room-wall": textured("interior-wall", "plaster", 2.0, srgb(206, 196, 182)),
    "room-light": pbr("interior-light", (255, 244, 226), 0.5, emission=((255, 222, 178), 2.4)),
    "curtain": textured("interior-curtain", "linen", 0.6, srgb(236, 230, 218)),
}

BUCKETS = {key: [] for key in MAT}  # one mesh per material: few draw calls on the web


def add_box(key, lo, hi):
    """An axis-aligned box between two building-metre corners, into a material's mesh."""
    a, b = M(*lo), M(*hi)
    BUCKETS[key].append((Vector(map(min, a, b)), Vector(map(max, a, b))))


def add_sphere(key, centre, radius):
    BUCKETS[key].append(("sphere", M(*centre), radius / S))


def add_lump(key, centre, radius, seed):
    """A foliage clump: an icosphere pushed in and out by smooth noise, so it reads as leaves, not a ball."""
    BUCKETS[key].append(("lump", M(*centre), radius / S, seed))


def add_poly(key, points, y, up=True):
    """A flat polygon at height `y` through building-metre (x, z) points, facing up or down."""
    BUCKETS[key].append(("poly", [M(x, y, z) for x, z in points], up))


def add_tree(x, y0, z, height, spread, seed):
    """A small tree: a trunk and three or four overlapping canopy clumps."""
    trunk = height * 0.45
    add_box("bark", (x - 0.07, y0, z - 0.07), (x + 0.07, y0 + trunk + spread * 0.4, z + 0.07))
    rng = [math.sin(seed * 12.9898 + k * 78.233) * 43758.5453 % 1 for k in range(12)]
    for k in range(3 + int(rng[0] * 2)):
        dx = (rng[1 + k] - 0.5) * spread * 0.8
        dz = (rng[5 + k] - 0.5) * spread * 0.8
        r = spread * (0.45 + 0.25 * rng[9 + k % 3])
        add_lump("green", (x + dx, y0 + trunk + spread * (0.5 + 0.3 * rng[2 + k]), z + dz), r, seed * 7 + k)


def inset_ring(ring, d):
    """An axis-aligned footprint moved `d` metres inward along both edge normals at each corner."""
    edges = edges_of(ring)
    n = len(ring)
    out = []
    for i in range(n):
        a, b = edges[i - 1], edges[i]
        out.append((ring[i][0] - d * (a["out"][0] + b["out"][0]), ring[i][1] - d * (a["out"][1] + b["out"][1])))
    return out


def edges_of(ring):
    """Edges of a footprint with their outward normals (x, z), whatever the winding."""
    area = sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))
    sign = 1 if area > 0 else -1
    out = []
    for i in range(len(ring)):
        (ax, az), (bx, bz) = ring[i], ring[(i + 1) % len(ring)]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        out.append({"a": (ax, az), "b": (bx, bz), "len": length, "dir": (dx / length, dz / length), "out": (sign * dz / length, -sign * dx / length)})
    return out


def along(edge, s, offset):
    """A point `s` metres along an edge, `offset` metres outward from it."""
    (ax, az), (dx, dz), (nx, nz) = edge["a"], edge["dir"], edge["out"]
    return ax + dx * s + nx * offset, az + dz * s + nz * offset


def edge_box(key, edge, s0, s1, o0, o1, y0, y1):
    """A box spanning [s0, s1] along an axis-aligned edge and [o0, o1] outward from it."""
    x0, z0 = along(edge, s0, o0)
    x1, z1 = along(edge, s1, o1)
    add_box(key, (min(x0, x1), y0, min(z0, z1)), (max(x0, x1), y1, max(z0, z1)))


# ── Podium: the lobby band, a glazed colonnade under a stone fascia, a terrace on top ──

lobby = FLOORS["lobby"]["band"]
L0, L1 = lobby["baseM"], lobby["topM"]
tower_ring = None
for f in TOWER["floors"]:
    if f["kind"] == "residential" and f.get("band"):
        tower_ring = f["band"]["footprints"][0]
        break

for ring in lobby["footprints"]:
    for e in edges_of(ring):
        # Fascia and roof slab edge.
        edge_box("stone", e, -0.2, e["len"] + 0.2, -0.3, 0.2, L1 - 0.55, L1)
        # Recessed shopfront glazing with a dark interior behind it, and a warm ceiling.
        edge_box("glass", e, 0.9, e["len"] - 0.9, -1.25, -1.2, L0, L1 - 0.55)
        edge_box("interior", e, 0.9, e["len"] - 0.9, -3.2, -3.0, L0, L1 - 0.55)
        edge_box("lobby-glow", e, 1.2, e["len"] - 1.2, -3.0, -1.25, L1 - 0.6, L1 - 0.56)
        for k in range(int(e["len"] // 2.5)):
            s = 1.0 + k * 2.5
            if s + 0.06 < e["len"] - 0.9:
                edge_box("bronze", e, s, s + 0.06, -1.24, -1.1, L0, L1 - 0.55)
        # Stone columns on the line of the facade.
        n = max(2, int(e["len"] // 6) + 1)
        for k in range(n):
            s = 0.3 + k * (e["len"] - 0.6) / (n - 1)
            edge_box("stone", e, s - 0.3, s + 0.3, -0.3, 0.3, L0, L1 - 0.55)
    xs = [p[0] for p in ring]
    zs = [p[1] for p in ring]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    add_box("stone", (x0 + 1.25, L0, z0 + 1.25), (x1 - 1.25, L0 + 0.05, z1 - 1.25))
    add_box("slab", (x0 + 0.2, L1 - 0.6, z0 + 0.2), (x1 - 0.2, L1 - 0.55, z1 - 0.2))
    # Terrace: timber deck, glass balustrade on the podium edge, planters, a pool in the tower's notch.
    add_box("deck", (x0 + 0.2, L1, z0 + 0.2), (x1 - 0.2, L1 + 0.05, z1 - 0.2))
    for e in edges_of(ring):
        edge_box("rail-glass", e, 0.2, e["len"] - 0.2, -0.24, -0.2, L1 + 0.05, L1 + 1.15)
        edge_box("bronze", e, 0.2, e["len"] - 0.2, -0.26, -0.18, L1 + 1.15, L1 + 1.2)
        edge_box("planter", e, 1.0, e["len"] - 1.0, -1.2, -0.4, L1 + 0.05, L1 + 0.6)
        edge_box("green", e, 1.05, e["len"] - 1.05, -1.15, -0.45, L1 + 0.6, L1 + 0.75)
        for k in range(int((e["len"] - 2) // 1.6)):
            cx, cz = along(e, 1.4 + k * 1.6, -0.8)
            add_lump("green", (cx, L1 + 0.85, cz), 0.38 + 0.12 * ((k * 37) % 5) / 4, k * 13 + int(e["len"]))

# The pool sits in the notch of the L-shaped tower: x 2..12, z 3..9 at the fixture's footprint.
add_box("coping", (3.2, L1 + 0.05, 4.0), (11.2, L1 + 0.12, 8.0))
# Mosaic just above the deck, seen through semi-transparent water inside the coping.
add_box("pool-tile", (3.5, L1 + 0.05, 4.3), (10.9, L1 + 0.056, 7.7))
add_box("water", (3.5, L1 + 0.07, 4.3), (10.9, L1 + 0.09, 7.7))
for k in range(4):
    add_box("lounger", (3.6 + k * 1.9, L1 + 0.05, 8.35), (4.3 + k * 1.9, L1 + 0.42, 10.2))
for cx, cz in ((-13.2, 10.6), (13.2, 10.6), (13.2, -10.6), (-13.2, -10.6)):
    add_box("planter", (cx - 0.7, L1 + 0.05, cz - 0.7), (cx + 0.7, L1 + 0.8, cz + 0.7))
    add_tree(cx, L1 + 0.8, cz, 3.4, 1.7, int(abs(cx * 10 + cz)))

# Entrance canopy on the south side.
add_box("slab", (-4.0, L1 - 1.0, 12.0), (4.0, L1 - 0.82, 15.0))
for cx in (-3.6, 3.6):
    add_box("bronze", (cx - 0.06, L0, 14.6), (cx + 0.06, L1 - 1.0, 14.72))


# ── Residential floors: curtain wall between slab edges, mullions, spandrels, balconies ──

# Balconies, by edge index of the tower footprint and span along it (metres from the edge's start).
# Kept off the north and west faces of the sample flat (x −12..1 on the north, the west face),
# whose 360° views show plain glass.
BALCONIES = {0: [(14.5, 23.2)], 1: [(1.0, 11.0)], 2: [(1.0, 9.0)], 4: [(1.2, 13.0)]}
# Above the sample flat's floors, the north and west faces get balconies too.
UPPER_BALCONIES = {0: [(0.8, 12.6)], 5: [(1.0, 17.0)]}
SAMPLE_FLAT_FLOORS = {"level-1", "level-2"}
MULLION = 1.5
residential = [f for f in TOWER["floors"] if f["kind"] == "residential" and f.get("band")]
for f in residential:
    b, t = f["band"]["baseM"], f["band"]["topM"]
    for ring in f["band"]["footprints"]:
        for i, e in enumerate(edges_of(ring)):
            # Slab edge, a white band that wraps the corners.
            edge_box("slab", e, -0.18, e["len"] + 0.18, -0.25, 0.18, b, b + 0.42)
            # Spandrel and vision glass, set back from the slab edge.
            edge_box("spandrel", e, 0.0, e["len"], -0.12, -0.08, b + 0.42, b + 0.95)
            edge_box("glass", e, 0.0, e["len"], -0.12, -0.08, b + 0.95, t)
            # Mullions every 1.5 m (deeper every third, as pilasters), and a transom at the spandrel line.
            n = max(1, round(e["len"] / MULLION))
            for k in range(n + 1):
                s = min(max(k * e["len"] / n, 0.04), e["len"] - 0.04)
                deep = k % 3 == 0
                edge_box("frame", e, s - (0.05 if deep else 0.03), s + (0.05 if deep else 0.03), -0.1, 0.22 if deep else 0.08, b + 0.42, t)
            edge_box("frame", e, 0.0, e["len"], -0.1, 0.04, b + 0.92, b + 0.97)
            spans = BALCONIES.get(i, []) + ([] if f["id"] in SAMPLE_FLAT_FLOORS else UPPER_BALCONIES.get(i, []))
            for s0, s1 in spans:
                s1 = min(s1, e["len"] - 0.3)
                edge_box("slab", e, s0, s1, 0.18, 1.7, b, b + 0.24)
                edge_box("soffit", e, s0 + 0.04, s1 - 0.04, 0.2, 1.66, b - 0.012, b)
                edge_box("deck", e, s0 + 0.05, s1 - 0.05, 0.2, 1.6, b + 0.24, b + 0.26)
                edge_box("rail-glass", e, s0, s1, 1.62, 1.66, b + 0.26, b + 1.3)
                edge_box("bronze", e, s0, s1, 1.6, 1.7, b + 1.3, b + 1.35)
                for s in (s0, s1):
                    edge_box("rail-glass", e, s - 0.02, s + 0.02, 0.18, 1.66, b + 0.26, b + 1.3)
                # A planter at one end of most balconies.
                if (i + int(b)) % 3 != 0:
                    edge_box("planter", e, s1 - 0.9, s1 - 0.1, 1.05, 1.5, b + 0.26, b + 0.7)
                    cx, cz = along(e, s1 - 0.5, 1.27)
                    add_lump("green", (cx - 0.15, b + 0.85, cz), 0.3, int(b * 10) + i)
                    add_lump("green", (cx + 0.15, b + 0.8, cz + 0.05), 0.24, int(b * 10) + i + 5)

        # Rooms behind the glass: a timber floor, a ceiling with lit panels, a core, partitions,
        # and curtains drawn across some bays. Seen through the curtain glass, the building reads as
        # occupied rather than an empty shell.
        inner = inset_ring(ring, 0.14)
        add_poly("room-floor", inner, b + 0.43, up=True)
        add_poly("room-ceiling", inner, t - 0.005, up=False)
        for i, e in enumerate(edges_of(ring)):
            bays = max(1, int(e["len"] // 3.0))
            for k in range(bays):
                s0 = k * e["len"] / bays
                s1 = (k + 1) * e["len"] / bays
                lit = math.sin((b * 31 + i * 17 + k * 7) * 12.9898) * 43758.5453 % 1
                if lit < 0.62:
                    edge_box("room-light", e, s0 + 0.6, s1 - 0.6, -2.6, -1.4, t - 0.03, t - 0.008)
                if 0.62 <= lit < 0.9:
                    edge_box("curtain", e, s0 + 0.3, s0 + 0.3 + (s1 - s0) * 0.45, -0.32, -0.28, b + 0.45, t - 0.06)
                if k > 0 and k % 2 == 0 and e["len"] > 8:
                    edge_box("room-wall", e, s0 - 0.06, s0 + 0.06, -4.2, -0.4, b + 0.43, t - 0.005)
        add_box("room-wall", (-4.0, b + 0.43, -3.0), (1.5, t - 0.005, 2.5))

# Corner fins: white, full height of the residential floors and a little above the roof.
top = max(f["band"]["topM"] for f in residential)
bottom = min(f["band"]["baseM"] for f in residential)
for x, z in tower_ring:
    add_box("stone", (x - 0.24, bottom, z - 0.24), (x + 0.24, top + 1.4, z + 0.24))

# Roof: a concrete deck with a timber terrace, planters and a pergola, a glass parapet, and the
# plant room behind bronze louvres.
add_poly("slab", tower_ring, top + 0.35, up=True)
add_box("deck", (-11.4, top + 0.35, 3.6), (1.4, top + 0.4, 8.4))
for k in range(16):
    x0 = -11.0 + k * 0.78
    add_box("soffit", (x0, top + 2.85, 3.8), (x0 + 0.08, top + 2.97, 8.2))
for x0 in (-11.0, -5.4, 0.8):
    for z0 in (3.8, 8.1):
        add_box("frame", (x0 - 0.06, top + 0.4, z0 - 0.06), (x0 + 0.06, top + 2.85, z0 + 0.06))
    add_box("frame", (x0 - 0.06, top + 2.75, 3.74), (x0 + 0.06, top + 2.85, 8.26))
for x0 in (-11.2, -8.4):
    add_box("planter", (x0, top + 0.4, -8.3), (x0 + 2.2, top + 0.95, -7.3))
    for k in range(4):
        add_lump("green", (x0 + 0.35 + k * 0.5, top + 1.05, -7.8), 0.32, int(x0 * 3) + k)
for e in edges_of(tower_ring):
    edge_box("slab", e, -0.18, e["len"] + 0.18, -0.25, 0.18, top, top + 0.35)
    edge_box("rail-glass", e, 0.0, e["len"], -0.05, -0.01, top + 0.35, top + 1.4)
    edge_box("bronze", e, 0.0, e["len"], -0.07, 0.01, top + 1.4, top + 1.45)
xs = [p[0] for p in tower_ring]
zs = [p[1] for p in tower_ring]
plant = FLOORS["plant"]["band"]
for ring in plant["footprints"]:
    px = [p[0] for p in ring]
    pz = [p[1] for p in ring]
    add_box("core", (min(px) + 0.4, plant["baseM"], min(pz) + 0.4), (max(px) - 0.4, plant["topM"] - 0.15, max(pz) - 0.4))
    add_box("slab", (min(px), plant["topM"] - 0.15, min(pz)), (max(px), plant["topM"], max(pz)))
    for e in edges_of(ring):
        n = int(e["len"] / 0.32)
        for k in range(n):
            s = 0.16 + k * (e["len"] - 0.32) / max(1, n - 1)
            edge_box("bronze", e, s - 0.03, s + 0.03, -0.05, 0.15, plant["baseM"], plant["topM"] - 0.15)


# ── Meshes: one per material ──────────────────────────────────────────────────

objects = []
for key, items in BUCKETS.items():
    if not items:
        continue
    mesh = bpy.data.meshes.new(f"tower-{key}")
    bm = bmesh.new()
    for item in items:
        if item[0] == "sphere":
            _, centre, radius = item
            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
            bmesh.ops.translate(bm, vec=centre, verts=res["verts"])
        elif item[0] == "lump":
            _, centre, radius, seed = item
            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
            for v in res["verts"]:
                d = v.co.normalized()
                bumps = (math.sin(d.x * 5.1 + seed) * math.sin(d.y * 4.3 + seed * 1.7) * math.sin(d.z * 6.7 + seed * 2.3)
                         + 0.5 * math.sin(d.x * 11.3 + d.z * 9.1 + seed * 3.1))
                v.co = d * radius * (1.0 + 0.22 * bumps) * Vector((1.0, 1.0, 0.85))
            bmesh.ops.translate(bm, vec=centre, verts=res["verts"])
        elif item[0] == "poly":
            _, points, up = item
            verts = [bm.verts.new(p) for p in points]
            face = bm.faces.new(verts)
            face.normal_update()
            if (face.normal.z > 0) != up:
                face.normal_flip()
        else:
            lo, hi = item
            res = bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=hi - lo, verts=res["verts"])
            bmesh.ops.translate(bm, vec=(hi + lo) / 2, verts=res["verts"])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(f"tower-{key}", mesh)
    obj.data.materials.append(MAT[key])
    COL.objects.link(obj)
    objects.append(obj)
    box_uv(obj, unit_m=S)
    if key == "green":
        for poly in obj.data.polygons:
            poly.use_smooth = True

for img in bpy.data.images:
    if img.name.startswith("tex-") and img.size[0] > 512:
        img.scale(512, 512)
bpy.ops.object.select_all(action="DESELECT")
for o in objects:
    o.select_set(True)
glb = os.path.join(args.out, "tower.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_cameras=False, export_lights=False, export_image_format="JPEG", export_jpeg_quality=84)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects)
report = {"blender": bpy.app.version_string, "glb": {"file": "tower.glb", "bytes": os.path.getsize(glb), "triangles": tris, "meshes": len(objects)}}
print(f"exported tower.glb {os.path.getsize(glb) / 1e6:.2f} MB, {tris} triangles", flush=True)

if args.still:
    # A quick daylight still to check the look; not used by the site.
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    sky = world.node_tree.nodes.new("ShaderNodeTexSky")
    world.node_tree.links.new(sky.outputs["Color"], world.node_tree.nodes["Background"].inputs["Color"])
    ground = bpy.data.objects.new("ground", bpy.data.meshes.new("ground"))
    bm = bmesh.new()
    res = bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=20)
    bmesh.ops.translate(bm, vec=M(0, 0, 0), verts=res["verts"])
    bm.to_mesh(ground.data)
    bm.free()
    ground.data.materials.append(pbr("ground", (150, 146, 136), 0.9))
    COL.objects.link(ground)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    COL.objects.link(cam)
    target = M(0, 9, 0)
    cam.location = M(-34, 22, -40)
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 40
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for dev in prefs.devices:
            dev.use = True
        scene.cycles.device = "GPU"
    except Exception:
        pass
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 1280, 800
    scene.render.filepath = os.path.join(args.out, "tower-still.jpg")
    scene.render.image_settings.file_format = "JPEG"
    bpy.ops.render.render(write_still=True)

report["total_s"] = round(time.time() - started, 1)
json.dump(report, open(os.path.join(args.out, "build.json"), "w"), indent=2)
print(json.dumps(report, indent=2))
