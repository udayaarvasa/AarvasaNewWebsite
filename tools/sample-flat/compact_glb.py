"""Share identical byte ranges in the sample apartment's Blender GLB export."""

import json
import struct


def compact_glb(source):
    # Only rewrite the known single-buffer export. Future formats and extensions
    # may refer to binary offsets outside bufferViews and must pass through.
    if len(source) < 28 or struct.unpack_from("<4sII", source) != (b"glTF", 2, len(source)):
        return source
    json_size, tag = struct.unpack_from("<I4s", source, 12)
    binary_header = 20 + json_size
    if tag != b"JSON" or binary_header + 8 > len(source):
        return source
    size, tag = struct.unpack_from("<I4s", source, binary_header)
    if tag != b"BIN\0" or binary_header + 8 + size != len(source):
        return source
    doc = json.loads(source[20:binary_header])
    materials = {"KHR_materials_clearcoat", "KHR_materials_emissive_strength", "KHR_materials_sheen"}
    if set(doc.get("extensionsUsed", [])) - materials or len(doc.get("buffers", [])) != 1:
        return source
    buffer = doc["buffers"][0]
    if "uri" in buffer or buffer["byteLength"] > size:
        return source
    binary = memoryview(source)[binary_header + 8:]
    offsets = {}
    packed = bytearray()
    for view in doc.get("bufferViews", []):
        start = view.get("byteOffset", 0)
        end = start + view["byteLength"]
        if view["buffer"] != 0 or start < 0 or end > buffer["byteLength"] or start % 4:
            return source
        data = bytes(binary[start:end])
        if data not in offsets:
            packed.extend(bytes(-len(packed) % 4))
            offsets[data] = len(packed)
            packed.extend(data)
        view["byteOffset"] = offsets[data]

    if not offsets or len(packed) >= buffer["byteLength"]:
        return source
    buffer["byteLength"] = len(packed)
    packed.extend(bytes(-len(packed) % 4))
    metadata = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(metadata) + len(packed), len(metadata), b"JSON")
    return header + metadata + struct.pack("<I4s", len(packed), b"BIN\0") + packed
