"""
Builds the synthetic sample flat T 101 in Blender from its canonical scene
(src/lib/explore/sample-flat-scene.ts, exported by export-scene.mts), then
renders its 360-degree panoramas and exports its dollhouse GLB from that same
scene, so every view of the flat shows the same doors, windows and furniture.

Synthetic and lab-only: invented room sizes, CC0 furniture (Poly Haven,
research/interior-assets/ASSETS.json) and parametric pieces modelled here.

Usage (Blender 5.2):
  Blender --background --factory-startup --python build_scene.py -- \
      --scene scene.json --assets <research/interior-assets> --out <dir> \
      [--quality preview|final] [--only all|panos|glb] [--cameras living,bedroom]

Building frame (scene.json): metres, x east, y up, z south.
Blender frame: x east, y north, z up. A building point (x, y, z) is (x, -z, y).
"""

import argparse
import json
import math
from pathlib import Path
import os
import sys
import time

import bmesh
import bpy
from mathutils import Matrix, Vector


# ── Arguments ────────────────────────────────────────────────────────────────

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
parser = argparse.ArgumentParser()
parser.add_argument("--scene", required=True)
parser.add_argument("--assets", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--quality", choices=["preview", "final"], default="final")
parser.add_argument("--only", choices=["all", "panos", "glb"], default="all")
parser.add_argument("--cameras", default="")
parser.add_argument("--profile", choices=["baseline", "enhanced"], default="baseline",
                    help="baseline preserves the accepted asset; enhanced adds versioned architectural detail")
args = parser.parse_args(argv)

SCENE = json.load(open(args.scene))
os.makedirs(args.out, exist_ok=True)
QUALITY = {
    "preview": {"width": 1024, "samples": 48, "noise": 0.08},
    "final": {"width": 4096, "samples": 256, "noise": 0.02},
}[args.quality]
H = SCENE["ceilingHeightM"]
WALL = SCENE["wallThicknessM"]
ENHANCED = args.profile == "enhanced"
# Poly Haven models face −Y in Blender (towards the front view): turn them to face north at yaw 0.
ASSET_FRONT_YAW = 180.0
timings = {}
started = time.time()


def B(x, y, z):
    """Building metres to Blender coordinates."""
    return Vector((x, -z, y))


def yaw_to_blender(yaw_deg):
    """Scene yaw (0 north, 90 east: clockwise from above) to a Blender Z rotation (anticlockwise)."""
    return -math.radians(yaw_deg)


# ── Scene setup ──────────────────────────────────────────────────────────────

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"


def collection(name):
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    return col


C_ARCH = collection("architecture")
C_FURN = collection("furnishings")
C_CEIL = collection("ceiling")  # rendered in panoramas, left out of the dollhouse
C_LIGHT = collection("lights")
C_CAM = collection("cameras")
C_CITY = collection("city")  # the generated city and park outside the windows; panoramas only
C_CUT = collection("cutters")  # boolean cutters, never rendered or exported
C_CUT.hide_render = True
C_CUT.hide_viewport = True


# ── Materials ────────────────────────────────────────────────────────────────

def principled(name, color, roughness=0.6, metallic=0.0, **inputs):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    for key, value in inputs.items():
        bsdf.inputs[key].default_value = value
    return mat


def srgb(r, g, b):
    to = lambda c: (c / 255) ** 2.2
    return (to(r), to(g), to(b))


def image_material(name, image, roughness=0.5, bump=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    if bump:
        bmp = nodes.new("ShaderNodeBump")
        bmp.inputs["Strength"].default_value = bump
        links.new(tex.outputs["Color"], bmp.inputs["Height"])
        links.new(bmp.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def generated_image(name, size, pixel):
    """An image filled by `pixel(u, v) -> (r, g, b)` in linear 0–1; packed so it exports with the GLB."""
    img = bpy.data.images.new(name, size, size, alpha=False)
    px = [0.0] * (size * size * 4)
    for j in range(size):
        v = j / size
        for i in range(size):
            r, g, b = pixel(i / size, v)
            k = (j * size + i) * 4
            px[k], px[k + 1], px[k + 2], px[k + 3] = r, g, b, 1.0
    img.pixels = px
    img.pack()
    return img


def hash2(x, y):
    s = math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return s - math.floor(s)


def vnoise(x, y):
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b, c, d = hash2(ix, iy), hash2(ix + 1, iy), hash2(ix, iy + 1), hash2(ix + 1, iy + 1)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy


def oak_pixel(base):
    """Oak boards: one texture tile is 2 m square, boards 0.18 m wide running north–south.
    The fixture's floor colour is pulled towards a pale natural oak; a saturated tone reads orange
    once light has bounced round the room."""
    r, g, b = base
    lin = srgb(r * 0.3 + 204 * 0.7, g * 0.3 + 182 * 0.7, b * 0.3 + 154 * 0.7)

    def px(u, v):
        x, z = u * 2.0, v * 2.0
        board = math.floor(x / 0.18)
        offset = hash2(board, 7) * 2.4
        end = abs(((z + offset) % 1.2) - 0.6) > 0.596
        seam = abs(x / 0.18 - round(x / 0.18)) < 0.025
        grain = 0.86 + 0.18 * vnoise(x * 46, z * 2.4) + 0.1 * (hash2(board, 3) - 0.5) + 0.05 * vnoise(x * 160, z * 9)
        k = 0.66 if (seam or end) else grain
        return tuple(c * k for c in lin)

    return px


def tile_pixel(base):
    """Large-format stone tiles, 0.6 m, one texture tile 1.2 m square."""
    lin = srgb(*base)

    def px(u, v):
        x, z = u * 1.2, v * 1.2
        grout = abs(x / 0.6 - round(x / 0.6)) < 0.01 or abs(z / 0.6 - round(z / 0.6)) < 0.01
        k = 0.78 if grout else 0.95 + 0.07 * vnoise(x * 5, z * 5) + 0.03 * vnoise(x * 40, z * 40)
        return tuple(c * k for c in lin)

    return px


MAT = {
    "plaster": principled("plaster", srgb(238, 234, 226), 0.88),
    "ceiling": principled("ceiling", srgb(246, 244, 240), 0.9),
    "frame": principled("frame-dark-metal", srgb(52, 54, 56), 0.4, 0.8),
    "casing": principled("door-casing", srgb(226, 220, 210), 0.55),
    "fabric-oat": principled("fabric-oat", srgb(196, 184, 166), 0.95, **{"Sheen Weight": 0.4}),
    "fabric-taupe": principled("fabric-taupe", srgb(158, 142, 126), 0.95, **{"Sheen Weight": 0.4}),
    "linen-white": principled("linen-white", srgb(240, 236, 228), 0.95, **{"Sheen Weight": 0.3}),
    "linen-clay": principled("linen-clay", srgb(172, 120, 92), 0.95, **{"Sheen Weight": 0.3}),
    "wool-sand": principled("wool-sand", srgb(214, 202, 182), 1.0),
    "wool-grey": principled("wool-grey", srgb(184, 180, 172), 1.0),
    "stone-white": principled("stone-white", srgb(236, 232, 224), 0.25),
    "oak-light": principled("oak-light", srgb(196, 160, 118), 0.55),
    "walnut": principled("walnut", srgb(110, 78, 54), 0.5),
    "metal-bronze": principled("metal-bronze", srgb(150, 120, 86), 0.35, 1.0),
    "ceramic-white": principled("ceramic-white", srgb(246, 246, 244), 0.12),
    "mirror": principled("mirror", (0.9, 0.9, 0.9), 0.02, 1.0),
    "glow": principled("glow", (1, 0.9, 0.75), 0.5, **{"Emission Color": (1.0, 0.86, 0.66, 1), "Emission Strength": 6.0}),
    "cove-led": principled("cove-led", (1, 0.9, 0.75), 0.5, **{"Emission Color": (1.0, 0.82, 0.6, 1), "Emission Strength": 40.0}),
    "shade-glow": principled("shade-glow", srgb(240, 230, 212), 0.9, **{"Emission Color": (1.0, 0.84, 0.62, 1), "Emission Strength": 1.6, "Sheen Weight": 0.3}),
    "tv-black": principled("tv-black", (0.012, 0.012, 0.014), 0.06, 0.0, **{"Coat Weight": 1.0, "Coat Roughness": 0.03}),
    "hob-glass": principled("hob-glass", (0.01, 0.01, 0.012), 0.05, 0.0, **{"Coat Weight": 1.0}),
    "steel": principled("steel", srgb(170, 172, 174), 0.25, 1.0),
    "charcoal": principled("charcoal", srgb(34, 33, 32), 0.7),
    "plinth-dark": principled("plinth-dark", srgb(40, 34, 30), 0.6),
    "oak-pale": principled("oak-pale", srgb(214, 186, 150), 0.5),
}


# ── Textured PBR materials (generated, seamless; tools/sample-flat/pbr_textures.py) ──

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402  (bundled with Blender)
import pbr_textures as PT  # noqa: E402
from blender_pbr import box_uv, texset, textured  # noqa: E402


t0_tex = time.time()
texset("weave", lambda: PT.weave(512), normal=5.0)
texset("linen", lambda: PT.linen(512), normal=3.0)
texset("wool", lambda: PT.wool(512), normal=6.0)
texset("veneer", lambda: PT.veneer(512), normal=2.0)
texset("quartz", lambda: PT.quartz(512), normal=1.0)
texset("plaster", lambda: PT.plaster(512), normal=0.6)
texset("brushed", lambda: PT.brushed(512), normal=0.8)
texset("leather", lambda: PT.leather(512), normal=3.0)
texset("marble", lambda: PT.marble(1024), normal=1.0)
texset("marble-tiles", lambda: PT.tiles(1024, 1.2, 0.6, 0.003, stone=PT.marble(1024, seed=5, vein=(0.62, 0.62, 0.64), soft=0.6)), normal=2.0)
texset("floor-tiles", lambda: PT.tiles(1024, 1.2, 0.6, 0.003), normal=2.0)

MAT.update({
    "plaster": textured("plaster", "plaster", 2.0, srgb(238, 234, 226)),
    "ceiling": textured("ceiling", "plaster", 2.0, srgb(246, 244, 240)),
    "casing": textured("door-casing", "veneer", 1.0, srgb(232, 226, 214), normal_strength=0.5),
    "fabric-oat": textured("fabric-oat", "weave", 0.35, srgb(200, 188, 170), **{"Sheen Weight": 0.5}),
    "fabric-taupe": textured("fabric-taupe", "weave", 0.35, srgb(150, 134, 118), **{"Sheen Weight": 0.5}),
    "linen-white": textured("linen-white", "linen", 0.6, srgb(242, 238, 230), **{"Sheen Weight": 0.3}),
    "linen-clay": textured("linen-clay", "linen", 0.6, srgb(170, 112, 84), **{"Sheen Weight": 0.3}),
    "wool-sand": textured("wool-sand", "wool", 0.5, srgb(208, 194, 172)),
    "wool-grey": textured("wool-grey", "wool", 0.5, srgb(172, 168, 160)),
    "stone-white": textured("stone-white", "marble", 1.6),
    "oak-light": textured("oak-light", "veneer", 1.0, srgb(206, 168, 124)),
    "walnut": textured("walnut", "veneer", 1.0, srgb(118, 80, 54)),
    "oak-pale": textured("oak-pale", "veneer", 1.0, srgb(222, 196, 160)),
    "metal-bronze": textured("metal-bronze", "brushed", 0.3, srgb(160, 126, 88), metallic=1.0),
    "steel": textured("steel", "brushed", 0.3, srgb(196, 198, 200), metallic=1.0),
    "leather-tan": textured("leather-tan", "leather", 0.4, srgb(150, 104, 70)),
    "quartz": textured("quartz", "quartz", 1.0, srgb(244, 242, 238)),
})
timings_tex = round(time.time() - t0_tex, 1)


def glass_material(name, render=True):
    """Window and shower glass. For rendering, shadow rays pass straight through (daylight reaches the
    room as it does through clear glass); for the GLB, a plain see-through material (exporters keep it)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.86, 0.93, 0.95, 1)
    bsdf.inputs["Roughness"].default_value = 0.02
    bsdf.inputs["Alpha"].default_value = 0.22
    if render:
        out = nodes["Material Output"]
        glass = nodes.new("ShaderNodeBsdfGlass")
        glass.inputs["Roughness"].default_value = 0.0
        glass.inputs["IOR"].default_value = 1.45
        transparent = nodes.new("ShaderNodeBsdfTransparent")
        path = nodes.new("ShaderNodeLightPath")
        mix = nodes.new("ShaderNodeMixShader")
        links.new(path.outputs["Is Shadow Ray"], mix.inputs["Fac"])
        links.new(glass.outputs["BSDF"], mix.inputs[1])
        links.new(transparent.outputs["BSDF"], mix.inputs[2])
        links.new(mix.outputs["Shader"], out.inputs["Surface"])
    try:
        mat.surface_render_method = "BLENDED"
    except AttributeError:
        mat.blend_method = "BLEND"
    return mat


MAT["glass"] = glass_material("glass")
MAT_EXPORT_GLASS = glass_material("glass-export", render=False)

FLOOR_MAT = {}
for room in SCENE["rooms"]:
    key = (room["floor"], tuple(room["floorColour"]))
    if key not in FLOOR_MAT:
        n = len(FLOOR_MAT)
        if room["floor"] == "tile":
            FLOOR_MAT[key] = (textured(f"floor-tile-{n}", "floor-tiles", 1.2), 1.2)
        else:
            # The fixture's floor colour, pulled towards a pale natural oak (a saturated tone reads orange
            # once light has bounced round the room).
            r, g, b = room["floorColour"]
            tone = tuple(((c * 0.35 + p * 0.65) / 255) ** 1.0 for c, p in zip((r, g, b), (196, 160, 118)))
            texset(f"oak-{n}", lambda tone=tone, n=n: PT.oak_planks(1024, 2.0, 0.19, seed=11 + n, base=tone), normal=3.0)
            FLOOR_MAT[key] = (textured(f"floor-oak-{n}", f"oak-{n}", 2.0), 2.0)


def art_pixel(bg, shapes):
    """A quiet abstract print: soft discs, an arch and a band over a paper ground. Generated, not copied."""
    bgl = srgb(*bg)
    cols = [srgb(*c) for c in shapes]

    def smooth(e0, e1, x):
        t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
        return t * t * (3 - 2 * t)

    def px(u, v):
        r, g, b = bgl
        grain = 0.97 + 0.04 * vnoise(u * 300, v * 300)
        layers = [
            (cols[0], 1 - smooth(0.2, 0.215, math.hypot(u - 0.36, v - 0.58))),
            (cols[1], (1 - smooth(0.3, 0.31, math.hypot(u - 0.68, (v - 0.3) * 1.0))) * (1 - smooth(0.3, 0.305, v))),
            (cols[2], (1 - smooth(0.012, 0.016, abs(v - 0.2))) * smooth(0.12, 0.13, u) * (1 - smooth(0.86, 0.87, u))),
        ]
        for c, a in layers:
            a *= 0.92
            r, g, b = r + (c[0] - r) * a, g + (c[1] - g) * a, b + (c[2] - b) * a
        return (r * grain, g * grain, b * grain)

    return px


ART = {
    "art-sand": ((234, 224, 206), [(190, 118, 82), (132, 132, 98), (58, 56, 54)]),
    "art-clay": ((226, 210, 192), [(160, 94, 70), (214, 176, 136), (86, 78, 70)]),
    "art-olive": ((230, 228, 216), [(118, 126, 94), (204, 170, 120), (66, 68, 62)]),
}
for key, (bg, shapes) in ART.items():
    MAT[key] = image_material(key, generated_image(key, 384, art_pixel(bg, shapes)), 0.85)


def marble_pixel(u, v):
    """Pale stone with soft grey veining; one tile of the texture is 1.2 m square."""
    x, y = u * 1.2, v * 1.2
    warp = 1.6 * vnoise(x * 2.2, y * 2.2) + 0.8 * vnoise(x * 5.0, y * 5.0) + 0.3 * vnoise(x * 13, y * 13)
    vein = abs(math.sin((x * 1.3 + y * 2.1) * 2.4 + warp * 3.2))
    k = 1.0 - 0.1 * max(0.0, 1.0 - vein * 14.0) - 0.035 * max(0.0, 1.0 - vein * 4.0)
    joint = abs(x / 0.6 - round(x / 0.6)) < 0.004 or abs(y / 1.2 - round(y / 1.2)) < 0.003
    base = srgb(238, 236, 232)
    k = 0.86 if joint else k * (0.98 + 0.03 * vnoise(x * 30, y * 30))
    return tuple(c * k for c in base)


def wall_material(name, image, tile):
    """An image laid on a wall by the object's own coordinates (x across it, z up), so a box needs no UVs."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    coords = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    comb = nodes.new("ShaderNodeCombineXYZ")
    scale = nodes.new("ShaderNodeVectorMath")
    scale.operation = "SCALE"
    scale.inputs["Scale"].default_value = 1.0 / tile
    links.new(coords.outputs["Object"], sep.inputs["Vector"])
    links.new(sep.outputs["X"], comb.inputs["X"])
    links.new(sep.outputs["Z"], comb.inputs["Y"])
    links.new(comb.outputs["Vector"], scale.inputs["Vector"])
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    links.new(scale.outputs["Vector"], tex.inputs["Vector"])
    bsdf = nodes["Principled BSDF"]
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.18
    return mat


MAT["marble"] = textured("marble", "marble-tiles", 1.2)


# ── Mesh helpers ─────────────────────────────────────────────────────────────

def new_object(name, col, build):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    build(bm)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    return obj


def box(bm, lo, hi):
    """An axis-aligned box from two Blender-space corners."""
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    size = Vector(hi) - Vector(lo)
    centre = (Vector(hi) + Vector(lo)) / 2
    bmesh.ops.scale(bm, vec=size, verts=verts)
    bmesh.ops.translate(bm, vec=centre, verts=verts)
    return verts


def box_object(name, col, mat, lo, hi, bevel=0.0, segments=3):
    obj = new_object(name, col, lambda bm: box(bm, lo, hi))
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "NONE"
    shade_smooth(obj, bevel > 0)
    return obj


def shade_smooth(obj, smooth):
    for poly in obj.data.polygons:
        poly.use_smooth = smooth
    if smooth:
        try:
            obj.modifiers.new("smooth-by-angle", "SMOOTH_BY_ANGLE")
        except Exception:
            pass


def soft_box(name, col, mat, lo, hi, bevel, subdivide=1):
    """A cushion: a bevelled box, subdivided so it reads as upholstery."""
    obj = box_object(name, col, mat, lo, hi, bevel=bevel, segments=4)
    if subdivide:
        sub = obj.modifiers.new("subdivide", "SUBSURF")
        sub.levels = subdivide
        sub.render_levels = subdivide
    return obj


def cylinder(name, col, mat, cx, cy, r0, z0, z1, r1=None, segments=32, cap=True, smooth=True):
    """A cylinder or cone along local Z from z0 to z1, centred at (cx, cy)."""
    def build(bm):
        res = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segments, radius1=r0, radius2=r0 if r1 is None else r1, depth=z1 - z0)
        bmesh.ops.translate(bm, vec=Vector((cx, cy, (z0 + z1) / 2)), verts=res["verts"])

    obj = new_object(name, col, build)
    obj.data.materials.append(mat)
    shade_smooth(obj, smooth)
    return obj


def point_light(name, parent, local, watts, radius=0.05, color=(1.0, 0.84, 0.62)):
    light = bpy.data.lights.new(name, "POINT")
    light.energy = watts
    light.color = color
    light.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, light)
    obj.parent = parent
    obj.location = local
    C_LIGHT.objects.link(obj)
    return obj


# ── Architecture: floors, walls with openings, window glass, ceiling ─────────

for room in SCENE["rooms"]:
    poly = room["polygonM"]
    mat, tile = FLOOR_MAT[(room["floor"], tuple(room["floorColour"]))]

    def build_floor(bm, poly=poly):
        verts = [bm.verts.new(B(x, 0.0, z)) for x, z in poly]
        face = bm.faces.new(verts)
        if face.normal.z < 0:
            face.normal_flip()
        uv = bm.loops.layers.uv.new("UVMap")
        for loop in face.loops:
            co = loop.vert.co
            loop[uv].uv = (co.x / tile, co.y / tile)

    floor = new_object(f"floor-{room['id']}", C_ARCH, build_floor)
    floor.data.materials.append(mat)

    def build_ceiling(bm, poly=poly):
        verts = [bm.verts.new(B(x, H, z)) for x, z in poly]
        face = bm.faces.new(verts)
        if face.normal.z > 0:
            face.normal_flip()

    ceiling = new_object(f"ceiling-{room['id']}", C_CEIL, build_ceiling)
    ceiling.data.materials.append(MAT["ceiling"])

# Walls: every wall line once. Room edges that lie on the same line (the living room's east wall is
# also the bedroom's and the bathroom's west wall) are merged first; two coincident walls would
# overlap face for face, which renders black.
lines = {}
for room in SCENE["rooms"]:
    ring = room["polygonM"]
    for i in range(len(ring)):
        (ax, az), (bx, bz) = ring[i], ring[(i + 1) % len(ring)]
        if abs(az - bz) < 1e-6:
            lines.setdefault(("h", round(az, 4)), []).append([min(ax, bx), max(ax, bx)])
        elif abs(ax - bx) < 1e-6:
            lines.setdefault(("v", round(ax, 4)), []).append([min(az, bz), max(az, bz)])
        else:
            raise ValueError("walls must be axis-aligned")

edges = {}
for (axis, fixed), spans in lines.items():
    spans.sort()
    merged = [spans[0][:]]
    for lo, hi in spans[1:]:
        if lo <= merged[-1][1] + 1e-6:
            merged[-1][1] = max(merged[-1][1], hi)
        else:
            merged.append([lo, hi])
    for lo, hi in merged:
        a_pt = (lo, fixed) if axis == "h" else (fixed, lo)
        b_pt = (hi, fixed) if axis == "h" else (fixed, hi)
        edges[(axis, fixed, lo)] = {"a": a_pt, "b": b_pt, "openings": []}

for o in SCENE["openings"]:
    (fx, fz), (tx, tz) = o["from"], o["to"]
    for key, edge in edges.items():
        (ax, az), (bx, bz) = edge["a"], edge["b"]
        horizontal = abs(az - bz) < 1e-6
        if horizontal and abs(fz - az) < 1e-6 and abs(tz - az) < 1e-6 and min(ax, bx) - 1e-6 <= min(fx, tx) and max(fx, tx) <= max(ax, bx) + 1e-6:
            span = (min(fx, tx), max(fx, tx))
        elif not horizontal and abs(fx - ax) < 1e-6 and abs(tx - ax) < 1e-6 and min(az, bz) - 1e-6 <= min(fz, tz) and max(fz, tz) <= max(az, bz) + 1e-6:
            span = (min(fz, tz), max(fz, tz))
        else:
            continue
        if not any(abs(s["from"] - span[0]) < 0.05 and abs(s["to"] - span[1]) < 0.05 for s in edge["openings"]):
            edge["openings"].append({"from": span[0], "to": span[1], "kind": o["kind"], "bottom": o["bottom"], "top": o["top"]})


def wall_piece(bm, horizontal, fixed, a, b, y0, y1, thickness=WALL):
    if b - a < 1e-3 or y1 - y0 < 1e-3:
        return
    t = thickness / 2
    if horizontal:
        box(bm, B(a, y0, fixed - t), B(b, y1, fixed + t))
    else:
        box(bm, B(fixed - t, y0, a), B(fixed + t, y1, b))


def build_walls(bm):
    for edge in edges.values():
        (ax, az), (bx, bz) = edge["a"], edge["b"]
        horizontal = abs(az - bz) < 1e-6
        fixed = az if horizontal else ax
        start, end = (min(ax, bx), max(ax, bx)) if horizontal else (min(az, bz), max(az, bz))
        cursor = start - WALL / 2
        for o in sorted(edge["openings"], key=lambda s: s["from"]):
            wall_piece(bm, horizontal, fixed, cursor, o["from"], 0, H)
            if o["kind"] == "door":
                wall_piece(bm, horizontal, fixed, o["from"], o["to"], o["top"], H)
            else:
                wall_piece(bm, horizontal, fixed, o["from"], o["to"], 0, o["bottom"])
                wall_piece(bm, horizontal, fixed, o["from"], o["to"], o["top"], H)
            cursor = o["to"]
        wall_piece(bm, horizontal, fixed, cursor, end + WALL / 2, 0, H)


walls = new_object("walls", C_ARCH, build_walls)
walls.data.materials.append(MAT["plaster"])


def build_openings():
    for n, edge in enumerate(edges.values()):
        (ax, az), (bx, bz) = edge["a"], edge["b"]
        horizontal = abs(az - bz) < 1e-6
        fixed = az if horizontal else ax
        for k, o in enumerate(edge["openings"]):
            name = f"opening-{n}-{k}"
            if o["kind"] == "window":
                glass = new_object(f"{name}-glass", C_ARCH, lambda bm: wall_piece(bm, horizontal, fixed, o["from"], o["to"], o["bottom"], o["top"], 0.016))
                glass.data.materials.append(MAT["glass"])

                def frame(bm):
                    f = 0.045
                    wall_piece(bm, horizontal, fixed, o["from"], o["to"], o["bottom"], o["bottom"] + f, WALL * 0.6)
                    wall_piece(bm, horizontal, fixed, o["from"], o["to"], o["top"] - f, o["top"], WALL * 0.6)
                    wall_piece(bm, horizontal, fixed, o["from"], o["from"] + f, o["bottom"], o["top"], WALL * 0.6)
                    wall_piece(bm, horizontal, fixed, o["to"] - f, o["to"], o["bottom"], o["top"], WALL * 0.6)
                    mid = (o["from"] + o["to"]) / 2
                    wall_piece(bm, horizontal, fixed, mid - 0.02, mid + 0.02, o["bottom"], o["top"], WALL * 0.5)

                fr = new_object(f"{name}-frame", C_ARCH, frame)
                fr.data.materials.append(MAT["frame"])
            else:
                def casing(bm):
                    c = 0.05
                    wall_piece(bm, horizontal, fixed, o["from"] - c, o["from"], 0, o["top"] + c, WALL + 0.03)
                    wall_piece(bm, horizontal, fixed, o["to"], o["to"] + c, 0, o["top"] + c, WALL + 0.03)
                    wall_piece(bm, horizontal, fixed, o["from"] - c, o["to"] + c, o["top"], o["top"] + c, WALL + 0.03)

                cs = new_object(f"{name}-casing", C_ARCH, casing)
                cs.data.materials.append(MAT["casing"])


build_openings()


def build_caps(bm):
    """Dark caps on every wall top: the cut-section look of a dollhouse. Above the ceiling, so never in a panorama."""
    for edge in edges.values():
        (ax, az), (bx, bz) = edge["a"], edge["b"]
        horizontal = abs(az - bz) < 1e-6
        fixed = az if horizontal else ax
        start, end = (min(ax, bx), max(ax, bx)) if horizontal else (min(az, bz), max(az, bz))
        wall_piece(bm, horizontal, fixed, start - WALL / 2, end + WALL / 2, H, H + 0.012, WALL + 0.002)


caps = new_object("wall-caps", C_ARCH, build_caps)
caps.data.materials.append(MAT["charcoal"])

# Lit coves: a lowered band round the room's edge with an LED strip on its inner ledge, washing the raised
# centre of the ceiling. Panoramas only (the ceiling collection), like the ceiling itself.
COVE_LOW, COVE_BAND, COVE_LEDGE = 2.62, 0.33, 0.12
for room in SCENE["rooms"]:
    if room.get("ceiling") != "cove":
        continue
    xs = [p[0] for p in room["polygonM"]]
    zs = [p[1] for p in room["polygonM"]]
    x0, x1, z0, z1 = min(xs) + WALL / 2, max(xs) - WALL / 2, min(zs) + WALL / 2, max(zs) - WALL / 2

    def ring(bm, inset0, inset1, y0, y1):
        box(bm, B(x0 + inset0, y0, z0 + inset0), B(x1 - inset0, y1, z0 + inset1))
        box(bm, B(x0 + inset0, y0, z1 - inset1), B(x1 - inset0, y1, z1 - inset0))
        box(bm, B(x0 + inset0, y0, z0 + inset1), B(x0 + inset1, y1, z1 - inset1))
        box(bm, B(x1 - inset1, y0, z0 + inset1), B(x1 - inset0, y1, z1 - inset1))

    band = new_object(f"cove-{room['id']}", C_CEIL, lambda bm: (ring(bm, 0, COVE_BAND, COVE_LOW, H), ring(bm, COVE_BAND, COVE_BAND + COVE_LEDGE, COVE_LOW, COVE_LOW + 0.1)))
    band.data.materials.append(MAT["ceiling"])
    led = new_object(f"cove-led-{room['id']}", C_CEIL, lambda bm: ring(bm, COVE_BAND + 0.015, COVE_BAND + 0.035, COVE_LOW + 0.1, COVE_LOW + 0.108))
    led.data.materials.append(MAT["cove-led"])


# ── Furnishings ──────────────────────────────────────────────────────────────

CREASES = bpy.data.textures.new("creases", "CLOUDS")
CREASES.noise_scale = 0.18


def place(obj_or_parent, f):
    x, y, z = f["position"]
    obj_or_parent.location = B(x, y, z)
    obj_or_parent.rotation_euler = (0, 0, yaw_to_blender(f["yawDeg"]))


def parametric(f):
    """Builds a parametric piece in its own frame, then turns and places it. Local frame: x across
    the piece (width), y towards its front (it faces +Y, north, at yaw 0), z up."""
    w, h, d = f["size"]
    kind = f["model"]
    mat = MAT.get(f.get("finish", ""), MAT["oak-light"])
    parent = bpy.data.objects.new(f["id"], None)
    C_FURN.objects.link(parent)
    parts = []

    def part(obj):
        obj.parent = parent
        parts.append(obj)
        return obj

    hx, hd = w / 2, d / 2
    # Local Blender coordinates: x right, y forward (north, the piece's front), z up.
    if kind == "rug":
        part(soft_box(f"{f['id']}-rug", C_FURN, mat, (-hx, -hd, 0), (hx, hd, 0.012), 0.004, 0))
    elif kind == "sofa":
        legs = MAT["metal-bronze"]
        part(box_object(f"{f['id']}-base", C_FURN, mat, (-hx, -hd, 0.12), (hx, hd, 0.3), bevel=0.03))
        seats = 3
        sw = (w - 0.36) / seats
        for i in range(seats):
            x0 = -hx + 0.18 + i * sw
            part(soft_box(f"{f['id']}-seat-{i}", C_FURN, mat, (x0 + 0.01, -hd + 0.04, 0.3), (x0 + sw - 0.01, hd - 0.22, 0.46), 0.05))
            part(soft_box(f"{f['id']}-back-{i}", C_FURN, mat, (x0 + 0.01, hd - 0.26, 0.4), (x0 + sw - 0.01, hd - 0.04, h - 0.02), 0.06))
            if ENHANCED:
                part(box_object(f"{f['id']}-seat-welt-{i}", C_FURN, MAT["linen-white"],
                                (x0 + 0.06, hd - 0.225, 0.445), (x0 + sw - 0.06, hd - 0.205, 0.462), bevel=0.008))
                for j, sx in enumerate((x0 + sw * 0.33, x0 + sw * 0.66)):
                    part(cylinder(f"{f['id']}-tuft-{i}-{j}", C_FURN, MAT["linen-white"],
                                  sx, hd - 0.145, 0.018, 0.49, 0.505, segments=12))
        part(soft_box(f"{f['id']}-arm-l", C_FURN, mat, (-hx, -hd, 0.12), (-hx + 0.18, hd, 0.62), 0.05))
        part(soft_box(f"{f['id']}-arm-r", C_FURN, mat, (hx - 0.18, -hd, 0.12), (hx, hd, 0.62), 0.05))
        part(soft_box(f"{f['id']}-pillow-1", C_FURN, MAT["linen-clay"], (-hx + 0.24, hd - 0.36, 0.44), (-hx + 0.66, hd - 0.2, 0.84), 0.06))
        part(soft_box(f"{f['id']}-pillow-2", C_FURN, MAT["linen-white"], (hx - 0.66, hd - 0.36, 0.44), (hx - 0.24, hd - 0.2, 0.84), 0.06))
        for sx in (-hx + 0.08, hx - 0.12):
            for sy in (-hd + 0.08, hd - 0.12):
                part(box_object(f"{f['id']}-leg", C_FURN, legs, (sx, sy, 0), (sx + 0.04, sy + 0.04, 0.12)))
    elif kind == "bed":
        # Headboard at the back (south, −Y local), foot at the front (+Y).
        part(box_object(f"{f['id']}-frame", C_FURN, mat, (-hx, -hd, 0.06), (hx, hd, 0.32), bevel=0.03))
        # Upholstered headboard: a back panel with vertical channels.
        part(box_object(f"{f['id']}-headboard-back", C_FURN, mat, (-hx - 0.06, -hd - 0.04, 0.06), (hx + 0.06, -hd + 0.02, h), bevel=0.01))
        channels = max(5, int((w + 0.12) / 0.22))
        cw = (w + 0.12) / channels
        for i in range(channels):
            x0 = -hx - 0.06 + i * cw
            part(soft_box(f"{f['id']}-channel-{i}", C_FURN, mat, (x0 + 0.006, -hd + 0.0, 0.34), (x0 + cw - 0.006, -hd + 0.09, h - 0.03), 0.04, subdivide=0))
        part(soft_box(f"{f['id']}-mattress", C_FURN, MAT["linen-white"], (-hx + 0.04, -hd + 0.1, 0.32), (hx - 0.04, hd - 0.04, 0.54), 0.06))
        duvet = part(soft_box(f"{f['id']}-duvet", C_FURN, MAT["linen-white"], (-hx + 0.01, -hd + 0.7, 0.5), (hx - 0.01, hd - 0.01, 0.6), 0.05, subdivide=2))
        creases = duvet.modifiers.new("creases", "DISPLACE")
        creases.texture = CREASES
        creases.strength = 0.012
        part(soft_box(f"{f['id']}-cushion", C_FURN, MAT["linen-clay"], (-0.18, -hd + 0.42, 0.56), (0.18, -hd + 0.54, 0.84), 0.05))
        part(soft_box(f"{f['id']}-throw", C_FURN, MAT["linen-clay"], (-hx, hd - 0.62, 0.56), (hx, hd - 0.12, 0.63), 0.03))
        if ENHANCED:
            for i, offset in enumerate((-0.22, 0.22)):
                part(box_object(f"{f['id']}-runner-seam-{i}", C_FURN, MAT["linen-white"],
                                (offset - 0.012, hd - 0.58, 0.635), (offset + 0.012, hd - 0.16, 0.646), bevel=0.004))
        for i, x0 in enumerate((-hx + 0.12, 0.04)):
            part(soft_box(f"{f['id']}-pillow-{i}", C_FURN, MAT["linen-white"], (x0, -hd + 0.14, 0.54), (x0 + w / 2 - 0.16, -hd + 0.5, 0.7), 0.07))
    elif kind == "wardrobe":
        part(box_object(f"{f['id']}-carcass", C_FURN, mat, (-hx, -hd, 0), (hx, hd, h), bevel=0.006))
        for i in range(2):
            x0 = -hx + 0.01 + i * (w / 2)
            part(box_object(f"{f['id']}-door-{i}", C_FURN, mat, (x0, hd - 0.004, 0.02), (x0 + w / 2 - 0.02, hd + 0.012, h - 0.02), bevel=0.004))
            hxp = x0 + (w / 2 - 0.08 if i == 0 else 0.06)
            part(box_object(f"{f['id']}-handle-{i}", C_FURN, MAT["metal-bronze"], (hxp, hd + 0.012, 0.9), (hxp + 0.02, hd + 0.04, 1.5), bevel=0.005))
    elif kind == "dining-table":
        part(box_object(f"{f['id']}-top", C_FURN, mat, (-hx, -hd, h - 0.035), (hx, hd, h), bevel=0.012))
        part(box_object(f"{f['id']}-pedestal", C_FURN, MAT["metal-bronze"], (-0.06, -0.06, 0.03), (0.06, 0.06, h - 0.035), bevel=0.01))
        part(box_object(f"{f['id']}-foot", C_FURN, MAT["metal-bronze"], (-0.5, -0.22, 0), (0.5, 0.22, 0.03), bevel=0.01))
    elif kind == "curtain":
        def build(bm):
            folds, rows = 24, 2
            verts = []
            for r in range(rows):
                zz = 0.04 + r * (h - 0.04)
                row = []
                for i in range(folds + 1):
                    xx = -hx + w * i / folds
                    yy = 0.03 * math.sin(i / folds * math.pi * 7)
                    row.append(bm.verts.new((xx, yy, zz)))
                verts.append(row)
            for i in range(folds):
                bm.faces.new((verts[0][i], verts[0][i + 1], verts[1][i + 1], verts[1][i]))

        obj = new_object(f"{f['id']}-panel", C_FURN, build)
        obj.data.materials.append(mat)
        sol = obj.modifiers.new("thickness", "SOLIDIFY")
        sol.thickness = 0.008
        shade_smooth(obj, True)
        part(obj)
        if ENHANCED:
            part(cylinder(f"{f['id']}-rod", C_FURN, MAT["metal-bronze"], 0, 0.03, 0.018, h + 0.01, h + 0.035, segments=16))
            part(cylinder(f"{f['id']}-finial-l", C_FURN, MAT["metal-bronze"], -hx, 0.03, 0.035, h + 0.002, h + 0.04, segments=16))
            part(cylinder(f"{f['id']}-finial-r", C_FURN, MAT["metal-bronze"], hx, 0.03, 0.035, h + 0.002, h + 0.04, segments=16))
    elif kind == "vanity":
        part(box_object(f"{f['id']}-cabinet", C_FURN, mat, (-hx, -hd, 0.32), (hx, hd, h - 0.03), bevel=0.006))
        part(box_object(f"{f['id']}-counter", C_FURN, MAT["stone-white"], (-hx - 0.01, -hd - 0.01, h - 0.03), (hx + 0.01, hd + 0.01, h), bevel=0.004))
        for bx in ((-w / 4, w / 4) if w >= 1.4 else (0.0,)):
            part(soft_box(f"{f['id']}-basin", C_FURN, MAT["ceramic-white"], (bx - 0.2, -0.15, h), (bx + 0.2, 0.19, h + 0.12), 0.04))
            part(box_object(f"{f['id']}-tap", C_FURN, MAT["metal-bronze"], (bx - 0.012, -hd + 0.02, h), (bx + 0.012, -hd + 0.05, h + 0.3), bevel=0.005))
        if ENHANCED:
            part(box_object(f"{f['id']}-toe-kick", C_FURN, MAT["charcoal"], (-hx + 0.06, hd - 0.025, 0.08), (hx - 0.06, hd + 0.008, 0.18), bevel=0.012))
    elif kind == "mirror":
        part(box_object(f"{f['id']}-glass", C_FURN, MAT["mirror"], (-hx, -0.01, 0), (hx, 0.01, h), bevel=0.004))
        part(box_object(f"{f['id']}-glow", C_FURN, MAT["glow"], (-hx - 0.012, -0.02, -0.012), (hx + 0.012, -0.012, h + 0.012)))
    elif kind == "wc":
        # Wall-hung, in front of a boxed-in cistern with its flush plate.
        part(box_object(f"{f['id']}-cistern", C_FURN, MAT["marble"], (-0.32, -hd - 0.2, 0), (0.32, -hd, 1.05), bevel=0.004))
        part(box_object(f"{f['id']}-bowl", C_FURN, MAT["ceramic-white"], (-hx, -hd, 0.2), (hx, hd, h), bevel=0.07, segments=5))
        part(box_object(f"{f['id']}-seat", C_FURN, MAT["ceramic-white"], (-hx + 0.01, -hd + 0.02, h), (hx - 0.01, hd - 0.01, h + 0.025), bevel=0.01, segments=3))
        part(box_object(f"{f['id']}-plate", C_FURN, MAT["metal-bronze"], (-0.11, -hd - 0.002, 0.82), (0.11, -hd + 0.006, 0.97), bevel=0.004))
    elif kind == "wall-panel":
        part(box_object(f"{f['id']}-panel", C_FURN, MAT.get(f.get("finish", ""), MAT["marble"]), (-hx, -hd, 0), (hx, hd, h)))
    elif kind == "sectional":
        # A three-seat sofa with a chaise on its right-hand end, reaching forward.
        legs = MAT["metal-bronze"]
        cw = 0.95
        reach = 0.75
        part(box_object(f"{f['id']}-base", C_FURN, mat, (-hx, -hd, 0.1), (hx, hd, 0.3), bevel=0.03))
        part(box_object(f"{f['id']}-chaise-base", C_FURN, mat, (hx - cw, hd - 0.05, 0.1), (hx, hd + reach, 0.3), bevel=0.03))
        seats = 3
        sw = (w - 0.2) / seats
        for i in range(seats):
            x0 = -hx + 0.2 + i * sw
            front = hd + reach - 0.04 if i == seats - 1 else hd - 0.03
            part(soft_box(f"{f['id']}-seat-{i}", C_FURN, mat, (x0 + 0.01, -hd + 0.2, 0.3), (x0 + sw - 0.01, front, 0.47), 0.05))
            part(soft_box(f"{f['id']}-back-{i}", C_FURN, mat, (x0 + 0.01, -hd + 0.02, 0.36), (x0 + sw - 0.01, -hd + 0.24, h - 0.02), 0.06))
        part(soft_box(f"{f['id']}-arm-l", C_FURN, mat, (-hx, -hd, 0.1), (-hx + 0.2, hd, 0.62), 0.05))
        pillows = [MAT["linen-clay"], MAT["linen-white"], MAT["wool-sand"], MAT["linen-clay"]]
        for i, x0 in enumerate((-hx + 0.28, -hx + 0.72, hx - 1.1, hx - 0.62)):
            part(soft_box(f"{f['id']}-pillow-{i}", C_FURN, pillows[i], (x0, -hd + 0.22, 0.44), (x0 + 0.44, -hd + 0.38, 0.86), 0.07))
        if ENHANCED:
            for i, x0 in enumerate((-hx + 0.35, -hx + 1.25, hx - 0.95)):
                part(box_object(f"{f['id']}-welt-{i}", C_FURN, MAT["linen-white"],
                                (x0, hd - 0.07, 0.445), (x0 + 0.62, hd - 0.045, 0.462), bevel=0.008))
        part(soft_box(f"{f['id']}-throw", C_FURN, MAT["linen-white"], (hx - cw + 0.05, hd + 0.05, 0.47), (hx - 0.05, hd + reach - 0.1, 0.5), 0.015, 0))
        for sx in (-hx + 0.06, hx - 0.1):
            for sy in (-hd + 0.06, hd + reach - 0.1):
                part(box_object(f"{f['id']}-leg", C_FURN, legs, (sx, sy, 0), (sx + 0.04, sy + 0.04, 0.1)))
    elif kind == "media-wall":
        # Back to the wall (−Y local): a dark panel with walnut slats, a television, a floating console.
        part(box_object(f"{f['id']}-backing", C_FURN, MAT["charcoal"], (-hx, -hd, 0), (hx, -hd + 0.02, h)))
        n = int(w / 0.075)
        for i in range(n):
            x0 = -hx + 0.02 + i * (w - 0.04) / n
            part(box_object(f"{f['id']}-slat-{i}", C_FURN, mat, (x0, -hd + 0.02, 0.0), (x0 + 0.04, -hd + 0.05, h), bevel=0.004, segments=2))
        part(box_object(f"{f['id']}-tv", C_FURN, MAT["tv-black"], (-0.74, -hd + 0.06, 1.02), (0.74, -hd + 0.095, 1.86), bevel=0.006))
        cw = w * 0.92
        part(box_object(f"{f['id']}-console", C_FURN, mat, (-cw / 2, -hd + 0.05, 0.24), (cw / 2, hd, 0.6), bevel=0.008))
        for i in range(4):
            x0 = -cw / 2 + i * cw / 4
            part(box_object(f"{f['id']}-console-gap-{i}", C_FURN, MAT["charcoal"], (x0 - 0.002, hd - 0.004, 0.27), (x0 + 0.002, hd + 0.001, 0.57)))
        part(box_object(f"{f['id']}-console-glow", C_FURN, MAT["cove-led"], (-cw / 2 + 0.05, hd - 0.12, 0.236), (cw / 2 - 0.05, hd - 0.1, 0.24)))
    elif kind == "artwork":
        part(box_object(f"{f['id']}-frame", C_FURN, MAT["oak-pale"], (-hx, -hd, 0), (hx, hd, h), bevel=0.004))

        def canvas(bm):
            m = 0.04
            verts = [bm.verts.new(v) for v in ((-hx + m, hd + 0.001, m), (hx - m, hd + 0.001, m), (hx - m, hd + 0.001, h - m), (-hx + m, hd + 0.001, h - m))]
            face = bm.faces.new(verts)
            if face.normal.y < 0:
                face.normal_flip()
            uv = bm.loops.layers.uv.new()
            for loop in face.loops:
                co = loop.vert.co
                loop[uv].uv = ((co.x + hx) / w, co.z / h)

        obj = new_object(f"{f['id']}-canvas", C_FURN, canvas)
        obj.data.materials.append(mat)
        part(obj)
    elif kind == "bench":
        part(soft_box(f"{f['id']}-seat", C_FURN, mat, (-hx, -hd, h - 0.12), (hx, hd, h), 0.04))
        for sx in (-hx + 0.06, hx - 0.09):
            part(box_object(f"{f['id']}-leg", C_FURN, MAT["walnut"], (sx, -hd + 0.04, 0), (sx + 0.03, hd - 0.04, h - 0.12), bevel=0.004))
    elif kind == "table-lamp":
        part(cylinder(f"{f['id']}-base", C_FURN, MAT["ceramic-white"], 0, 0, 0.065, 0, h * 0.5, r1=0.045))
        part(cylinder(f"{f['id']}-stem", C_FURN, MAT["metal-bronze"], 0, 0, 0.008, h * 0.5, h * 0.62))
        part(cylinder(f"{f['id']}-shade", C_FURN, MAT["shade-glow"], 0, 0, hx, h * 0.55, h, r1=hx * 0.82, cap=False))
        point_light(f"{f['id']}-light", parent, (0, 0, h * 0.72), 9)
    elif kind == "desk":
        part(box_object(f"{f['id']}-top", C_FURN, mat, (-hx, -hd, h - 0.03), (hx, hd, h), bevel=0.004))
        for sx in (-hx + 0.04, hx - 0.07):
            part(box_object(f"{f['id']}-leg", C_FURN, MAT["metal-bronze"], (sx, -hd + 0.06, 0), (sx + 0.03, hd - 0.06, h - 0.03), bevel=0.004))
        part(box_object(f"{f['id']}-drawer", C_FURN, mat, (hx - 0.5, -hd + 0.04, h - 0.15), (hx - 0.08, hd - 0.02, h - 0.03), bevel=0.004))
    elif kind == "kitchen-run":
        # Back to the wall (−Y local); a tall larder-and-fridge unit at the right-hand (+x) end.
        tall = 0.62
        xr = hx - tall
        stone = MAT["stone-white"]
        part(box_object(f"{f['id']}-plinth", C_FURN, MAT["plinth-dark"], (-hx, -hd, 0), (xr, hd - 0.07, 0.1)))
        part(box_object(f"{f['id']}-base", C_FURN, mat, (-hx, -hd, 0.1), (xr, hd - 0.02, 0.86)))
        doors = max(2, int((xr + hx) / 0.6))
        dw = (xr + hx) / doors
        for i in range(doors):
            x0 = -hx + i * dw
            part(box_object(f"{f['id']}-front-{i}", C_FURN, mat, (x0 + 0.003, hd - 0.02, 0.105), (x0 + dw - 0.003, hd, 0.84), bevel=0.003))
            part(box_object(f"{f['id']}-pull-{i}", C_FURN, MAT["metal-bronze"], (x0 + 0.06, hd, 0.8), (x0 + dw - 0.06, hd + 0.015, 0.815)))
        part(box_object(f"{f['id']}-counter", C_FURN, stone, (-hx, -hd, 0.86), (xr, hd + 0.015, 0.9), bevel=0.003))
        part(box_object(f"{f['id']}-splashback", C_FURN, stone, (-hx, -hd, 0.9), (xr, -hd + 0.015, 1.5)))
        part(box_object(f"{f['id']}-uppers", C_FURN, mat, (-hx, -hd, 1.5), (xr, -hd + 0.35, h), bevel=0.003))
        for i in range(doors):
            x0 = -hx + i * dw
            part(box_object(f"{f['id']}-upper-gap-{i}", C_FURN, MAT["charcoal"], (x0 - 0.002, -hd + 0.348, 1.52), (x0 + 0.002, -hd + 0.352, h - 0.02)))
        part(box_object(f"{f['id']}-under-glow", C_FURN, MAT["cove-led"], (-hx + 0.03, -hd + 0.28, 1.488), (xr - 0.03, -hd + 0.31, 1.497)))
        sx = -hx + (xr + hx) * 0.28
        part(box_object(f"{f['id']}-sink", C_FURN, MAT["steel"], (sx - 0.36, -hd + 0.14, 0.87), (sx + 0.36, -hd + 0.5, 0.902), bevel=0.01))
        part(box_object(f"{f['id']}-tap-post", C_FURN, MAT["metal-bronze"], (sx - 0.015, -hd + 0.06, 0.9), (sx + 0.015, -hd + 0.09, 1.25), bevel=0.006))
        part(box_object(f"{f['id']}-tap-spout", C_FURN, MAT["metal-bronze"], (sx - 0.012, -hd + 0.06, 1.22), (sx + 0.012, -hd + 0.3, 1.25), bevel=0.005))
        hob = -hx + (xr + hx) * 0.72
        part(box_object(f"{f['id']}-hob", C_FURN, MAT["hob-glass"], (hob - 0.3, -hd + 0.08, 0.9), (hob + 0.3, -hd + 0.56, 0.906), bevel=0.003))
        part(box_object(f"{f['id']}-tall", C_FURN, mat, (xr, -hd, 0), (hx, hd, h), bevel=0.003))
        part(box_object(f"{f['id']}-tall-gap", C_FURN, MAT["charcoal"], (xr - 0.002, hd - 0.002, 0.02), (xr + 0.002, hd + 0.002, h - 0.02)))
        # Built-in oven and combination microwave, black glass in a steel frame, mid-height in the tall unit.
        for z0, z1 in ((0.72, 1.3), (1.36, 1.74)):
            part(box_object(f"{f['id']}-appliance-frame", C_FURN, MAT["steel"], (xr + 0.03, hd - 0.01, z0), (hx - 0.03, hd + 0.006, z1), bevel=0.003))
            part(box_object(f"{f['id']}-appliance-glass", C_FURN, MAT["hob-glass"], (xr + 0.05, hd + 0.006, z0 + 0.06), (hx - 0.05, hd + 0.012, z1 - 0.03), bevel=0.002))
            part(box_object(f"{f['id']}-appliance-handle", C_FURN, MAT["steel"], (xr + 0.08, hd + 0.012, z1 - 0.05), (hx - 0.08, hd + 0.035, z1 - 0.035), bevel=0.004))
        part(box_object(f"{f['id']}-tall-split", C_FURN, MAT["charcoal"], (xr + 0.01, hd - 0.002, 1.8), (hx - 0.01, hd + 0.002, 1.804)))
        part(box_object(f"{f['id']}-tall-pull", C_FURN, MAT["metal-bronze"], (xr + 0.05, hd, 0.12), (xr + 0.065, hd + 0.03, 0.64), bevel=0.004))
    elif kind == "island":
        # The front (+Y) overhangs for stools; stone waterfall ends.
        stone = MAT["stone-white"]
        over = 0.28
        part(box_object(f"{f['id']}-plinth", C_FURN, MAT["plinth-dark"], (-hx + 0.04, -hd + 0.06, 0), (hx - 0.04, hd - over, 0.1)))
        part(box_object(f"{f['id']}-base", C_FURN, mat, (-hx + 0.04, -hd, 0.1), (hx - 0.04, hd - over, h - 0.04)))
        part(box_object(f"{f['id']}-top", C_FURN, stone, (-hx, -hd - 0.02, h - 0.04), (hx, hd, h), bevel=0.004))
        for x0 in (-hx, hx - 0.04):
            part(box_object(f"{f['id']}-waterfall", C_FURN, stone, (x0, -hd - 0.02, 0), (x0 + 0.04, hd, h - 0.04), bevel=0.003))
    elif kind == "stool":
        r = w / 2
        part(cylinder(f"{f['id']}-seat", C_FURN, mat, 0, 0, r, h - 0.07, h, r1=r * 0.96))
        for i in range(4):
            a = math.radians(45 + 90 * i)
            lx, ly = math.cos(a) * r * 0.62, math.sin(a) * r * 0.62
            part(box_object(f"{f['id']}-leg-{i}", C_FURN, MAT["metal-bronze"], (lx - 0.011, ly - 0.011, 0), (lx + 0.011, ly + 0.011, h - 0.07), bevel=0.005))
        k = r * 0.62 / math.sqrt(2) * 1.0
        for (a0, a1) in (((-k, -k), (k, -k)), ((-k, k), (k, k)), ((-k, -k), (-k, k)), ((k, -k), (k, k))):
            part(box_object(f"{f['id']}-rail", C_FURN, MAT["metal-bronze"], (min(a0[0], a1[0]) - 0.008, min(a0[1], a1[1]) - 0.008, 0.26), (max(a0[0], a1[0]) + 0.008, max(a0[1], a1[1]) + 0.008, 0.276)))
    elif kind == "pendant":
        # Hangs from the ceiling: `position` is the shade's lower rim, `size[1]` the drop to the ceiling.
        r = w / 2
        part(box_object(f"{f['id']}-cord", C_FURN, MAT["charcoal"], (-0.003, -0.003, 0.2), (0.003, 0.003, h)))
        part(cylinder(f"{f['id']}-shade", C_FURN, mat, 0, 0, r, 0.0, 0.22, r1=0.04, cap=False))
        part(cylinder(f"{f['id']}-inner", C_FURN, MAT["glow"], 0, 0, r * 0.55, 0.06, 0.07, segments=24))
        point_light(f"{f['id']}-light", parent, (0, 0, 0.05), 14, 0.04)
    elif kind == "bathtub":
        part(box_object(f"{f['id']}-shell", C_FURN, mat, (-hx, -hd, 0), (hx, hd, h), bevel=0.05, segments=5))
        cutter = box_object(f"{f['id']}-cutter", C_CUT, mat, (-hx + 0.08, -hd + 0.08, 0.12), (hx - 0.08, hd - 0.08, h + 0.2), bevel=0.12, segments=6)
        cutter.parent = parent
        boolean = parts[-1].modifiers.new("hollow", "BOOLEAN")
        boolean.operation = "DIFFERENCE"
        boolean.object = cutter
        boolean.solver = "EXACT"
        parts[-1].modifiers.move(parts[-1].modifiers.find("hollow"), 0)
        part(box_object(f"{f['id']}-filler", C_FURN, MAT["metal-bronze"], (-0.02, -hd + 0.02, h), (0.02, -hd + 0.14, h + 0.12), bevel=0.008))
        # A fixed glass screen over the right-hand third of the bath, a wall mixer and rain head behind it.
        part(box_object(f"{f['id']}-screen", C_FURN, MAT["glass"], (hx - 0.75, hd - 0.03, h), (hx - 0.05, hd - 0.02, h + 1.45)))
        part(box_object(f"{f['id']}-screen-rail", C_FURN, MAT["metal-bronze"], (hx - 0.75, hd - 0.035, h + 1.43), (hx - 0.05, hd - 0.015, h + 1.45)))
        part(cylinder(f"{f['id']}-mixer", C_FURN, MAT["metal-bronze"], hx - 0.4, -hd - 0.0, 0.035, h + 0.42, h + 0.46))
        part(box_object(f"{f['id']}-riser", C_FURN, MAT["metal-bronze"], (hx - 0.41, -hd - 0.02, h + 0.46), (hx - 0.39, -hd, h + 1.55)))
        part(cylinder(f"{f['id']}-rain-head", C_FURN, MAT["metal-bronze"], hx - 0.4, -hd + 0.2, 0.11, h + 1.5, h + 1.52))
        part(box_object(f"{f['id']}-arm", C_FURN, MAT["metal-bronze"], (hx - 0.41, -hd, h + 1.53), (hx - 0.39, -hd + 0.2, h + 1.55)))
        part(soft_box(f"{f['id']}-towel", C_FURN, MAT["linen-white"], (-hx + 0.12, hd - 0.07, h - 0.02), (-hx + 0.55, hd + 0.02, h + 0.06), 0.02))
    elif kind == "floor-lamp":
        # An arc lamp: weighted marble base, bronze arc, linen drum shade lit from inside.
        part(cylinder(f"{f['id']}-base", C_FURN, MAT["stone-white"], 0, 0, 0.17, 0, 0.05))
        part(box_object(f"{f['id']}-stem", C_FURN, MAT["metal-bronze"], (-0.012, -0.012, 0.05), (0.012, 0.012, h - 0.25), bevel=0.004))
        part(box_object(f"{f['id']}-arm", C_FURN, MAT["metal-bronze"], (-0.012, -0.012, h - 0.27), (0.012, d, h - 0.25), bevel=0.004))
        part(cylinder(f"{f['id']}-shade", C_FURN, MAT["shade-glow"], 0, d, hx, h - 0.6, h - 0.3, cap=False))
        point_light(f"{f['id']}-light", parent, (0, d, h - 0.42), 16, 0.06)
    elif kind == "books":
        colours = [srgb(196, 186, 168), srgb(120, 128, 110), srgb(60, 62, 66), srgb(184, 140, 110)]
        z = 0.0
        for i, c in enumerate(colours):
            t = 0.025 + 0.01 * (i % 2)
            cover = MAT.setdefault(f"book-{i}", principled(f"book-{i}", c, 0.7))
            off = 0.015 * ((i * 37) % 5 - 2)
            part(box_object(f"{f['id']}-book-{i}", C_FURN, cover, (-hx + off, -hd + off * 0.5, z), (hx + off - 0.02 * (i % 2), hd + off * 0.5, z + t), bevel=0.002))
            part(box_object(f"{f['id']}-pages-{i}", C_FURN, MAT["linen-white"], (-hx + off + 0.004, -hd + off * 0.5 + 0.004, z + 0.002), (hx + off - 0.02 * (i % 2) + 0.002, hd + off * 0.5 - 0.004, z + t - 0.002)))
            z += t
    elif kind == "shower":
        part(box_object(f"{f['id']}-tray", C_FURN, MAT["stone-white"], (-hx, -hd, 0), (hx, hd, 0.03), bevel=0.004))
        part(box_object(f"{f['id']}-screen-glass", C_FURN, MAT["glass"], (-hx, -hd, 0.03), (-hx + 0.012, hd, h)))
        part(box_object(f"{f['id']}-head", C_FURN, MAT["metal-bronze"], (hx - 0.32, -0.12, h - 0.1), (hx - 0.08, 0.12, h - 0.08), bevel=0.005))
    place(parent, f)
    return parent


ASSET_CACHE = {}


def asset(f):
    """Imports a CC0 asset at its own size, stands it on the floor at its footprint centre, and turns it."""
    folder = os.path.join(args.assets, f["model"])
    gltf = [n for n in os.listdir(folder) if n.endswith(".gltf")][0]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(folder, gltf))
    imported = [o for o in bpy.data.objects if o not in before]
    for o in imported:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        C_FURN.objects.link(o)
    roots = [o for o in imported if o.parent is None]
    parent = bpy.data.objects.new(f["id"], None)
    C_FURN.objects.link(parent)
    bpy.context.view_layer.update()
    # Footprint and base from the imported meshes' world bounds.
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in imported:
        if o.type != "MESH":
            continue
        for corner in o.bound_box:
            p = o.matrix_world @ Vector(corner)
            lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
            hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
    centre = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for r in roots:
        r.parent = parent
        r.matrix_parent_inverse = Matrix.Translation(-centre)
    turned = dict(f)
    turned["yawDeg"] = f["yawDeg"] + ASSET_FRONT_YAW
    place(parent, turned)
    return parent, imported


