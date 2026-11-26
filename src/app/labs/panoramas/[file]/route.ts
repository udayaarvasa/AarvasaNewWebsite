import { isPanoramaFixture, PANORAMA_FIXTURE_SIZE, PANORAMA_FIXTURES, type PanoramaFixture } from "@/lib/viewer/panorama-fixtures";
import { SAMPLE_ROOMS } from "@/lib/explore/sample-rooms";
import { renderSampleRoom } from "@/lib/explore/sample-room";
import { readSampleFlatRender } from "@/lib/explore/sample-flat-render";

/**
 * Development-only test panoramas for the 360° tour pilot. Each is an abstract,
 * deterministic 2:1 grid generated in memory: 30° yaw/pitch lines, compass
 * headings and a "Test room — placeholder" label. It depicts no real place,
 * takes no input beyond a fixed fixture name, and never fetches anything.
 * Returns 404 in production builds.
 */
const { width: W, height: H } = PANORAMA_FIXTURE_SIZE;

const x = (yawDeg: number) => (0.5 + yawDeg / 360) * W;
const y = (pitchDeg: number) => (0.5 - pitchDeg / 180) * H;

/**
 * The statement every sample room carries, written across its walls at four
 * headings so it is in view whichever way the visitor looks.
 */
function sampleLabelSvg(name: string, width: number = W): string {
  // Drawn in the 2048-wide frame and scaled, so the mark is the same size at any resolution. Placed
  // low, on the floor around the camera (pitch −62°), at four headings: in view whenever the visitor
  // looks down, and carried by any copy of the image, without lettering across the room's walls. The
  // viewer shows the same statement permanently in its interface (panorama-tour.tsx).
  const parts: string[] = [];
  for (const yaw of [-135, -45, 45, 135]) {
    const at = `x="${x(yaw)}" text-anchor="middle" font-family="sans-serif"`;
    parts.push(`<text ${at} y="${y(-62)}" font-size="12" font-weight="700" fill="#2a2420" fill-opacity="0.5">GENERATED SAMPLE · NOT A REAL HOME · ${name.toUpperCase()}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width / 2}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

function fixtureSvg(fixture: PanoramaFixture): string {
  const entry = PANORAMA_FIXTURES[fixture];
  if (!("hue" in entry)) throw new Error("not a grid fixture");
  const { name, hue } = entry;
  const parts: string[] = [];
  parts.push(`<rect width="${W}" height="${H}" fill="hsl(${hue} 35% 22%)"/>`);
  // Floor and ceiling bands, so up and down are obvious.
  parts.push(`<rect y="${y(-30)}" width="${W}" height="${H - y(-30)}" fill="hsl(${hue} 25% 14%)"/>`);
  parts.push(`<rect width="${W}" height="${y(60)}" fill="hsl(${hue} 30% 32%)"/>`);
  for (let yaw = -180; yaw <= 180; yaw += 30) {
    const major = yaw % 90 === 0;
    parts.push(`<line x1="${x(yaw)}" y1="0" x2="${x(yaw)}" y2="${H}" stroke="hsl(${hue} 60% ${major ? 75 : 55}%)" stroke-width="${major ? 4 : 2}"/>`);
  }
  for (let pitch = -60; pitch <= 60; pitch += 30) {
    parts.push(`<line x1="0" y1="${y(pitch)}" x2="${W}" y2="${y(pitch)}" stroke="hsl(${hue} 60% ${pitch === 0 ? 75 : 55}%)" stroke-width="${pitch === 0 ? 4 : 2}"/>`);
  }
  const headings: [number, string][] = [[0, "0° FRONT"], [90, "90° RIGHT"], [180, "180° BACK"], [-90, "−90° LEFT"], [-180, "180° BACK"]];
  for (const [yaw, text] of headings) {
    const anchor = yaw === -180 ? "start" : yaw === 180 ? "end" : "middle";
    parts.push(`<text x="${x(yaw) + (yaw === -180 ? 12 : yaw === 180 ? -12 : 0)}" y="${y(4)}" font-family="sans-serif" font-size="36" font-weight="700" fill="white" text-anchor="${anchor}">${text}</text>`);
  }
  for (const yaw of [-150, -120, -60, -30, 30, 60, 120, 150]) {
    parts.push(`<text x="${x(yaw)}" y="${y(4)}" font-family="sans-serif" font-size="24" fill="white" fill-opacity="0.8" text-anchor="middle">${yaw}°</text>`);
  }
  for (const yaw of [0, 90, -90, 180]) {
    const at = `x="${yaw === 180 ? x(180) - 12 : x(yaw)}" text-anchor="${yaw === 180 ? "end" : "middle"}" font-family="sans-serif" fill="white"`;
    parts.push(`<text ${at} y="${y(-16)}" font-size="44" font-weight="800">${name.toUpperCase()}</text>`);
    parts.push(`<text ${at} y="${y(-24)}" font-size="26" font-weight="600" fill-opacity="0.85">PLACEHOLDER</text>`);
  }
  parts.push(`<text x="${x(0)}" y="${y(40)}" font-family="sans-serif" font-size="28" fill="white" fill-opacity="0.85" text-anchor="middle">UP ↑ · generated test image · not a real property</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

// Kept on globalThis so a dev-server hot reload does not re-render the sample rooms (a few seconds each).
type Cached = { bytes: Uint8Array<ArrayBuffer>; source: string };
const cache: Map<string, Promise<Cached>> = ((globalThis as { __aarvasaPanoramaFixtures3?: Map<string, Promise<Cached>> }).__aarvasaPanoramaFixtures3 ??= new Map());

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { file } = await params;
  const stem = file.endsWith(".jpg") ? file.slice(0, -".jpg".length) : "";
  const compact = stem.endsWith("-2k");
  const name = compact ? stem.slice(0, -"-2k".length) : stem;
  if (!isPanoramaFixture(name)) return new Response("Not found", { status: 404 });
  const key = `${name}${compact ? "-2k" : ""}` as const;

  let entry = cache.get(key);
  if (!entry) {
    entry = renderFixture(name, compact).catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, entry);
  }
  const rendered = await entry;
  return new Response(rendered.bytes, {
    headers: {
      "Content-Type": "image/jpeg",
      // Cacheable for a few minutes, so a neighbouring room fetched ahead is reused when the visitor walks in.
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
      "X-Sample-Source": rendered.source,
    },
  });
}

async function renderFixture(name: PanoramaFixture, compact: boolean): Promise<Cached> {
  const fixture = PANORAMA_FIXTURES[name];
  const { default: sharp } = await import("sharp");
  if ("room" in fixture) {
    // The Blender render of the canonical scene when there is one; otherwise the generated preview.
    const master = await readSampleFlatRender(`pano-${fixture.room}-4096.jpg`);
    if (master) {
      const width = compact ? 2048 : 4096;
      const image = sharp(master).resize(width, width / 2).composite([{ input: Buffer.from(sampleLabelSvg(fixture.name, width)) }]);
      return { bytes: new Uint8Array(await image.jpeg({ quality: compact ? 80 : 84, mozjpeg: true }).toBuffer()), source: "blender" };
    } else {
      const raw = sharp(Buffer.from(renderSampleRoom(SAMPLE_ROOMS[fixture.room], W)), { raw: { width: W, height: H, channels: 3 } })
        .composite([{ input: Buffer.from(sampleLabelSvg(fixture.name)) }]);
      return { bytes: new Uint8Array(await raw.jpeg({ quality: 84 }).toBuffer()), source: "generated" };
    }
  } else {
    return { bytes: new Uint8Array(await sharp(Buffer.from(fixtureSvg(name))).jpeg({ quality: 82 }).toBuffer()), source: "grid" };
  }
}
