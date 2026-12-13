/**
 * The generated night setting for the REEF collection view: sky, a city of
 * plain blocks with lit windows, streets, a river and the curved podium the
 * towers stand on. Everything here is invented scenery (fixed random seed, no
 * real place) and is labelled as such on screen.
 *
 * Browser-only (PlayCanvas). Shared verbatim with the mobile app.
 */
import {
  BLEND_ADDITIVE,
  BLEND_NORMAL,
  Color,
  CULLFACE_NONE,
  Entity,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  SHADERLANGUAGE_GLSL,
  StandardMaterial,
  type AppBase,
  type GraphicsDevice,
} from "playcanvas";

/** Deterministic random numbers (mulberry32), so the city is the same every visit. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lit windows drawn in world space: a grid of panes on every vertical face, a
 * share of them lit warm (a few cool), the rest dark glass. Floor height and the
 * lit share are uniforms, so the same chunk serves the city and the towers' glass.
 */
export const WINDOW_EMISSIVE_GLSL = /* glsl */ `
uniform vec3 material_emissive;
uniform float material_emissiveIntensity;
uniform float uWinLit;
uniform float uWinFloor;
uniform float uWinOffset;
uniform float uWinColumn;
uniform float uWinGain;
uniform float uWinSeed;
float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void getEmission() {
  vec3 n = normalize(vNormalW);
  vec3 p = vPositionW;
  float wall = 1.0 - smoothstep(0.35, 0.6, abs(n.y));
  float along = abs(n.x) > abs(n.z) ? p.z : p.x;
  float side = abs(n.x) > abs(n.z) ? 17.0 : 3.0;
  float fy = (p.y - uWinOffset) / uWinFloor;
  float fx = along / uWinColumn;
  vec2 cell = vec2(floor(fx), floor(fy));
  vec2 f = fract(vec2(fx, fy));
  float pane = step(0.12, f.x) * step(f.x, 0.9) * step(0.16, f.y) * step(f.y, 0.84);
  float r = winHash(cell + vec2(side, uWinSeed) + floor(p.xz / 61.0) * 7.0);
  float lit = step(1.0 - uWinLit, r);
  float tone = winHash(cell.yx * 1.31 + uWinSeed);
  vec3 warm = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.82, 0.55), tone);
  vec3 colour = tone > 0.9 ? vec3(0.62, 0.74, 1.0) : warm;
  float flicker = 0.55 + 0.9 * winHash(cell * 1.7 + 0.3);
  dEmission = material_emissive * material_emissiveIntensity
    + wall * pane * lit * colour * flicker * uWinGain;
}
`;

export function applyWindowShader(
  material: StandardMaterial,
  opts: { lit: number; floorM: number; offsetM?: number; columnM?: number; gain: number; seed?: number },
) {
  material.getShaderChunks(SHADERLANGUAGE_GLSL).set("emissivePS", WINDOW_EMISSIVE_GLSL);
  material.setParameter("uWinLit", opts.lit);
  material.setParameter("uWinFloor", opts.floorM);
  material.setParameter("uWinOffset", opts.offsetM ?? 0);
  material.setParameter("uWinColumn", opts.columnM ?? 2.6);
  material.setParameter("uWinGain", opts.gain);
  material.setParameter("uWinSeed", opts.seed ?? 0);
  material.update();
}

/** Accumulates triangles, then builds one PlayCanvas mesh (one draw call). */
class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  quad(a: number[], b: number[], c: number[], d: number[], n: number[], rgba = [255, 255, 255, 255]) {
    const base = this.positions.length / 3;
    for (const v of [a, b, c, d]) {
      this.positions.push(v[0], v[1], v[2]);
      this.normals.push(n[0], n[1], n[2]);
      this.colors.push(rgba[0], rgba[1], rgba[2], rgba[3]);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** An upright box without a floor, walls and roof facing outwards. */
  box(cx: number, cz: number, sx: number, sz: number, y0: number, y1: number) {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
  }

  build(device: GraphicsDevice): Mesh {
    const mesh = new Mesh(device);
    mesh.setPositions(new Float32Array(this.positions));
    mesh.setNormals(new Float32Array(this.normals));
    mesh.setColors32(new Uint8Array(this.colors));
    const count = this.positions.length / 3;
    mesh.setIndices(count > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices));
    mesh.update(PRIMITIVE_TRIANGLES);
    return mesh;
  }
}

