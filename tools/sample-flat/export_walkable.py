"""Walkable, ceilinged night version of the synthetic sample flat, for the REEF 3D experience.

Opens the saved sample-flat .blend (built by build_scene.py) and writes, into --out:

  residence-<variant>.glb   the flat with its ceiling, coves and lamps; floors, walls and
                            ceilings carry a baked night lightmap (Cycles), furniture is lit
                            at runtime; heavy assets decimated, textures capped
  residence.json            rooms (plan polygons), runtime lights, the arrival pose, and a
                            walk grid (collision) sliced from the geometry

ILLUSTRATIVE ONLY. The flat is invented (no developer plan, no real unit). Every page that
shows it must say so; residence.json carries the label so the viewer cannot omit it.

Frames: Blender is x east, y north, z up. The engine (glTF) is x east, y up, z south, which
is the scene.json plan frame, so plan (x, z) == engine (x, z).

Run from the worktree root (see tools/sample-flat/README.md, "Walkable night export"):

  ../../tools/blender/Blender.app/Contents/MacOS/Blender --background <final>/sample-flat.blend \
      --python tools/sample-flat/export_walkable.py -- \
      --scene <staging>/sample-flat/scene.json --out <dir> --variant full
"""

import argparse
import base64
import hashlib
import json
import math
import os
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
parser = argparse.ArgumentParser()
parser.add_argument("--scene", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--variant", choices=["full", "lite"], default="full")
parser.add_argument("--profile", choices=["baseline", "enhanced"], default="baseline")
parser.add_argument("--bake-size", type=int, default=0, help="lightmap bake resolution (default 4096 full, 2048 lite)")
parser.add_argument("--samples", type=int, default=0, help="Cycles bake samples (default 384 full, 192 lite)")
parser.add_argument("--skip-bake", action="store_true", help="flat-shaded shell, for checking geometry quickly")
parser.add_argument("--fill", type=float, default=0.0, help="room fill light, watts per square metre of room")
parser.add_argument("--key", type=float, default=0.0, help="lightmap exposure: the linear value the median lit interior texel is mapped to")
parser.add_argument("--fill-height", type=float, default=1.5, help="height of the room fill lights, metres")
parser.add_argument("--preview", help="render a still from the arrival point to this PNG and stop (for tuning light)")
args = parser.parse_args(argv)

FULL = args.variant == "full"
BAKE_SIZE = args.bake_size or (4096 if FULL else 2048)
STORE_SIZE = 4096 if FULL else 2048
SAMPLES = args.samples or (384 if FULL else 192)
ASSET_TRIS = 8000 if FULL else 2500
BUILT_TRIS = 2000 if FULL else 800
TEX_MAX = 512 if FULL else 256
ENHANCED = args.profile == "enhanced"
FILL_WATTS = args.fill or (4.25 if ENHANCED else 3.5)
LIGHTMAP_KEY = args.key or (0.42 if ENHANCED else 0.3)

LABEL = "Illustrative show residence — not a real REEF unit"
ROOM_NAMES = {
    "living": "Living & dining",
    "kitchen": "Kitchen",
    "bedroom": "Main bedroom",
    "guest": "Second bedroom",
    "bathroom": "Bathroom",
}
EYE_HEIGHT = 1.6
PLAYER_RADIUS = 0.2
CELL = 0.05

os.makedirs(args.out, exist_ok=True)
t_start = time.time()
scene = bpy.context.scene
scene_json = json.loads(Path(args.scene).read_text())
coll = bpy.data.collections


def engine_xyz(v):
    """Blender (x, y, z) → engine (x, y, z): x east, y up, z south."""
    return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]


# ── Scene: keep the flat, drop the generated city and the panorama cameras ────

