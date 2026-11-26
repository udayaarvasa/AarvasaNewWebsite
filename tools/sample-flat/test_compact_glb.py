"""Regression coverage for the optional Blender export packing step."""

import json
import struct
import unittest

from compact_glb import compact_glb


def fixture(extensions):
    repeated = bytes(range(128))
    binary = repeated + repeated + b"last"
    views = [{"buffer": 0, "byteOffset": start, "byteLength": size}
             for start, size in [(0, 128), (128, 128), (256, 4)]]
    doc = {"asset": {"version": "2.0"}, "extensionsUsed": extensions,
           "buffers": [{"byteLength": len(binary)}], "bufferViews": views}
    metadata = json.dumps(doc).encode()
    metadata += b" " * (-len(metadata) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(metadata) + len(binary), len(metadata), b"JSON")
            + metadata + struct.pack("<I4s", len(binary), b"BIN\0") + binary)


class CompactGlbTest(unittest.TestCase):
    def test_views_retain_their_bytes_and_indices(self):
        source = fixture([])
        packed = compact_glb(source)
        length = struct.unpack_from("<I", packed, 12)[0]
        doc = json.loads(packed[20:20 + length])
        binary = packed[28 + length:]
        self.assertEqual(doc["buffers"][0]["byteLength"], 132)
        self.assertEqual([binary[v["byteOffset"]:v["byteOffset"] + v["byteLength"]]
                          for v in doc["bufferViews"]], [bytes(range(128)), bytes(range(128)), b"last"])
        self.assertEqual(compact_glb(packed), packed)

    def test_unknown_binary_layout_passes_through(self):
        source = fixture(["EXT_meshopt_compression"])
        self.assertEqual(compact_glb(source), source)