function entityWith(name: string, mesh: Mesh, material: StandardMaterial, castShadows = false): Entity {
  const e = new Entity(name);
  const mi = new MeshInstance(mesh, material);
  e.addComponent("render", { meshInstances: [mi], castShadows, receiveShadows: false });
  return e;
}

function unlit(color: Color, opts: { vertexColors?: boolean; additive?: boolean; opacity?: number; fog?: boolean } = {}) {
  const m = new StandardMaterial();
  m.useLighting = false;
  m.useSkybox = false;
  m.useFog = opts.fog ?? true;
  m.diffuse = new Color(0, 0, 0);
  m.emissive = color;
  if (opts.vertexColors) m.emissiveVertexColor = true;
  if (opts.additive) {
    m.blendType = BLEND_ADDITIVE;
    m.depthWrite = false;
  } else if (opts.opacity !== undefined) {
    m.blendType = BLEND_NORMAL;
    m.opacity = opts.opacity;
    m.depthWrite = false;
  }
  m.update();
  return m;
}

export type NightPalette = { zenith: Color; horizon: Color; glow: Color; ground: Color };

export const NIGHT: NightPalette = {
  zenith: new Color(0.012, 0.02, 0.06),
  horizon: new Color(0.12, 0.11, 0.26),
  glow: new Color(0.36, 0.26, 0.42),
  ground: new Color(0.018, 0.02, 0.03),
};

/** A dome with a vertical gradient (zenith → horizon → a warm city glow at the horizon line). */
export function createSky(app: AppBase, radius = 3200): Entity {
  const b = new MeshBuilder();
  const rings = 24;
  const segs = 48;
  const verts: number[][] = [];
  const cols: number[][] = [];
  for (let i = 0; i <= rings; i++) {
    // From slightly below the horizon (-0.12) to the zenith.
    const v = -0.12 + (i / rings) * (Math.PI / 2 + 0.12);
    const y = Math.sin(v);
    const r = Math.cos(v);
    const h = Math.max(0, y);
    const glowT = Math.exp(-Math.max(0, y) * 9);
    const skyT = Math.pow(h, 0.55);
    const c = [
      NIGHT.horizon.r + (NIGHT.zenith.r - NIGHT.horizon.r) * skyT,
      NIGHT.horizon.g + (NIGHT.zenith.g - NIGHT.horizon.g) * skyT,
      NIGHT.horizon.b + (NIGHT.zenith.b - NIGHT.horizon.b) * skyT,
    ].map((x, k) => x + ([NIGHT.glow.r, NIGHT.glow.g, NIGHT.glow.b][k] - x) * glowT * 0.55);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      verts.push([Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius]);
      cols.push(c);
    }
  }
  const toByte = (x: number) => Math.round(Math.min(1, Math.pow(Math.max(0, x), 1 / 2.2)) * 255);
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const k = i * (segs + 1) + j;
      const ids = [k, k + 1, k + segs + 2, k + segs + 1];
      const base = b.positions.length / 3;
      for (const id of ids) {
        b.positions.push(...verts[id]);
        b.normals.push(0, -1, 0);
        const c = cols[id];
        b.colors.push(toByte(c[0]), toByte(c[1]), toByte(c[2]), 255);
      }
      b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const material = unlit(new Color(1, 1, 1), { vertexColors: true, fog: false });
  material.cull = CULLFACE_NONE;
  material.depthWrite = false;
  material.update();
  const e = entityWith("sky", b.build(app.graphicsDevice), material);
  // Stars: a few hundred tiny additive quads high in the dome.
  const s = new MeshBuilder();
  const rnd = seeded(7);
  for (let i = 0; i < 420; i++) {
    const a = rnd() * Math.PI * 2;
    const v = 0.18 + rnd() * 1.25;
    const r = radius * 0.96;
    const cx = Math.cos(a) * Math.cos(v) * r;
    const cy = Math.sin(v) * r;
    const cz = Math.sin(a) * Math.cos(v) * r;
    const size = 3 + rnd() * 5;
    // Quad facing the centre.
    const n = [-cx / r, -cy / r, -cz / r];
    const up = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const t = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]];
    const tl = Math.hypot(t[0], t[1], t[2]);
    const u = t.map((x) => (x / tl) * size);
    const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const p = (du: number, dw: number) => [cx + u[0] * du + w[0] * dw, cy + u[1] * du + w[1] * dw, cz + u[2] * du + w[2] * dw];
    const bright = Math.round(120 + rnd() * 135);
    s.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), n, [bright, bright, Math.min(255, bright + 20), 255]);
  }
  const starMat = unlit(new Color(1, 1, 1), { vertexColors: true, additive: true, fog: false });
  starMat.cull = CULLFACE_NONE;
  starMat.update();
  e.addChild(entityWith("stars", s.build(app.graphicsDevice), starMat));
  return e;
}

