"""
Blender side of the generated PBR materials, shared by the sample-flat and test-tower builds:
packed images from numpy arrays, one cached image set per texture, a principled material driven by
a set, and world-scale box-projected UVs. The textures themselves come from pbr_textures.py.

Materials keep plain glTF-compatible wiring (image → Base Color, optionally through a Mix node in
Multiply mode with a constant colour, which the exporter writes as baseColorFactor; image →
Roughness; image → Normal Map → Normal), so what Blender renders is what the web viewer receives.
"""

import bpy
import numpy as np

import pbr_textures as PT

TEXSETS = {}


def image_from_array(name, arr, non_color=False):
    """A packed Blender image from a float array (H×W or H×W×3, 0..1, top row first)."""
    h, w = arr.shape[:2]
    rgb = arr if arr.ndim == 3 else np.repeat(arr[..., None], 3, axis=-1)
    rgba = np.concatenate([rgb[::-1], np.ones((h, w, 1), np.float32)], axis=-1).astype(np.float32)
    img = bpy.data.images.new(name, w, h, alpha=False)
    # Colour space first: changing it on a generated image afterwards regenerates the buffer blank.
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def texset(key, maker, normal=4.0):
    """Albedo, roughness and normal images for one generated set, made once and shared."""
    if key not in TEXSETS:
        albedo, rough, height = maker()
        TEXSETS[key] = (
            image_from_array(f"tex-{key}-albedo", albedo),
            image_from_array(f"tex-{key}-rough", rough, non_color=True),
            image_from_array(f"tex-{key}-normal", PT.normal_from_height(np.asarray(height, np.float32), normal), non_color=True),
        )
    return TEXSETS[key]


def textured(name, key, tile_m, color=None, metallic=0.0, normal_strength=1.0, alpha=1.0, **inputs):
    """A principled material driven by a generated set. `color` (linear RGB) multiplies a detail
    albedo. `tile_m`: metres per texture repeat, read by box_uv(). An existing material of the same
    name is renamed out of the way, so the new one keeps the name the viewer's looks refer to."""
    albedo, rough, nrm = TEXSETS[key]
    old = bpy.data.materials.get(name)
    if old is not None:
        old.name = f"{name}-untextured"
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    ta = nodes.new("ShaderNodeTexImage")
    ta.image = albedo
    if color is not None:
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1.0
        links.new(ta.outputs["Color"], mix.inputs[6])
        mix.inputs[7].default_value = (*color, 1.0)
        links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        links.new(ta.outputs["Color"], bsdf.inputs["Base Color"])
    tr = nodes.new("ShaderNodeTexImage")
    tr.image = rough
    links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    tn = nodes.new("ShaderNodeTexImage")
    tn.image = nrm
    nm = nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = normal_strength
    links.new(tn.outputs["Color"], nm.inputs["Color"])
    links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        try:
            mat.surface_render_method = "BLENDED"
        except AttributeError:
            mat.blend_method = "BLEND"
    for k, v in inputs.items():
        bsdf.inputs[k].default_value = v
    mat["tile_m"] = tile_m
    return mat


def box_uv(obj, unit_m=1.0):
    """World-scale box-projected UVs for every face whose material carries `tile_m`: each face takes
    the two axes it does not face along, in metres (mesh units × `unit_m`) divided by the tile.
    Vertical faces keep V up, so wood grain and fabric run the natural way."""
    me = obj.data
    if obj.type != "MESH" or not me.polygons:
        return
    tiles = [(m.get("tile_m") if m is not None else None) for m in me.materials]
    if not any(tiles):
        return
    uv = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    verts = me.vertices
    loops = me.loops
    for poly in me.polygons:
        t = tiles[poly.material_index] if poly.material_index < len(tiles) else None
        if not t:
            continue
        k = unit_m / t
        nx, ny, nz = (abs(c) for c in poly.normal)
        for li in poly.loop_indices:
            co = verts[loops[li].vertex_index].co
            if nx >= ny and nx >= nz:
                u, v = co.y, co.z
            elif ny >= nz:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            uv.data[li].uv = (u * k, v * k)