for name in ("city", "cameras", "cutters"):
    c = coll.get(name)
    if c is None:
        continue
    for o in list(c.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
# The dark wall caps are for the dollhouse's cut-section look; under a ceiling they only
# show as black slivers where a raised ceiling or a door head exposes them.
caps = bpy.data.objects.get("wall-caps")
if caps is not None:
    bpy.data.objects.remove(caps, do_unlink=True)
for o in list(scene.objects):
    if o.type == "CAMERA":
        bpy.data.objects.remove(o, do_unlink=True)
for name in ("architecture", "ceiling", "furnishings", "lights"):
    c = coll[name]
    c.hide_render = False
    for o in c.all_objects:
        o.hide_render = False
        o.hide_set(False)
        o.hide_viewport = False

# Night: the sky is a dark blue-black, so the lamps carry the rooms.
world = scene.world
nt = world.node_tree
bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
for link in list(bg.inputs["Color"].links):
    nt.links.remove(link)
bg.inputs["Color"].default_value = (0.010, 0.014, 0.030, 1)
bg.inputs["Strength"].default_value = 1.0

# The cove strips were set for daylight panoramas; at night they would swamp the rooms.
cove = bpy.data.materials.get("cove-led")
if cove is not None:
    for n in cove.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED" and "Emission Strength" in n.inputs:
            n.inputs["Emission Strength"].default_value *= 0.12

# A soft warm fill per room, standing in for the evening glow of the reference: a large,
# soft omni light at mid-height, so walls, floor and ceiling read evenly between the pools.
for r in scene_json["rooms"]:
    px = [q[0] for q in r["polygonM"]]
    pz = [q[1] for q in r["polygonM"]]
    sx, sz = max(px) - min(px), max(pz) - min(pz)
    data = bpy.data.lights.new(f"fill-{r['id']}", "POINT")
    data.shadow_soft_size = 0.6
    data.energy = FILL_WATTS * sx * sz
    data.color = (1.0, 0.93, 0.86) if ENHANCED else (1.0, 0.82, 0.64)
    fill = bpy.data.objects.new(f"fill-{r['id']}", data)
    fill.location = ((min(px) + max(px)) / 2, -(min(pz) + max(pz)) / 2, args.fill_height)
    coll["lights"].objects.link(fill)

# Export materials: plain see-through glass and a pale mirror the web viewer can draw.
MAT_GLASS = bpy.data.materials.get("glass-export")
MAT_MIRROR = bpy.data.materials.get("mirror-export")
for o in scene.objects:
    if o.type != "MESH":
        continue
    for slot in o.material_slots:
        m = slot.material
        if m is None:
            continue
        if m.name.startswith("glass") and MAT_GLASS is not None:
            slot.material = MAT_GLASS
        elif m.name.startswith("mirror") and MAT_MIRROR is not None:
            slot.material = MAT_MIRROR

# Cycles on the GPU where there is one.
cycles = scene.cycles
scene.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    cycles.device = "GPU"
except Exception as exc:  # CPU still works, only slower
    print("GPU unavailable:", exc, flush=True)

if args.preview:
    cam_data = bpy.data.cameras.new("preview")
    cam_data.lens = 16
    cam = bpy.data.objects.new("preview", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (-5.0, 8.4, 1.6)
    cam.rotation_euler = (math.radians(88), 0, math.radians(180))
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.resolution_percentage = 100
    cycles.samples = 64
    cycles.use_denoising = True
    scene.render.filepath = args.preview
    bpy.ops.render.render(write_still=True)
    raise SystemExit(0)

# ── Walk grid: horizontal slices of everything solid, rasterised and flood-filled ──

def slice_segments(heights):
    """2D segments (engine x, z) where solid geometry crosses each height."""
    segs = []
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for o in scene.objects:
        if o.type != "MESH":
            continue
        names = {s.material.name for s in o.material_slots if s.material}
        if o.name.startswith(("downlight-disc", "cove-", "ceiling-")):
            continue
        eo = o.evaluated_get(depsgraph)
        me = eo.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.transform(o.matrix_world)
        zs = [v.co.z for v in bm.verts]
        if not zs:
            bm.free()
            eo.to_mesh_clear()
            continue
        lo, hi = min(zs), max(zs)
        for h in heights:
            if not (lo < h < hi):
                continue
            copy = bm.copy()
            res = bmesh.ops.bisect_plane(copy, geom=copy.verts[:] + copy.edges[:] + copy.faces[:],
                                         plane_co=Vector((0, 0, h)), plane_no=Vector((0, 0, 1)))
            for e in res["geom_cut"]:
                if isinstance(e, bmesh.types.BMEdge):
                    a, b = e.verts[0].co, e.verts[1].co
                    segs.append((a.x, -a.y, b.x, -b.y))
            copy.free()
        bm.free()
        eo.to_mesh_clear()
    return segs


def point_in_poly(x, z, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


rooms = scene_json["rooms"]
xs = [p[0] for r in rooms for p in r["polygonM"]]
zs = [p[1] for r in rooms for p in r["polygonM"]]
min_x, max_x, min_z, max_z = min(xs) - 0.3, max(xs) + 0.3, min(zs) - 0.3, max(zs) + 0.3
W = int(math.ceil((max_x - min_x) / CELL))
H = int(math.ceil((max_z - min_z) / CELL))
blocked = np.zeros((H, W), bool)

t_walk = time.time()
segments = slice_segments([0.2, 0.5, 0.9, 1.4])
for (ax, az, bx, bz) in segments:
    n = max(2, int(math.hypot(bx - ax, bz - az) / (CELL * 0.4)) + 1)
    for t in np.linspace(0, 1, n):
        x = ax + (bx - ax) * t
        z = az + (bz - az) * t
        i = int((z - min_z) / CELL)
        j = int((x - min_x) / CELL)
        if 0 <= i < H and 0 <= j < W:
            blocked[i, j] = True

# Outside the plan (beyond the front door, outside the glazing) is never walkable:
# a cell must lie inside a room outline grown by a little over half a wall.
inside = np.zeros((H, W), bool)
grow = 0.16
for i in range(H):
    z = min_z + (i + 0.5) * CELL
    for j in range(W):
        x = min_x + (j + 0.5) * CELL
        for r in rooms:
            p = r["polygonM"]
            rx = [q[0] for q in p]
            rz = [q[1] for q in p]
            if min(rx) - grow <= x <= max(rx) + grow and min(rz) - grow <= z <= max(rz) + grow:
                inside[i, j] = True
                break
blocked |= ~inside

# Grow the obstacles by the walker's radius (a disc), so the grid answers "may the eye stand here".
r_cells = int(math.ceil(PLAYER_RADIUS / CELL))
grown = blocked.copy()
for di in range(-r_cells, r_cells + 1):
    for dj in range(-r_cells, r_cells + 1):
        if di * di + dj * dj > r_cells * r_cells:
            continue
        grown |= np.roll(np.roll(blocked, di, 0), dj, 1)

# Arrival: just inside the living room's glazing, in the open lane beside the sofa
# (not behind it), facing south into the room.
spawn = {"x": -6.1, "z": -8.45, "yawDeg": 180.0}
si = int((spawn["z"] - min_z) / CELL)
sj = int((spawn["x"] - min_x) / CELL)
if grown[si, sj]:
    free = np.argwhere(~grown)
    k = int(np.argmin((free[:, 0] - si) ** 2 + (free[:, 1] - sj) ** 2))
    si, sj = int(free[k, 0]), int(free[k, 1])
    spawn["x"] = round(min_x + (sj + 0.5) * CELL, 3)
    spawn["z"] = round(min_z + (si + 0.5) * CELL, 3)

# Only what is reachable from the arrival point is walkable (no islands inside furniture).
walk = np.zeros((H, W), bool)
stack = [(si, sj)]
while stack:
    i, j = stack.pop()
    if i < 0 or j < 0 or i >= H or j >= W or walk[i, j] or grown[i, j]:
        continue
    walk[i, j] = True
    stack.extend(((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)))
reach = {}
for r in rooms:
    count = 0
    for i, j in np.argwhere(walk):
        if point_in_poly(min_x + (j + 0.5) * CELL, min_z + (i + 0.5) * CELL, r["polygonM"]):
            count += 1
    reach[r["id"]] = round(count * CELL * CELL, 2)
print("walkable m² per room", reach, f"({time.time() - t_walk:.1f}s, {len(segments)} segments)", flush=True)
missing = [k for k, v in reach.items() if v < 1.0]
if missing:
    raise SystemExit(f"rooms not reachable from the arrival point: {missing}")

bits = np.packbits(walk.astype(np.uint8).ravel())
walkmap = {
    "originX": round(min_x, 4), "originZ": round(min_z, 4), "cellM": CELL,
    "cols": W, "rows": H, "radiusM": PLAYER_RADIUS,
    "encoding": "row-major bits, MSB first, 1 = the eye may stand here",
    "data": base64.b64encode(bits.tobytes()).decode("ascii"),
}

# ── Lights the viewer recreates at runtime (furniture only; the shell is baked) ──

lights = []
for o in scene.objects:
    if o.type != "LIGHT" or o.name.startswith("fill-"):
        continue
    pos = o.matrix_world.translation
    lights.append({
        "id": o.name, "kind": o.data.type.lower(),
        "position": engine_xyz(pos),
        "color": [round(c, 3) for c in o.data.color],
        "watts": round(o.data.energy, 2),
    })

# ── Lightmap bake for the shell ───────────────────────────────────────────────

arch = coll["architecture"]
ceil = coll["ceiling"]
arch_anchor = bpy.data.objects.get("walls") or bpy.data.objects.get("architecture")
if arch_anchor is None:
    raise SystemExit("walkable export requires an architecture or walls mesh")
if bpy.data.objects.get("walls") is None and arch_anchor.name == "architecture":
    shell_parts = [arch_anchor]
else:
    shell_parts = [o for o in list(arch.objects) + list(ceil.objects)
                   if o.type == "MESH" and not o.name.endswith("-glass")
                   and not o.name.startswith(("downlight-disc", "cove-led"))]
# The generator wrote some closed wall boxes with their faces pointing inwards. A render
# flips back faces toward the camera, so the panoramas looked right, but a bake has no
# camera: a room-facing side that points into the wall bakes black. Point closed meshes'
# faces outward (open ones are left alone: "outward" means nothing for them).
for o in shell_parts:
    bm = bmesh.new()
    bm.from_mesh(o.data)
    if all(e.is_manifold for e in bm.edges):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        o.data.update()
    elif o.name.startswith("floor"):
        # Floors are single planes, and the generator wrote them facing down.
        down = [f for f in bm.faces if (o.matrix_world.to_3x3() @ f.normal).z < 0]
        if down:
            bmesh.ops.reverse_faces(bm, faces=down)
            bm.to_mesh(o.data)
            o.data.update()
    bm.free()

bpy.ops.object.select_all(action="DESELECT")
for o in shell_parts:
    o.select_set(True)
# The enhanced builder may already have joined the open dollhouse shell during its
# intermediate export. Reuse that mesh instead of making the walkable export depend
# on the pre-join object name.
bpy.context.view_layer.objects.active = arch_anchor
if len(shell_parts) > 1:
    bpy.ops.object.join()
shell = bpy.context.view_layer.objects.active
shell.name = "shell"
me = shell.data
if "UVMap" not in me.uv_layers:
    me.uv_layers.new(name="UVMap")
lm = me.uv_layers.new(name="Lightmap")
me.uv_layers.active = lm
for layer in me.uv_layers:
    layer.active_render = layer.name == "UVMap"
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.003, area_weight=0.0, scale_to_bounds=True)
bpy.ops.object.mode_set(mode="OBJECT")

baked = bpy.data.images.new("residence-lightmap", BAKE_SIZE, BAKE_SIZE, alpha=False, float_buffer=True)
t_bake = time.time()
if not args.skip_bake:
    targets = []
    for slot in shell.material_slots:
        if slot.material is None:
            continue
        tree = slot.material.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = baked
        uvn = tree.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "Lightmap"
        tree.links.new(uvn.outputs["UV"], node.inputs["Vector"])
        tree.nodes.active = node
        targets.append((tree, node, uvn))
    cycles.samples = SAMPLES
    cycles.use_denoising = False
    bake = scene.render.bake
    bake.use_pass_direct = True
    bake.use_pass_indirect = True
    bake.use_pass_diffuse = True
    bake.use_pass_glossy = False
    bake.use_pass_transmission = True
    bake.use_pass_emit = True
    bake.margin = 8
    bpy.ops.object.select_all(action="DESELECT")
    shell.select_set(True)
    bpy.context.view_layer.objects.active = shell
    bpy.ops.object.bake(type="COMBINED", margin=8, use_clear=True)
    for tree, node, uvn in targets:
        tree.nodes.remove(node)
        tree.nodes.remove(uvn)
    print(f"baked {BAKE_SIZE}px at {SAMPLES} samples in {time.time() - t_bake:.0f}s", flush=True)

    # Radiance → display: auto-exposure on the lit surfaces, then a soft shoulder so lamps
    # pools stay inside 0–1 (the viewer's neutral tonemap is near-identity below 0.76).
    px = np.empty(BAKE_SIZE * BAKE_SIZE * 4, np.float32)
    baked.pixels.foreach_get(px)
    px = px.reshape(BAKE_SIZE, BAKE_SIZE, 4)[..., :3]
    # Light denoise: 3×3 box on the radiance; bake texels are ~2–5 mm, so detail survives.
    acc = np.zeros_like(px)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            acc += np.roll(np.roll(px, di, 0), dj, 1)
    px = acc / 9.0
    lum = px @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # Expose on the room-facing surfaces only: the outer faces of the walls see nothing but
    # the blue night sky, and counting them pushed the rooms into white. Lamp-lit texels
    # are warm (red ≥ blue); sky-lit ones are blue.
    lit = lum[(lum > 1e-4) & (px[..., 0] >= px[..., 2])]
    p50 = float(np.percentile(lit, 50)) if lit.size else 1.0
    exposure = LIGHTMAP_KEY / max(p50, 1e-6)
    x = px * exposure
    shoulder = 0.7
    y = np.where(x <= shoulder, x, shoulder + (1 - shoulder) * (1 - np.exp(-(x - shoulder) / (1 - shoulder))))
    y = np.clip(y, 0, 1)
    out = np.ones((BAKE_SIZE, BAKE_SIZE, 4), np.float32)
    # Store as sRGB 8-bit (the exporter writes JPEG); convert linear → sRGB by hand.
    srgb = np.where(y <= 0.0031308, 12.92 * y, 1.055 * np.power(np.maximum(y, 1e-8), 1 / 2.4) - 0.055)
    out[..., :3] = srgb
    final = bpy.data.images.new("residence-lightmap-srgb", BAKE_SIZE, BAKE_SIZE, alpha=False)
    final.colorspace_settings.name = "sRGB"
    final.pixels.foreach_set(out.ravel())
    if STORE_SIZE != BAKE_SIZE:
        final.scale(STORE_SIZE, STORE_SIZE)
    final.pack()
    exposure_info = {"p50": p50, "key": LIGHTMAP_KEY, "exposure": exposure}
else:
    final = None
    exposure_info = None

# One material for the whole shell: the bake is its colour, drawn unlit by the viewer
# (material name prefix "baked-" is the viewer's cue).
shell_mat = bpy.data.materials.new("baked-shell")
shell_mat.use_nodes = True
tree = shell_mat.node_tree
bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Roughness"].default_value = 1.0
if final is not None:
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = final
    uvn = tree.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "Lightmap"
    tree.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
    tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
else:
    bsdf.inputs["Base Color"].default_value = (0.7, 0.66, 0.6, 1)
me.materials.clear()
me.materials.append(shell_mat)
for poly in me.polygons:
    poly.material_index = 0
# Only the lightmap UVs are needed now.
for layer in list(me.uv_layers):
    if layer.name != "Lightmap":
        me.uv_layers.remove(layer)

# ── Web budget: decimate heavy furniture, cap textures ───────────────────────

depsgraph = bpy.context.evaluated_depsgraph_get()
for o in coll["furnishings"].all_objects:
    if o.type != "MESH":
        continue
    tris = sum(len(p.vertices) - 2 for p in o.evaluated_get(depsgraph).data.polygons)
    textured = len(o.data.uv_layers) > 0 and any(
        s.material and any(n.type == "TEX_IMAGE" for n in s.material.node_tree.nodes) for s in o.material_slots)
    cap = ASSET_TRIS if textured else BUILT_TRIS
    if tris > cap:
        dec = o.modifiers.new("web", "DECIMATE")
        dec.ratio = max(0.08, cap / tris)
for img in bpy.data.images:
    if img.name.startswith("residence-lightmap"):
        continue
    if img.size[0] > TEX_MAX:
        img.scale(TEX_MAX, max(1, int(TEX_MAX * img.size[1] / img.size[0])))
for img in (bpy.data.images.get("residence-lightmap"),):
    if img is not None:
        bpy.data.images.remove(img)

# ── Export ────────────────────────────────────────────────────────────────────

bpy.ops.object.select_all(action="DESELECT")
for o in scene.objects:
    if o.type == "MESH":
        o.select_set(True)
glb = os.path.join(args.out, f"residence-{args.variant}.glb")
bpy.ops.export_scene.gltf(
    filepath=glb,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format="JPEG",
    export_jpeg_quality=84 if FULL else 78,
    export_cameras=False,
    export_lights=False,
)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compact_glb import compact_glb  # noqa: E402

data = Path(glb).read_bytes()
packed = compact_glb(data)
if len(packed) < len(data):
    Path(glb).write_bytes(packed)
    data = packed
sha = hashlib.sha256(data).hexdigest()

meta_path = Path(args.out) / "residence.json"
meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
meta.update({
    "id": "illustrative-show-residence",
    "label": LABEL,
    "synthetic": True,
    "notice": "A generated two-bedroom sample flat. Not a REEF floor plan, not a real unit; sizes, layout, finishes and furniture are illustrative.",
    "source": {"scene": scene_json.get("id"), "blender": bpy.app.version_string, "profile": args.profile},
    "frame": "metres; x east, y up, z south (glTF / plan frame)",
    "ceilingHeightM": scene_json.get("ceilingHeightM", 2.9),
    "eyeHeightM": EYE_HEIGHT,
    "spawn": spawn,
    "rooms": [{"id": r["id"], "name": ROOM_NAMES.get(r["id"], r["id"]), "polygon": r["polygonM"]} for r in rooms],
    # Sub-zone by the front door, drawn on top of the living room for the room captions.
    "zones": [
        {"id": "entrance", "name": "Entrance", "polygon": [[-4.6, -2.7], [-2.5, -2.7], [-2.5, -1.4], [-4.6, -1.4]]},
        {"id": "hallway", "name": "Hallway", "polygon": [[-8.0, -4.0], [-4.6, -4.0], [-4.6, -2.7], [-8.0, -2.7]]},
    ],
    "lights": lights,
    "walkmap": walkmap,
})
meta.setdefault("variants", {})[args.variant] = {
    "file": os.path.basename(glb), "bytes": len(data), "sha256": sha,
    "lightmapPx": STORE_SIZE if final is not None else None, "samples": SAMPLES if final is not None else None,
    "exposure": exposure_info,
}
meta_path.write_text(json.dumps(meta, indent=1))
print(f"exported {glb} {len(data) / 1e6:.2f} MB sha256 {sha[:16]} in {time.time() - t_start:.0f}s", flush=True)