/** Tint the generated sky without rebuilding its mesh. The dome carries the
 * day-to-night gradient in vertex colours; this multiplier keeps the lighting
 * states inexpensive on phones while still changing the actual sky, not only
 * the camera clear colour.
 */
export function tintSky(sky: Entity, tint: Color): void {
  for (const render of sky.findComponents("render") as import("playcanvas").RenderComponent[]) {
    for (const instance of render.meshInstances) {
      const material = instance.material as StandardMaterial;
      material.emissive = tint;
      material.update();
    }
  }
}

export type CityOptions = {
  /** Keep this disc around the origin free for the podium. */
  clearRadius: number;
  extent: number;
  /** Fewer, larger blocks for low-end devices. */
  lite: boolean;
  seed?: number;
};

/** Generated city blocks, streets with warm light, and a river. */
export function createCity(app: AppBase, opts: CityOptions): Entity {
  const rnd = seeded(opts.seed ?? 20261205);
  const root = new Entity("city");
  const blocks = new MeshBuilder();
  const streets = new MeshBuilder();
  const block = opts.lite ? 92 : 64;
  const street = 16;
  const pitch = block + street;
  const n = Math.floor(opts.extent / pitch);
  const riverZ0 = -opts.clearRadius - 70;
  const riverZ1 = riverZ0 - 120;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const cx = i * pitch;
      const cz = j * pitch;
      const d = Math.hypot(cx, cz);
      if (d < opts.clearRadius + block * 0.6) continue;
      if (cz + block / 2 > riverZ1 - 10 && cz - block / 2 < riverZ0 + 10) continue;
      // One to four buildings per block, taller further out and towards the "downtown" north.
      const parts = opts.lite ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 4);
      for (let k = 0; k < parts; k++) {
        const sx = block * (0.32 + rnd() * 0.42);
        const sz = block * (0.32 + rnd() * 0.42);
        const ox = (rnd() - 0.5) * (block - sx);
        const oz = (rnd() - 0.5) * (block - sz);
        // Low near the podium, rising towards a skyline in the distance (most of all
        // across the river), so the generated city frames the towers instead of hiding them.
        const far = Math.min(1, (d - opts.clearRadius) / (opts.extent * 0.75));
        const north = cz < riverZ1 ? 1.5 : 1;
        const tall = rnd() < 0.06 * far ? 2.2 : 1;
        const h = (8 + rnd() * (14 + far * 40) + far * far * 115 * rnd()) * north * tall;
        blocks.box(cx + ox, cz + oz, sx, sz, 0, h);
      }
      // Street light strips along the block's south and east edges.
      const glow = [255, 196, 120, 255];
      const y = 0.3;
      streets.quad([cx - pitch / 2, y, cz + block / 2 + street * 0.35], [cx + pitch / 2, y, cz + block / 2 + street * 0.35],
        [cx + pitch / 2, y, cz + block / 2 + street * 0.2], [cx - pitch / 2, y, cz + block / 2 + street * 0.2], [0, 1, 0], glow);
      streets.quad([cx + block / 2 + street * 0.2, y, cz + pitch / 2], [cx + block / 2 + street * 0.35, y, cz + pitch / 2],
        [cx + block / 2 + street * 0.35, y, cz - pitch / 2], [cx + block / 2 + street * 0.2, y, cz - pitch / 2], [0, 1, 0], glow);
    }
  }
  const buildingMat = new StandardMaterial();
  buildingMat.name = "city-building";
  buildingMat.diffuse = new Color(0.035, 0.04, 0.055);
  buildingMat.gloss = 0.35;
  buildingMat.metalness = 0;
  buildingMat.useMetalness = true;
  buildingMat.emissive = new Color(0, 0, 0);
  applyWindowShader(buildingMat, { lit: 0.2, floorM: 3.6, columnM: 3.2, gain: 0.85, seed: 11 });
  root.addChild(entityWith("city-blocks", blocks.build(app.graphicsDevice), buildingMat));

  const streetMat = unlit(new Color(0.9, 0.55, 0.25), { vertexColors: true, additive: true });
  streetMat.name = "city-street";
  streetMat.cull = CULLFACE_NONE;
  streetMat.update();
  root.addChild(entityWith("city-streets", streets.build(app.graphicsDevice), streetMat));

  const ground = new MeshBuilder();
  const e = opts.extent + pitch * 2;
  ground.quad([-e, 0, e], [e, 0, e], [e, 0, -e], [-e, 0, -e], [0, 1, 0]);
  const groundMat = new StandardMaterial();
  groundMat.name = "city-ground";
  groundMat.diffuse = NIGHT.ground.clone();
  groundMat.gloss = 0.2;
  groundMat.update();
  root.addChild(entityWith("ground", ground.build(app.graphicsDevice), groundMat));

  // River: dark, glossy, with a lit bridge across it.
  const river = new MeshBuilder();
  river.quad([-e, 0.4, riverZ0], [e, 0.4, riverZ0], [e, 0.4, riverZ1], [-e, 0.4, riverZ1], [0, 1, 0]);
  const riverMat = new StandardMaterial();
  riverMat.name = "city-water";
  riverMat.diffuse = new Color(0.01, 0.015, 0.03);
  riverMat.gloss = 0.92;
  riverMat.useMetalness = true;
  riverMat.metalness = 0.2;
  riverMat.emissive = new Color(0.02, 0.025, 0.06);
  riverMat.update();
  root.addChild(entityWith("river", river.build(app.graphicsDevice), riverMat));
  const bridge = new MeshBuilder();
  for (const bx of [-260, 340]) {
    bridge.box(bx, (riverZ0 + riverZ1) / 2, 22, riverZ0 - riverZ1 + 30, 6, 9);
  }
  const bridgeMat = new StandardMaterial();
  bridgeMat.name = "city-bridge";
  bridgeMat.diffuse = new Color(0.05, 0.05, 0.06);
  bridgeMat.emissive = new Color(0.5, 0.36, 0.2);
  bridgeMat.emissiveIntensity = 0.35;
  bridgeMat.update();
  root.addChild(entityWith("bridges", bridge.build(app.graphicsDevice), bridgeMat));
  return root;
}

