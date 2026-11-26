
/**
 * Development-only test panoramas, generated on request by
 * src/app/labs/panoramas/[file]/route.ts (404 in production). No image file is
 * committed, and none of them depicts a real property.
 *
 * Two kinds:
 * - test grids: abstract grids with compass headings and a "placeholder"
 *   label, which make orientation checkable by eye (yaw 0 is the image
 *   centre, so a hotspot at yaw 90 must sit on the 90° line);
 * - sample rooms: furnished box interiors rendered from the synthetic
 *   TEST-TOWER apartment's own room outlines (src/lib/explore/sample-rooms.ts,
 *   kept out of this module so production bundles never carry it), labelled
 *   "not a real home" across the image.
 */

export const PANORAMA_FIXTURES = {
  "test-room-a": { name: "Test room A", hue: 205 },
  "test-room-b": { name: "Test room B", hue: 150 },
  "test-room-c": { name: "Test room C", hue: 30 },
  "sample-living": { name: "Sample living and dining room", room: "living" },
  "sample-kitchen": { name: "Sample kitchen", room: "kitchen" },
  "sample-bedroom": { name: "Sample main bedroom", room: "bedroom" },
  "sample-guest": { name: "Sample second bedroom", room: "guest" },
  "sample-bathroom": { name: "Sample bathroom", room: "bathroom" },
} as const satisfies Record<string, { name: string } & ({ hue: number } | { room: "living" | "kitchen" | "bedroom" | "guest" | "bathroom" })>;

export type PanoramaFixture = keyof typeof PANORAMA_FIXTURES;

export const PANORAMA_FIXTURE_PATH = "/labs/panoramas";
export const PANORAMA_FIXTURE_SIZE = { width: 2048, height: 1024 } as const;

export function isPanoramaFixture(name: string): name is PanoramaFixture {
  return Object.prototype.hasOwnProperty.call(PANORAMA_FIXTURES, name);
}

/** The fixture's URL; `compact` is the 2048-wide variant served to phones. */
export function panoramaFixtureUrl(name: PanoramaFixture, compact = false): string {
  return `${PANORAMA_FIXTURE_PATH}/${name}${compact ? "-2k" : ""}.jpg`;
}

/** What a fixture shows, for its alt text. */
export function panoramaFixtureAlt(name: PanoramaFixture): string {
  const fixture = PANORAMA_FIXTURES[name];
  return "room" in fixture
    ? `${fixture.name}: a generated sample interior with plain walls, floor, doors and windows. Not a real home.`
    : `${fixture.name}: a generated 360° test grid with compass headings, not a real place.`;
}
