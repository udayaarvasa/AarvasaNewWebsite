import {
  ADDRESS_CLAMP_TO_EDGE,
  ADDRESS_REPEAT,
  EnvLighting,
  FILTER_LINEAR,
  PIXELFORMAT_SRGBA8,
  Texture,
  TEXTUREPROJECTION_EQUIRECT,
  type GraphicsDevice,
} from "playcanvas";

/**
 * A plain daylight environment for reflections and soft sky light, generated
 * rather than loaded: a sky graded from zenith blue to a pale horizon over a
 * warm sand ground. It shows nowhere as a backdrop (the viewer keeps its own
 * background); it only gives glass and glossy surfaces a sky to reflect, which
 * is what makes glazing read as glazing.
 *
 * Depicts no place: the same generic sky for every building.
 */

const WIDTH = 256;
const HEIGHT = 128;

type RGB = readonly [number, number, number];
type Palette = { zenith: RGB; horizon: RGB; groundNear: RGB; groundFar: RGB };

/**
 * "daylight": an exterior sky, so facade glazing reflects blue above a pale horizon.
 * "interior": a warm, near-neutral room light for an open-roofed apartment, where a
 * blue sky would tint every white surface; its reflections read as ceiling and wall.
 */
export const ENVIRONMENT_PALETTES: Record<"daylight" | "interior", Palette> = {
  daylight: { zenith: [72, 120, 188], horizon: [236, 234, 226], groundNear: [176, 160, 136], groundFar: [120, 108, 92] },
  interior: { zenith: [248, 243, 234], horizon: [236, 228, 216], groundNear: [192, 168, 138], groundFar: [150, 128, 102] },
};

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** An environment's colour for a pitch, in degrees (90 = straight up). Exported for tests. */
export function environmentColor(palette: keyof typeof ENVIRONMENT_PALETTES, pitchDeg: number): RGB {
  const p = ENVIRONMENT_PALETTES[palette];
  if (pitchDeg >= 0) return mix(p.horizon, p.zenith, Math.pow(pitchDeg / 90, 0.55));
  return mix(p.groundNear, p.groundFar, Math.pow(-pitchDeg / 90, 0.7));
}

/** The daylight sky's colour for a pitch. Exported for tests. */
export function daylightColor(pitchDeg: number): RGB {
  return environmentColor("daylight", pitchDeg);
}

export function createDaylightEnvironment(device: GraphicsDevice, palette: keyof typeof ENVIRONMENT_PALETTES = "daylight"): { atlas: Texture; destroy: () => void } {
  const source = new Texture(device, {
    name: "daylight-sky",
    width: WIDTH,
    height: HEIGHT,
    format: PIXELFORMAT_SRGBA8,
    projection: TEXTUREPROJECTION_EQUIRECT,
    mipmaps: false,
    minFilter: FILTER_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_REPEAT,
    addressV: ADDRESS_CLAMP_TO_EDGE,
  });
  const pixels = source.lock() as Uint8Array;
  for (let y = 0; y < HEIGHT; y++) {
    const pitch = 90 - ((y + 0.5) / HEIGHT) * 180;
    const [r, g, b] = environmentColor(palette, pitch);
    for (let x = 0; x < WIDTH; x++) {
      // Faint, broad variation around the sky, so glazing reflects a gradient rather than one flat tone.
      const yaw = (x / WIDTH) * Math.PI * 2;
      const k = pitch > 0 ? 1 + 0.1 * Math.sin(yaw * 3 + 0.7) * Math.cos((pitch * Math.PI) / 180) : 1;
      const i = (y * WIDTH + x) * 4;
      pixels[i] = Math.min(255, r * k);
      pixels[i + 1] = Math.min(255, g * k);
      pixels[i + 2] = Math.min(255, b * k);
      pixels[i + 3] = 255;
    }
  }
  source.unlock();

  const lighting = EnvLighting.generateLightingSource(source, { size: 64 });
  const atlas = EnvLighting.generateAtlas(lighting, { size: 256, numReflectionSamples: 256, numAmbientSamples: 512 });
  source.destroy();
  lighting.destroy();
  return { atlas, destroy: () => atlas.destroy() };
}