export function setSceneryLighting(root: Entity, opts: { windowLit: number; windowGain: number; street: number; ground: Color; water: Color }): void {
  for (const render of root.findComponents("render") as import("playcanvas").RenderComponent[]) {
    for (const instance of render.meshInstances) {
      const material = instance.material as StandardMaterial;
      switch (material.name) {
        case "city-building":
          applyWindowShader(material, { lit: opts.windowLit, floorM: 3.6, columnM: 3.2, gain: opts.windowGain, seed: 11 });
          break;
        case "city-street":
        case "city-bridge":
          material.emissiveIntensity = opts.street;
          material.update();
          break;
        case "city-ground":
          material.diffuse = opts.ground;
          material.update();
          break;
        case "city-water":
          material.diffuse = opts.water;
          material.update();
          break;
      }
    }
  }
}

/**
 * The podium: an arc-shaped plinth the towers stand on, with a warm light line
 * along its edge and lamp points across its deck.
 */
export function createPodium(
  app: AppBase,
  arc: { cx: number; cz: number; inner: number; outer: number; fromDeg: number; toDeg: number; height: number },
): Entity {
  const root = new Entity("podium");
  const b = new MeshBuilder();
  const steps = 64;
  const pt = (r: number, deg: number, y: number) => {
    const a = (deg * Math.PI) / 180;
    return [arc.cx + Math.sin(a) * r, y, arc.cz - Math.cos(a) * r];
  };
  const edge = new MeshBuilder();
  const lampRnd = seeded(5);
  for (let i = 0; i < steps; i++) {
    const a0 = arc.fromDeg + ((arc.toDeg - arc.fromDeg) * i) / steps;
    const a1 = arc.fromDeg + ((arc.toDeg - arc.fromDeg) * (i + 1)) / steps;
    const am = ((a0 + a1) / 2) * (Math.PI / 180);
    // deck
    b.quad(pt(arc.inner, a0, arc.height), pt(arc.inner, a1, arc.height), pt(arc.outer, a1, arc.height), pt(arc.outer, a0, arc.height), [0, 1, 0]);
    // inner wall (faces the arc's centre)
    b.quad(pt(arc.inner, a1, 0), pt(arc.inner, a0, 0), pt(arc.inner, a0, arc.height), pt(arc.inner, a1, arc.height), [-Math.sin(am), 0, Math.cos(am)]);
    // outer wall
    b.quad(pt(arc.outer, a0, 0), pt(arc.outer, a1, 0), pt(arc.outer, a1, arc.height), pt(arc.outer, a0, arc.height), [Math.sin(am), 0, -Math.cos(am)]);
    // light lines: under the deck edge on both walls, and a second, fainter line lower down
    for (const [r, y0, y1, out] of [
      [arc.inner - 0.05, arc.height - 0.9, arc.height - 0.5, -1],
      [arc.inner - 0.05, 2.0, 2.25, -1],
      [arc.outer + 0.05, arc.height - 0.9, arc.height - 0.5, 1],
    ] as const) {
      edge.quad(pt(r, out < 0 ? a1 : a0, y0), pt(r, out < 0 ? a0 : a1, y0), pt(r, out < 0 ? a0 : a1, y1), pt(r, out < 0 ? a1 : a0, y1), [0, 0, 1]);
    }
    // deck lamps
    for (let k = 0; k < 3; k++) {
      const r = arc.inner + 6 + lampRnd() * (arc.outer - arc.inner - 12);
      const a = a0 + lampRnd() * (a1 - a0);
      const c = pt(r, a, arc.height + 0.6);
      edge.box(c[0], c[2], 0.9, 0.9, arc.height + 0.2, arc.height + 1.1);
    }
  }
  for (const [deg, sgn] of [[arc.fromDeg, -1], [arc.toDeg, 1]] as const) {
    const a = (deg * Math.PI) / 180;
    b.quad(pt(arc.inner, deg, 0), pt(arc.outer, deg, 0), pt(arc.outer, deg, arc.height), pt(arc.inner, deg, arc.height),
      [Math.cos(a) * sgn, 0, Math.sin(a) * sgn]);
  }
  const mat = new StandardMaterial();
  mat.diffuse = new Color(0.07, 0.065, 0.07);
  mat.gloss = 0.4;
  mat.cull = CULLFACE_NONE;
  mat.update();
  root.addChild(entityWith("podium-body", b.build(app.graphicsDevice), mat));
  const glow = unlit(new Color(1.0, 0.72, 0.42));
  glow.emissiveIntensity = 2.2;
  glow.cull = CULLFACE_NONE;
  glow.update();
  root.addChild(entityWith("podium-lights", edge.build(app.graphicsDevice), glow));
  return root;
}

/** A translucent band marking one level of a tower. */
export function createLevelBand(app: AppBase): { entity: Entity; material: StandardMaterial } {
  const b = new MeshBuilder();
  b.box(0, 0, 1, 1, -0.5, 0.5);
  // bottom face too
  b.quad([-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [0, -1, 0]);
  const material = unlit(new Color(1.0, 0.74, 0.4), { additive: true });
  material.cull = CULLFACE_NONE;
  material.emissiveIntensity = 0.35;
  material.update();
  const entity = entityWith("level-band", b.build(app.graphicsDevice), material);
  entity.enabled = false;
  return { entity, material };
}
