/**
 * A minimal glTF 2.0 binary writer for generated development models: indexed
 * triangle meshes with flat normals and plain PBR materials (factors only, no
 * textures). Pure; the fixture routes and the tests use it.
 */

export type GlbMaterial = {
  name: string;
  /** Linear RGBA, 0–1. Alpha below 1 is drawn see-through. */
  color: readonly [number, number, number, number];
  metallic?: number;
  roughness?: number;
};

export type GlbPart = { material: number; positions: number[]; normals: number[]; indices: number[] };

/** Packs parts into one mesh (one primitive per part) and returns the .glb bytes. */
export function writeGlb(parts: readonly GlbPart[], materials: readonly GlbMaterial[], generator: string, sceneName: string): ArrayBuffer {
  const pad = (length: number) => (4 - (length % 4)) % 4;
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  const primitives: object[] = [];
  let offset = 0;
  const push = (data: Float32Array | Uint16Array | Uint32Array, target: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    chunks.push(bytes);
    offset += bytes.byteLength;
    const padding = pad(bytes.byteLength);
    if (padding) {
      chunks.push(new Uint8Array(padding));
      offset += padding;
    }
    return bufferViews.length - 1;
  };
  for (const part of parts) {
    if (part.indices.length === 0) continue;
    const positions = new Float32Array(part.positions);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], positions[i + a]);
        max[a] = Math.max(max[a], positions[i + a]);
      }
    }
    const wide = positions.length / 3 > 65535;
    const indices = wide ? new Uint32Array(part.indices) : new Uint16Array(part.indices);
    const position = accessors.push({ bufferView: push(positions, 34962), componentType: 5126, count: positions.length / 3, type: "VEC3", min, max }) - 1;
    const normal = accessors.push({ bufferView: push(new Float32Array(part.normals), 34962), componentType: 5126, count: positions.length / 3, type: "VEC3" }) - 1;
    const index = accessors.push({ bufferView: push(indices, 34963), componentType: wide ? 5125 : 5123, count: indices.length, type: "SCALAR" }) - 1;
    primitives.push({ attributes: { POSITION: position, NORMAL: normal }, indices: index, material: part.material });
  }

  const gltf = {
    asset: { version: "2.0", generator },
    scene: 0,
    scenes: [{ nodes: [0], name: sceneName }],
    nodes: [{ name: sceneName, mesh: 0 }],
    meshes: [{ name: sceneName, primitives }],
    materials: materials.map((m) => ({
      name: m.name,
      doubleSided: true,
      ...(m.color[3] < 1 ? { alphaMode: "BLEND" } : {}),
      pbrMetallicRoughness: { baseColorFactor: [...m.color], metallicFactor: m.metallic ?? 0, roughnessFactor: m.roughness ?? 0.8 },
    })),
    buffers: [{ byteLength: offset }],
    bufferViews,
    accessors,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLength = jsonBytes.length + pad(jsonBytes.length);
  const total = 12 + 8 + jsonLength + 8 + offset;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(jsonBytes, 20);
  const binStart = 20 + jsonLength;
  view.setUint32(binStart, offset, true);
  view.setUint32(binStart + 4, 0x004e4942, true); // "BIN\0"
  let cursor = binStart + 8;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

/** Appends an axis-aligned box (12 triangles, flat normals) to a part. */
export function addBox(part: GlbPart, min: readonly number[], max: readonly number[]): void {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const faces: [number[], number[][]][] = [
    [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
    [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
  ];
  for (const [n, corners] of faces) {
    const base = part.positions.length / 3;
    for (const c of corners) {
      part.positions.push(c[0], c[1], c[2]);
      part.normals.push(n[0], n[1], n[2]);
    }
    part.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