t0 = time.time()
imported_meshes = []
for f in SCENE["furnishings"]:
    if f["kind"] == "parametric":
        parametric(f)
    else:
        _, objs = asset(f)
        imported_meshes += [o for o in objs if o.type == "MESH"]
for col in (C_ARCH, C_FURN, C_CEIL):
    for o in col.objects:
        box_uv(o)
timings["build_s"] = round(time.time() - t0, 1)
timings["textures_s"] = timings_tex


# ── Lighting ─────────────────────────────────────────────────────────────────

world = bpy.data.worlds.new("sky")
scene.world = world
world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
bg = wn["Background"]
env = wn.new("ShaderNodeTexEnvironment")
hdri = [n for n in os.listdir(os.path.join(args.assets, "hdri")) if n.endswith((".hdr", ".exr"))][0]
env.image = bpy.data.images.load(os.path.join(args.assets, "hdri", hdri))
mapping = wn.new("ShaderNodeMapping")
coords = wn.new("ShaderNodeTexCoord")
mapping.inputs["Rotation"].default_value = (0, 0, math.radians(110))  # sun from the west, through the long window
wl.new(coords.outputs["Generated"], mapping.inputs["Vector"])
wl.new(mapping.outputs["Vector"], env.inputs["Vector"])
wl.new(env.outputs["Color"], bg.inputs["Color"])
bg.inputs["Strength"].default_value = 1.4

