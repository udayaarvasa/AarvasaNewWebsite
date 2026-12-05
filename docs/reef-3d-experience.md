# The REEF collection in 3D (`/experience/reef`)

A night scene of the five REEF towers on one podium. You pick a tower and a level, then fly into a walkable show residence. It runs on the website and, from the same engine files, in the Capacitor app. It is **not public**: see "Gate" below.

## What it shows, and what it does not

| Part | What it is | Label on screen |
| --- | --- | --- |
| Towers | The five owner-approved release reconstructions (`REEF_RELEASE_MODELS`), lit for night by the engine | "Exteriors are Aarvasa reconstructions from developer references — approximate, not surveyed, not official developer models." |
| Arrangement | Staging: towers from four districts placed on one arc so they can be compared | "Collection view: … not in their real locations, orientation or surroundings." |
| City, river, podium, the view from the windows | Generated scenery, from a fixed seed | "City, river, podium and the view from the windows are generated scenery." |
| Tower facts (district, residences, completion) | `REEF_REFERENCES`, the developer's project pages as checked on 8 November 2026 | Each tower links to its project page |
| Levels | Slab bands measured on the reconstruction GLBs (see "Levels") | "Level N" is the reconstruction's level, not a developer level schedule |
| Interior | The generated two-bedroom sample flat (`tools/sample-flat/`), lit for night | A permanent banner: **"Illustrative show residence — not a real REEF unit"**, plus "REEF has not supplied floor plans or a unit schedule, so no real unit, layout, size or price is shown." |

No unit number, unit type, size or price is shown anywhere in the experience. The same illustrative residence opens from every level of every tower, and the corner caption says "show residence", never a unit.

## Flow

1. **Hero.** Orbit the towers: drag to look around, scroll or pinch to move closer. The left panel has the tower buttons and the collection stats. The top bar has Overview, Towers, Residences, Amenities and Location.
2. **Pick.** Hover over a tower and its level lights up. Click to pin it: the camera frames the tower and a callout reads "Show residence · Level N · Step inside →". The detail panel's − / + buttons step through the levels.
3. **Fly-in.** "Step inside" flies the camera to the façade at that level (2.6 s), fades, and glides into the residence. With reduced motion the flight is skipped.
4. **Walk.**
   - Desktop: drag or click to look (a click takes the pointer), WASD or the arrow keys to walk, Shift to walk faster, Esc to free the pointer, and Esc again to leave.
   - Touch: drag to look, use the joystick to walk, or tap the floor to walk there.
   - Walls and furniture block the walker.
   - Room names fade in as you enter each room.
5. **Back to the towers** returns to the hero with the same pick.

## Code

Website, in `src/lib/experience/`. The app has a verbatim copy in `src/features/experience/`.

| File | Role |
| --- | --- |
| `types.ts` | Shared types, `MODEL_SCALE` (1 model unit ≈ 10 m) |
| `levels.ts` | Level ↔ height, ray–box picking (pure, tested) |
| `walkmap.ts` | Collision grid: `isFree`, sliding `move`, `nearestFree` (pure, tested) |
| `rooms.ts` | Which room a point is in, for the captions (pure, tested) |
| `night-scene.ts` | Sky, generated city and river, podium, level band, lit-window shader |
| `engine.ts` | PlayCanvas app: towers, orbit camera, picking, flight, interior walk |
| `ReefExperienceView.tsx` | React UI around the engine; framework-neutral (navigation comes in as props) |
| `reef-experience.css` | All `rx-*` styles; bottom-sheet layout at ≤ 820 px |
| `reef-scene.ts` | The staged collection: placements, measured levels, facts from `REEF_REFERENCES`, the notices |
| `flag.ts` | The production gate and the residence asset origin |

- **Website route:** `src/app/experience/[collection]/page.tsx`, with `src/components/experience/reef-experience-client.tsx`.
- **Tests:** `test/reef-experience.test.ts`.

When changing an engine file, copy it to the app unchanged. The pure files are imported with explicit `.ts` extensions, which both projects allow.

## Gate

