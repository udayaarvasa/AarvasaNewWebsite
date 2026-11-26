"""Summarise a GLB for the visual-quality audit: size, triangles, draw calls, materials, textures."""
import json
import struct
import sys
from collections import Counter

COMPONENT = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}


def stats(path):
    data = open(path, "rb").read()
    n = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + n])
    tris = 0
    prims = 0
    per_material = Counter()
    textured = Counter()
    for mesh in doc.get("meshes", []):
        for p in mesh["primitives"]:
            prims += 1
            count = doc["accessors"][p["indices"]]["count"] if "indices" in p else doc["accessors"][p["attributes"]["POSITION"]]["count"]
            t = count // 3
            tris += t
            per_material[p.get("material", -1)] += t
            if "TEXCOORD_0" in p["attributes"]:
                textured[p.get("material", -1)] += 1
    mats = doc.get("materials", [])
    images = doc.get("images", [])
    img_bytes = 0
    sizes = []
    for im in images:
        if "bufferView" in im:
            bv = doc["bufferViews"][im["bufferView"]]
            img_bytes += bv["byteLength"]
            sizes.append(bv["byteLength"])
    textured_mats = sum(1 for m in mats if "baseColorTexture" in m.get("pbrMetallicRoughness", {}) or "normalTexture" in m)
    normal_maps = sum(1 for m in mats if "normalTexture" in m)
    rough_maps = sum(1 for m in mats if "metallicRoughnessTexture" in m.get("pbrMetallicRoughness", {}))
    return {
        "file": path.split("/")[-1],
        "bytes": len(data),
        "triangles": tris,
        "drawCalls(primitives)": prims,
        "meshes": len(doc.get("meshes", [])),
        "nodes": len(doc.get("nodes", [])),
        "materials": len(mats),
        "texturedMaterials": textured_mats,
        "withNormalMap": normal_maps,
        "withRoughnessMap": rough_maps,
        "images": len(images),
        "imageBytes": img_bytes,
        "extensions": doc.get("extensionsUsed", []),
        "heaviestMaterials": [(mats[k]["name"] if k >= 0 else "default", v) for k, v in per_material.most_common(6)],
    }


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(json.dumps(stats(p), indent=1))