# ── The view: a generated city round a park ─────────────────────────────────
# Outside every window: streets of towers, taller towards the horizon, and to the north (the living room's
# glass wall) a park with trees and a pond. All of it boxes and spheres made here from a fixed seed: no real
# place, no photograph. The flat stands GROUND metres above the street.

GROUND = -22.0
FLAT_CENTRE = (-5.5, -5.0)


def rng(seed):
    state = [seed]

    def next_value(lo=0.0, hi=1.0):
        state[0] = (state[0] * 1103515245 + 12345) % (2 ** 31)
        return lo + (hi - lo) * state[0] / (2 ** 31)

    return next_value


def facade_material(name, glass_rgb, frame_rgb, brick_width=1.6, row=3.4, mortar=0.32):
    """Curtain wall by world position: floors every 3.4 m, mullions every 1.6 m; per-building tint from Object Info."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out = nodes["Material Output"]
    nodes.remove(nodes["Principled BSDF"])
    geo = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Position"], sep.inputs["Vector"])
    add = nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    links.new(sep.outputs["X"], add.inputs[0])
    links.new(sep.outputs["Y"], add.inputs[1])
    comb = nodes.new("ShaderNodeCombineXYZ")
    links.new(add.outputs["Value"], comb.inputs["X"])
    links.new(sep.outputs["Z"], comb.inputs["Y"])
    brick = nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = mortar
    brick.inputs["Brick Width"].default_value = brick_width
    brick.inputs["Row Height"].default_value = row
    links.new(comb.outputs["Vector"], brick.inputs["Vector"])
    info = nodes.new("ShaderNodeObjectInfo")
    glass = nodes.new("ShaderNodeBsdfPrincipled")
    tint = nodes.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.inputs[6].default_value = (*srgb(*glass_rgb), 1)
    tint.inputs[7].default_value = (*srgb(min(255, glass_rgb[0] + 40), min(255, glass_rgb[1] + 36), min(255, glass_rgb[2] + 30)), 1)
    links.new(info.outputs["Random"], tint.inputs["Factor"])
    links.new(tint.outputs[2], glass.inputs["Base Color"])
    glass.inputs["Roughness"].default_value = 0.24
    glass.inputs["Metallic"].default_value = 0.2
    frame = nodes.new("ShaderNodeBsdfPrincipled")
    frame.inputs["Base Color"].default_value = (*srgb(*frame_rgb), 1)
    frame.inputs["Roughness"].default_value = 0.7
    mix = nodes.new("ShaderNodeMixShader")
    links.new(brick.outputs["Fac"], mix.inputs["Fac"])
    links.new(glass.outputs["BSDF"], mix.inputs[1])
    links.new(frame.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def foliage_material():
    mat = principled("foliage", srgb(70, 96, 52), 0.9)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    info = nodes.new("ShaderNodeObjectInfo")
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*srgb(58, 82, 44), 1)
    ramp.color_ramp.elements[1].color = (*srgb(112, 132, 70), 1)
    links.new(info.outputs["Random"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    return mat


CITY_MATS = [
    facade_material("facade-blue", (34, 50, 66), (196, 194, 188)),
    facade_material("facade-bronze", (58, 50, 42), (170, 158, 140)),
    facade_material("facade-grey", (46, 54, 62), (222, 220, 214)),
    facade_material("facade-bands", (40, 52, 60), (226, 222, 212), brick_width=40.0, row=3.4, mortar=0.9),
    facade_material("facade-stone", (52, 56, 58), (206, 196, 178), brick_width=2.4, row=3.4, mortar=0.7),
]
ROOF = principled("roof", srgb(170, 166, 158), 0.85)
ROOF_STONE = principled("podium-stone-city", srgb(196, 184, 164), 0.8)
FOLIAGE = foliage_material()
LAWN = principled("lawn", srgb(96, 122, 66), 1.0)
STREET = principled("street", srgb(84, 84, 82), 0.95)
PAVING = principled("paving", srgb(176, 170, 158), 0.9)
POOL = principled("pool", srgb(70, 150, 170), 0.03, 0.0, **{"Coat Weight": 1.0})
WATER = principled("water", srgb(40, 62, 74), 0.04, 0.0, **{"Coat Weight": 1.0})
PARK = {"x0": -260.0, "x1": 170.0, "z0": -380.0, "z1": -55.0}


def in_park(x, z, margin=0.0):
    return PARK["x0"] - margin < x < PARK["x1"] + margin and PARK["z0"] - margin < z < PARK["z1"] + margin


ground = new_object("city-ground", C_CITY, lambda bm: box(bm, B(-1600, GROUND - 0.1, -1600), B(1600, GROUND, 1600)))
ground.data.materials.append(STREET)
lawn = new_object("park-lawn", C_CITY, lambda bm: box(bm, B(PARK["x0"], GROUND, PARK["z0"]), B(PARK["x1"], GROUND + 0.05, PARK["z1"])))
lawn.data.materials.append(LAWN)
pond = new_object("park-pond", C_CITY, lambda bm: box(bm, B(-150, GROUND + 0.05, -300), B(-30, GROUND + 0.07, -210)))
pond.data.materials.append(WATER)

# Round the foot of the flat's own building: paving, lawns, a pool and trees, rather than bare street.
paving = new_object("podium-paving", C_CITY, lambda bm: box(bm, B(-50, GROUND, -48), B(40, GROUND + 0.04, 40)))
paving.data.materials.append(PAVING)
for i, (a, b) in enumerate((((-46, -44), (-20, -24)), ((12, -44), (36, -22)), ((-46, 14), (-14, 36)), ((10, 12), (36, 36)))):
    patch = new_object(f"podium-lawn-{i}", C_CITY, lambda bm, a=a, b=b: box(bm, B(a[0], GROUND + 0.04, a[1]), B(b[0], GROUND + 0.08, b[1])))
    patch.data.materials.append(LAWN)
pool = new_object("podium-pool", C_CITY, lambda bm: box(bm, B(-16, GROUND + 0.04, -42), B(8, GROUND + 0.09, -32)))
pool.data.materials.append(POOL)

rand = rng(20261119)
towers = 0
for gx in range(-16, 17):
    for gz in range(-16, 17):
        cx, cz = gx * 68 + rand(-8, 8), gz * 68 + rand(-8, 8)
        dist = math.hypot(cx - FLAT_CENTRE[0], cz - FLAT_CENTRE[1])
        if dist < 48 or in_park(cx, cz, 20):
            continue
        for _ in range(1 if dist < 160 else 2):
            w, d = rand(16, 34), rand(16, 34)
            ox, oz = rand(-12, 12), rand(-12, 12)
            h = rand(10, 34) if dist < 160 else rand(18, 70)
            if dist > 220 and rand() < 0.32:
                h = rand(90, 230)
            x0, z0 = cx + ox - w / 2, cz + oz - d / 2
            mat = CITY_MATS[int(rand(0, len(CITY_MATS))) % len(CITY_MATS)]
            # Taller buildings get a stone podium, a set-back shaft and a crown, as towers are built,
            # rather than reading as plain extruded boxes.
            if h > 40:
                ph = rand(8, 16)
                inset = rand(2.0, 4.5)
                parts = [
                    (ROOF_STONE, x0, z0, x0 + w, z0 + d, 0, ph),
                    (mat, x0 + inset, z0 + inset, x0 + w - inset, z0 + d - inset, ph, h),
                    (mat, x0 + inset + 2.5, z0 + inset + 2.5, x0 + w - inset - 2.5, z0 + d - inset - 2.5, h, h + rand(4, 10)),
                ]
            else:
                parts = [(mat, x0, z0, x0 + w, z0 + d, 0, h)]
            for k, (pm, a0, b0, a1, b1, y0, y1) in enumerate(parts):
                piece = new_object(f"city-{towers}-{k}", C_CITY, lambda bm, a0=a0, b0=b0, a1=a1, b1=b1, y0=y0, y1=y1: box(bm, B(a0, GROUND + y0, b0), B(a1, GROUND + y1, b1)))
                piece.data.materials.append(pm)
            top_y = parts[-1][6]
            a0, b0, a1, b1 = parts[-1][1:5]
            roof = new_object(f"city-roof-{towers}", C_CITY, lambda bm, a0=a0, b0=b0, a1=a1, b1=b1, top_y=top_y: box(bm, B(a0 + 0.4, GROUND + top_y, b0 + 0.4), B(a1 - 0.4, GROUND + top_y + 1.2, b1 - 0.4)))
            roof.data.materials.append(ROOF)
            if rand() < 0.5:
                mx, mz = (a0 + a1) / 2, (b0 + b1) / 2
                plant = new_object(f"city-plant-{towers}", C_CITY, lambda bm, mx=mx, mz=mz, top_y=top_y: box(bm, B(mx - 3, GROUND + top_y + 1.2, mz - 2.5), B(mx + 3, GROUND + top_y + 4.2, mz + 2.5)))
                plant.data.materials.append(ROOF)
            towers += 1

# Trees: a few overlapping lumps of canopy each, roughened by noise, on a dark trunk.
CANOPY_NOISE = bpy.data.textures.new("canopy", "CLOUDS")
CANOPY_NOISE.noise_scale = 0.9
TRUNK = principled("trunk", srgb(66, 54, 44), 0.9)
spots = [(rand(PARK["x0"] + 6, PARK["x1"] - 6), rand(PARK["z0"] + 6, PARK["z1"] - 6)) for _ in range(760)]
spots += [(rand(-48, -12), rand(-46, -22)) for _ in range(10)] + [(rand(12, 38), rand(-46, -20)) for _ in range(10)]
spots += [(rand(-48, -12), rand(12, 38)) for _ in range(8)]
trees = 0
for x, z in spots:
    if -156 < x < -24 and -306 < z < -204:
        continue
    r = rand(2.4, 5.0)
    trunk_h = r * 0.9 + 1.0
    data = bpy.data.meshes.new(f"tree-{trees}")
    bm = bmesh.new()
    for k in range(3):
        lump = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r * rand(0.62, 0.85))
        bmesh.ops.translate(bm, vec=Vector((rand(-0.45, 0.45) * r, rand(-0.45, 0.45) * r, trunk_h + r * rand(0.55, 1.05))), verts=lump["verts"])
    bm.to_mesh(data)
    bm.free()
    tree = bpy.data.objects.new(f"tree-{trees}", data)
    tree.location = B(x, GROUND, z)
    tree.data.materials.append(FOLIAGE)
    disp = tree.modifiers.new("lumpy", "DISPLACE")
    disp.texture = CANOPY_NOISE
    disp.strength = r * 0.38
    disp.texture_coords = "GLOBAL"
    shade_smooth(tree, True)
    C_CITY.objects.link(tree)
    stem = cylinder(f"trunk-{trees}", C_CITY, TRUNK, 0, 0, 0.22, 0, trunk_h + r * 0.5, segments=8)
    stem.location = B(x, GROUND, z)
    trees += 1
timings["city"] = {"towers": towers, "trees": trees}

for i, d in enumerate(SCENE["downlights"]):
    x, y, z = d["position"]
    light = bpy.data.lights.new(f"downlight-{i}", "SPOT")
    light.energy = 55
    light.color = (1.0, 0.86, 0.7)
    light.spot_size = math.radians(110)
    light.spot_blend = 0.6
    light.shadow_soft_size = 0.04
    obj = bpy.data.objects.new(f"downlight-{i}", light)
    obj.location = B(x, H - 0.02, z)
    C_LIGHT.objects.link(obj)
    disc = bpy.data.meshes.new(f"downlight-disc-{i}")
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=0.05, segments=24)
    bm.to_mesh(disc)
    bm.free()
    d_obj = bpy.data.objects.new(f"downlight-disc-{i}", disc)
    d_obj.location = B(x, H - 0.003, z)
    d_obj.data.materials.append(MAT["glow"])
    C_CEIL.objects.link(d_obj)


# ── Render settings ──────────────────────────────────────────────────────────

scene.render.engine = "CYCLES"
cycles = scene.cycles
cycles.samples = QUALITY["samples"]
cycles.use_adaptive_sampling = True
cycles.adaptive_threshold = QUALITY["noise"]
cycles.use_denoising = True
cycles.max_bounces = 8
cycles.diffuse_bounces = 4
cycles.glossy_bounces = 4
cycles.transparent_max_bounces = 8
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for dev in prefs.devices:
        dev.use = True
    cycles.device = "GPU"
except Exception:
    cycles.device = "CPU"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Base Contrast"
scene.view_settings.exposure = 0.6
scene.render.resolution_x = QUALITY["width"]
scene.render.resolution_y = QUALITY["width"] // 2
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 90


# ── Panoramas ────────────────────────────────────────────────────────────────

wanted = set(filter(None, args.cameras.split(",")))
report = {"blender": bpy.app.version_string, "quality": args.quality, "device": cycles.device, "panoramas": [], "glb": None}
previous = os.path.join(args.out, f"build-{args.quality}.json")
if args.only == "glb" and os.path.exists(previous):
    # Re-exporting the model alone keeps the record of the panoramas already rendered here.
    report["panoramas"] = json.load(open(previous)).get("panoramas", [])

if args.only in ("all", "panos"):
    for cam in SCENE["cameras"]:
        if wanted and cam["sceneId"] not in wanted:
            continue
        data = bpy.data.cameras.new(f"camera-{cam['sceneId']}")
        data.type = "PANO"
        data.panorama_type = "EQUIRECTANGULAR"
        data.clip_start = 0.05
        obj = bpy.data.objects.new(f"camera-{cam['sceneId']}", data)
        x, y, z = cam["position"]
        obj.location = B(x, y, z)
        # Looking north (+Y), upright: the image centre is yaw 0 and east is to the right, as the viewer expects.
        obj.rotation_euler = (math.radians(90), 0, 0)
        C_CAM.objects.link(obj)
        scene.camera = obj
        path = os.path.join(args.out, f"pano-{cam['sceneId']}-{QUALITY['width']}.jpg")
        scene.render.filepath = path
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        seconds = round(time.time() - t0, 1)
        report["panoramas"].append({"sceneId": cam["sceneId"], "file": os.path.basename(path), "bytes": os.path.getsize(path), "seconds": seconds})
        print(f"rendered {cam['sceneId']} in {seconds}s", flush=True)


# ── Dollhouse GLB ────────────────────────────────────────────────────────────

if args.only in ("all", "glb"):
    t0 = time.time()
    # The dollhouse is open to the sky: no ceiling, no lamps; see-through glass the viewer can draw.
    for o in C_CEIL.objects:
        o.hide_set(True)
        o.hide_render = True
    # A pure metal mirror reflects only an environment, which the web viewer does not give this
    # model; exported as polished pale glass-grey instead of rendering as a black slab.
    export_mirror = principled("mirror-export", (0.72, 0.76, 0.78), 0.08, 0.15)
    for o in list(C_FURN.objects) + list(C_ARCH.objects):
        if o.type == "MESH":
            for slot in o.material_slots:
                if slot.material == MAT["glass"]:
                    slot.material = MAT_EXPORT_GLASS
                elif slot.material == MAT["mirror"]:
                    slot.material = export_mirror

    # Ambient occlusion baked into the architecture, for the web viewer, which has no global
    # illumination of its own: darkened corners, and each piece of furniture's contact shadow on the
    # floor. Floors, walls and wall caps are joined into one mesh with its own lightmap UVs ("AO"),
    # baked once in Cycles, and wired to the glTF occlusion slot (texCoord 1). Open to the sky, as the
    # dollhouse is: the ceilings are hidden above.
    t_ao = time.time()
    arch = [o for o in C_ARCH.objects if o.type == "MESH" and (o.name == "walls" or o.name == "wall-caps" or o.name.startswith("floor-"))]
    bpy.ops.object.select_all(action="DESELECT")
    walls_obj = bpy.data.objects["walls"]
    for o in arch:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = walls_obj
    bpy.ops.object.join()
    arch_obj = bpy.context.view_layer.objects.active
    arch_obj.name = "architecture"
    me = arch_obj.data
    ao_uv = me.uv_layers.new(name="AO")
    me.uv_layers.active = ao_uv
    for layer in me.uv_layers:
        layer.active_render = layer.name == "UVMap"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    ao_img = bpy.data.images.new("ao-architecture", 2048, 2048, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    occlusion_group = bpy.data.node_groups.get("glTF Material Output")
    if occlusion_group is None:
        occlusion_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        occlusion_group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    shared = {m for o in bpy.data.objects if o is not arch_obj and o.type == "MESH" for m in o.data.materials}
    for slot in arch_obj.material_slots:
        if slot.material is None or slot.material in shared:
            continue
        nt = slot.material.node_tree
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "AO"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = ao_img
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        nt.nodes.active = tex
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        grp = nt.nodes.new("ShaderNodeGroup")
        grp.node_tree = occlusion_group
        nt.links.new(sep.outputs["Red"], grp.inputs["Occlusion"])
    scratch = bpy.data.images.new("ao-scratch", 8, 8)
    for slot in arch_obj.material_slots:
        if slot.material is not None and slot.material in shared:
            node = slot.material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = scratch
            slot.material.node_tree.nodes.active = node
    for o in C_CITY.objects:
        o.hide_render = True
    scene.world.light_settings.distance = 0.9
    cycles.samples = 96
    cycles.use_denoising = False
    bpy.ops.object.select_all(action="DESELECT")
    arch_obj.select_set(True)
    bpy.context.view_layer.objects.active = arch_obj
    bpy.ops.object.bake(type="AO", margin=6, use_clear=True)
    # Denoise lightly and lift the floor of the range: the web light already shades faces facing away.
    px = np.empty(2048 * 2048 * 4, np.float32)
    ao_img.pixels.foreach_get(px)
    px = px.reshape(2048, 2048, 4)
    ao = px[..., 0]
    blur = (ao + np.roll(ao, 1, 0) + np.roll(ao, -1, 0) + np.roll(ao, 1, 1) + np.roll(ao, -1, 1)) / 5.0
    ao = np.clip(0.18 + 0.82 * blur, 0, 1)
    px[..., 0] = px[..., 1] = px[..., 2] = ao
    ao_img.pixels.foreach_set(px.ravel())
    ao_img.scale(1024, 1024)
    ao_img.pack()
    for slot in arch_obj.material_slots:
        if slot.material is not None and slot.material in shared:
            for node in [n for n in slot.material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image == scratch]:
                slot.material.node_tree.nodes.remove(node)
    bpy.data.images.remove(scratch)
    timings["ao_bake_s"] = round(time.time() - t_ao, 1)

    # Lighter meshes for the web: heavy assets reduced, textures capped at 512 px.
    for o in imported_meshes:
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if tris > 6000:
            dec = o.modifiers.new("web", "DECIMATE")
            dec.ratio = max(0.15, 6000 / tris)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for o in C_FURN.objects:
        if o.type != "MESH" or o in imported_meshes or not o.modifiers:
            continue
        evaluated = o.evaluated_get(depsgraph).data
        tris = sum(len(p.vertices) - 2 for p in evaluated.polygons)
        if tris > 1500:
            dec = o.modifiers.new("web", "DECIMATE")
            dec.ratio = max(0.3, 1500 / tris)
    # Fine detail maps (fabric, plaster, brushed metal) repeat every 0.3–2 m, so 256 px still gives
    # 130–850 px per metre in the browser; wood, stone and floors keep 512.
    fine = ("weave", "linen", "wool", "plaster", "quartz", "brushed", "leather")
    for img in bpy.data.images:
        if img.name.startswith("tex-") and img.name.split("-")[1] in fine and img.size[0] > 256:
            img.scale(256, 256)
        elif img.size[0] > 512 and img.name not in (env.image.name, "ao-architecture"):
            img.scale(512, max(1, int(512 * img.size[1] / img.size[0])))
    bpy.ops.object.select_all(action="DESELECT")
    for col in (C_ARCH, C_FURN):
        for o in col.objects:
            o.select_set(True)
    glb = os.path.join(args.out, "dollhouse.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_image_format="JPEG",
        export_jpeg_quality=82,
        export_cameras=False,
        export_lights=False,
    )
    # Blender executes this script outside the usual Python module search path.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from compact_glb import compact_glb

    model_path = Path(glb)
    original = model_path.read_bytes()
    compacted = compact_glb(original)
    if len(compacted) < len(original):
        temporary = model_path.with_suffix(".glb.tmp")
        temporary.write_bytes(compacted)
        temporary.replace(model_path)
    report["glb"] = {"file": "dollhouse.glb", "bytes": os.path.getsize(glb), "seconds": round(time.time() - t0, 1)}
    print(f"exported dollhouse.glb {os.path.getsize(glb) / 1e6:.2f} MB", flush=True)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(args.out, "sample-flat.blend"), compress=True)
report["total_s"] = round(time.time() - started, 1)
report.update(timings)
json.dump(report, open(os.path.join(args.out, f"build-{args.quality}.json"), "w"), indent=2)
print(json.dumps(report, indent=2))