- **Website.** `reefExperienceEnabled()`: on in development; in a production build only when built with `AARVASA_REEF_EXPERIENCE=1`. When off, the page has no static params and `dynamicParams = false`, so `/experience/reef` is a real 404. The page is `noindex` either way, and nothing on the public site links to it.
- **App.** The route and the entry button on REEF project pages exist only when the app is built with `VITE_REEF_EXPERIENCE=1`.
- **Camera AR** stays off. This is a 3D scene in the page, not AR.

## Assets

- **Towers.** The release GLBs, the same files the project pages use (3–4 MB each, sha256 in `REEF_RELEASE_MODELS`). Production loads them from the production model CDN. In development, `tools/experience/stage-assets.mts` copies them into the gitignored `public/media/`.
- **Residence.** `residence.json` plus `residence-full.glb` (about 7 MB) or `residence-lite.glb` (about 3.6 MB), built by `tools/sample-flat/export_walkable.py` (see `tools/sample-flat/README.md`, "Walkable night export").
  - In development they are staged into `public/media/experience/residence/`.
  - In production they come from `AARVASA_REEF_RESIDENCE_ORIGIN`. **There is none yet:** hosting them needs the owner's approval, and until then a production preview shows the towers but reports that the residence cannot load.
  - The engine refuses a `residence.json` that is not marked `synthetic: true` with a label.

## Levels

For each tower, the horizontal slab bands of its reconstruction were measured: the ground, the first residential slab above the podium, the band spacing and the band count. These numbers are in `reef-scene.ts` (`STAGED`). A level is therefore one band of the reconstruction. It agrees with the developer's published storey count only as far as the reconstruction does, and the UI never presents it as a developer level number for a sale.

## Performance

- The engine (PlayCanvas plus the scene code) is loaded only when the page opens, through a dynamic import. The residence GLB is fetched when a level is pinned, not before.
- **Lite mode** is chosen automatically on phones and on devices reporting ≤ 4 GB memory, and can be switched in the footer. It uses:
  - a pixel ratio capped at 1.25;
  - no bloom or MSAA post-processing;
  - a smaller city;
  - the 2048 px lightmap residence with lighter furniture (about 3.6 MB rather than 7 MB).
- **Interior lighting** is a Cycles lightmap baked into the walls, floors and ceilings, drawn unlit. The lamps' light on the furniture uses about 20 small omni lights without shadows.

## Replacing the illustrative residence with real floor plans

The engine does not care where the residence comes from: it needs a GLB and a `residence.json`, with rooms, spawn, walkmap and lights. A real unit replaces the sample through the same pipeline as the 360° tours (`docs/apartment-tour-pipeline.md`). Its gates must be met first:

1. **Developer inputs.**
   - The level schedule, the dimensioned unit plans and the unit schedule (number, floor, type) reconciled with the published totals.
   - Written clearance to publish the plans.
   - A finishes schedule, or approval to follow the developer's renders.
   - `docs/reef-developer-request.md` lists what has been asked for.
2. **Geometry.**
   - Record each unit type's rooms, doors, windows and ceiling heights from the figured dimensions, as the canonical scene JSON that `tools/sample-flat/build_scene.py` already reads.
   - Furniture stays styling and is labelled as such. Finishes are facts only when they come from the schedule.
3. **Build.**
   - Run `build_scene.py` on that scene, then `export_walkable.py`.
   - The exporter makes the walkmap, the room captions, the lightmap and the lite variant from any such scene.
   - Change two things for a real unit:
     - `"synthetic": false`;
     - the label: the unit type and its source, for example "REEF 996 · Type 2B · from the developer's plan rev. C".
4. **Mapping.**
   - Add the unit-type ↔ level mapping, from the unit schedule, to `reef-scene.ts`.
   - Make `stepInside` choose the residence for the picked tower and level.
   - Levels with no verified unit type keep the illustrative residence and its label. Picking such a level must never show a real unit type.
5. **Engine and copy.**
   - Today the engine accepts only `synthetic: true` (`engine.ts`, the metadata check). Widen that check only together with step 4, and keep the label permanently on screen.
   - Replace `RESIDENCE_NOTICE`, and update the honesty test in `test/reef-experience.test.ts` with it.
6. **Hosting.** The real residence files are served from the approved origin (`AARVASA_REEF_RESIDENCE_ORIGIN`) once the owner approves that origin.

Until those inputs exist, the residence stays illustrative and is labelled that way.
