# Floor explorer: Building → Floor → Unit → 360° tour

Branch `feat/floor-unit-tour-2026-11-16`, from `origin/main` at `3f8f94a`. Not merged, not deployed.

A visitor loads a project's building model, points at a floor (or picks it from the rail), sees that floor's plan, selects a home on it, and opens the home's 360° tour or dollhouse view. The feature is reusable across projects and is **off for every project today**: HOLM Central has a draft manifest only, and the gate does not release drafts.

## What a visitor can see, and why

Everything shown comes out of one server-side gate, `resolveExplore` in `src/lib/explore/resolve.ts`. Components never read a manifest.

| Part | Shown when |
| --- | --- |
| Any floor selection | Manifest is `approved`, bound to this project and this model, and both `evidence.levels` and `evidence.elevations` are `verified` |
| A floor's plan | `evidence.plans` is `verified` and the image is a reviewed site image under `/images/` |
| A home | `evidence.unitMapping` is `verified`, it has a slot on its floor's plan, and its type exists in `Project.unitTypes` |
| A home's tour | `evidence.tours` is `verified` and its panoramas are PUBLISHED assets of this project |
| A dollhouse | The shell's own evidence is `verified` |

Anything missing becomes a stated unavailable state ("Floor plan not available", "A 360° tour of this home is not available yet"). Nothing is filled in.

`fixture` and `draft` manifests resolve only for the development lab and never in a production build. Areas and prices are read from the project's inventory at render time; a manifest holds none.

## Where things live

- `src/lib/explore/manifest.ts` — the data contract (`BuildingExploreManifest`).
- `src/lib/explore/resolve.ts` — the gate; produces `ExploreExperience`.
- `src/lib/explore/floor-geometry.ts` — ray-to-floor picking, floor meshes, model ↔ metres ↔ lat/lng transforms.
- `src/lib/explore/plan-geometry.ts`, `explore-state.ts`, `gesture.ts`, `dollhouse-geometry.ts` — plan zoom/pan, URL state, tap-vs-drag, dollhouse projection.
- `src/lib/explore/registry.ts` — manifests by project slug. `src/lib/holm-central-explore.ts` — HOLM's draft.
- `src/lib/explore/fixtures.ts` — the synthetic TEST-TOWER.
- `src/lib/services/project-explore.ts` — server loader used by the project page.
- `src/lib/viewer/playcanvas/floor-layer.ts` — the highlight layer; `ViewerEngine.setFloorLayer / pickFloor / setFloorHighlight`.
- `src/components/explore/*` — provider, floor selector, plan panel, tour wrapper with minimap, dollhouse.
- `src/app/projects/[slug]/explore-board.tsx` — third tab "Floors and homes", only when floors were released.
- `src/components/property/explore-area.tsx` — outlines the selected floor in the Google scene.
- `src/app/labs/[lab]` (`/labs/floors`) and `src/app/labs/floor-fixture/[file]` — development bench and its generated assets; 404 in production.

The floor layer is additive. It is a separate entity beside the model, drawn with depth testing and no depth writes; the model's meshes, materials and bounds are untouched. A model shown without a layer renders as before.

## Data contract

```ts
BuildingExploreManifest {
  projectId   // Project.slug
  modelId     // ProjectImmersiveMedia.mediaId the bands were authored against
  review      // "fixture" | "draft" | "approved"
  frame       // { metresPerUnit, originM }: model = (metres − originM) / metresPerUnit
  evidence    // { levels, elevations, plans, unitMapping, tours }: each { status, source, note? }
  floors[]    // { id, label, shortLabel, kind, selectable, planId?, band: { footprints[], baseM, topM } | null }
  plans[]     // { id, width, height, image, metresPerUnit | null, rotationDeg | null, slots[]: { id, polygon } }
  units[]     // { id, label, floorId, slotId, unitType, tourId?, dollhouseId? }
  tours[]     // { id, startSceneId, scenes[]: ProjectTourScene + planPosition? }
  dollhouses[]// { id, evidence, ceilingHeightM, rooms[]: { id, name, polygonM } }
}
```

Selection lives in the URL: `?floor=<floorId>&unit=<unitId>&view=tour|dollhouse`. Ids that were not released are ignored.

Each floor has its own base and top height, so floors of different heights are never split evenly. A floor with `band: null` is listed but cannot be pointed at. A non-selectable level with a band (podium, plant, roof) still hides the floors behind it from the pointer.

## Local preview

The worktree's `node_modules` is a symlink into `website/`, which Turbopack refuses, so run with webpack:

```bash
./node_modules/.bin/next dev -p 3111 --webpack
```

- `/labs/floors` — TEST-TOWER, every state end to end.
- `/labs/floors?bench=holm` — HOLM draft: floor selection on the real reconstruction, plus the list of what blocks publication. Needs the released GLB at `public/media/m/9c141ec528cce20366f05e2d/4bfcaa84b32b1293/scene.glb` (gitignored; obtain the approved file from the model CDN).
- `/labs/floors?bench=board` — TEST-TOWER inside the project page's 3D board.
- `/labs/floors?floor=level-1&unit=t-101&view=tour` — the sample-room 360° tour.
- `/labs/floors?bench=holm-map` — the HOLM draft inside the project board with the real Google scene; choosing a floor from the rail under the map outlines it on the model. Needs `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, served from an origin your development key allows.

The map scene loads only on an origin allowed by the Maps key's website restrictions.

## Enabling a real HOLM Central floor and apartment tour

In `src/lib/holm-central-explore.ts`, in this order. Each step releases its part on its own.

1. **Floors.** Obtain a section or level schedule from HOLM (or a survey) giving each floor's height above ground, and which podium level is which. Replace the estimated bands, set `evidence.elevations` to `verified` with the source, and set `review: "approved"`. If the reconstruction is rebuilt to the real heights, update `modelId`, `frame` and the map overlay's base offset together.
2. **Plans.** Record written clearance for the plan sheets in `docs/media-rights.md`. Add the cleared images under `public/images/holm-central/plans/` (never from `public/media/holm-central`), trace the unit slots, record scale and orientation if the developer supplies them, and set `evidence.plans` to `verified`.
3. **Units.** Get a per-unit schedule (number, floor, type) that reconciles with the factsheet totals. Add `units[]` and set `evidence.unitMapping` to `verified`. For per-home area, price and availability, extend the project data layer first; the manifest must not carry them.
4. **Tours.** Capture or receive licensed 360° panoramas of a show apartment, upload them through the media studio so they become PUBLISHED panorama assets of the project, reference them by `mediaAssetId`, and set `evidence.tours` to `verified`. Production has no media CDN origin yet (`MEDIA_CDN_ORIGIN` is null there), so published panoramas resolve in development only until one exists.
5. **Dollhouse (optional).** Add an `ExploreDollhouse` from a dimensioned unit plan with `verified` evidence.

## Tests

`test/explore-*.test.ts`: floor picking and occlusion, geometry-to-floor mapping for the fixture and HOLM, coordinate transforms, plan maths, URL routing, tap versus drag, gating and project/unit binding, unavailable tours, and production closure of the lab.

## Rollout and rollback

- Merging this branch changes nothing a visitor sees: no project has a released manifest.
- To release a project, approve its manifest as above. To withdraw it, set `review` back to `"draft"` or remove its entry from `EXPLORE_MANIFESTS`; the tab, the floor rail and the map outline disappear on the next build. No data migration, CDN change or environment variable is involved.
- To remove the feature entirely, revert the merge commit.

## Viewer rework (18 November 2026)

### Root causes found

- **Zoom stopped far from the building.** The orbit camera always circled the model's bounding-box centre and could get no closer than 0.6 × the bounding radius (about 41 m on HOLM). With no pan, a facade or corner could never be approached. From the side the same limit was shorter than the building's 58 m half-length, so the camera could end up inside it.
- **Model too small.** The explorer gave the model 60% of the width at 16:9.
- **Shadows invisible.** The engine's shadow bias (0.25, five times PlayCanvas's default) lifted shadows off every surface.
- **No Google scene in "Floors and homes".** By design: that view uses our own engine so floors can be picked, and Google's map cannot do that. What was missing was a way between the two views.
- **Map clicks one storey high.** Google's camera and click events report heights in a different datum from the ground-relative heights the model and outlines use. At HOLM the difference is 3.6 m (measured; see `mapScene` in `src/lib/holm-central-explore.ts`).

### What changed

- **Camera** (`src/lib/viewer/playcanvas/orbit-controls.ts`, all model viewers):
  - Pan by right-drag, Shift/Ctrl/⌘-drag, two-finger drag or Shift + arrows.
  - Wheel and pinch zoom towards the point under the pointer.
  - With the model's measured box, the camera comes within about 2% of the radius of any surface but never inside it.
  - Clip planes follow the camera.
  - Home and 0 reset the view; the context menu is suppressed for right-drag.
- **Floor focus.** Choosing a floor eases the camera onto it (`ViewerEngine.focusFloor`). Clearing returns to the opening view.
- **Explorer lighting** (explorer only; production pages unchanged): raking key light with model-sized shadows, a ground plane to receive them, neutral tone mapping.
- **Layout.**
  - Desktop: a large stage (up to 80vh) with a folding side panel.
  - Phone: the model above a bottom sheet.
  - Full screen takes the whole stage, model and panel together.
  - The floor rail sits over the model's left edge.
  - The selected floor shows its height range, marked as an estimate where it is one.
- **Google scene.**
  - Clicking the model selects the floor the click's ray enters (`pickFloorFromMapClick`), corrected by the building's measured ground datum. Without a measurement, the floor buttons are offered instead.
  - "Surroundings" in the floor panel switches views and keeps the selection.
- **360° demo.** Generated sample rooms (box interiors from the fixture flat's own room sizes, labelled "not a real home") replace the compass grids. Door hotspots are aimed by geometry, and the minimap positions match.

### Validation (browser pane, 1024 px and 375 px)

Verified:
- Wheel zoom without page scroll, and pinch zoom.
- Right-drag pan and orbit.
- Floor selection from the rail, the model and the keyboard, with camera focus.
- Elevation labels, the side panel and the phone bottom sheet.
- The Google scene with outline and click picking: 5th and 7th exactly, the 2nd within a few pixels of a floor boundary.
- Sample-room tour: hotspot navigation, minimap and back to plan.

Not verified:
- **Full screen.** The app's browser pane refuses the Fullscreen API ("Permissions check failed").
- **Physical devices.**

## Visual quality and tour preparation (18 November 2026, second pass)

- **Facade**: explorer-only runtime material looks (`presentation.materials` in the HOLM manifest) render the balustrades as clear glass and the glazing as dark, smooth and reflective, as the developer's renders show; a generated daylight environment (`src/lib/viewer/playcanvas/environment.ts`) gives the glass a sky to reflect. The GLB file, its hash and the CDN copy are unchanged; clearing the looks restores the file's own materials.
- **Sample rooms**: furnished box interiors (`src/lib/explore/sample-rooms.ts`, rendered by `sample-room.ts`) with window daylight, furniture shadows, contact shading, downlights and 2×2 antialiasing. Generic furniture, invented sizes, labelled on every wall. Lab-only: the geometry and renderer are in no production bundle.
- **Transitions**: navigation hotspots carry `arrivalYawDeg`; walking through a door opens the next room facing the way the visitor walked.
- **Rooms in the flow**: `?floor=…&unit=…&view=tour&room=…`. The home card lists its tour's rooms; moving between rooms replaces the history entry, so Back leaves the tour in one step.
- **Tour validation**: `validateTourAgainstPlan` (`src/lib/explore/tour-validation.ts`), shown in the lab and run by tests.
- **Pipeline**: `docs/apartment-tour-pipeline.md`.

## Four modes (18 November 2026, third pass)

The project board offers four modes in one bar when a floor manifest is released:

1. **Surroundings**: the reconstruction in Google's real 3D scene (existing).
2. **Building**: floors on the model (existing explorer).
3. **Apartment**: the selected home as a furnished, roofless 3D dollhouse (`src/components/explore/unit-dollhouse-3d.tsx`). Orbit and zoom it; hover a room to highlight it; tap a room to open its 360° view. Rooms are picked from the dollhouse's own outlines with the engine's floor layer. A dollhouse gets a 3D model via `ExploreDollhouse.model` (a reviewed `/models/…glb`, or a `/labs/…glb` fixture); without one the outline view is used.
4. **360° tour**: the existing tour, opened on the room chosen.

Apartment and tour follow the selected home. Where a home or the whole project has none, the mode says what it is waiting for ("Choose a home first", "Needs a verified layout", "Needs 360° captures") instead of opening empty. HOLM shows modes 1–2 live and 3–4 waiting.

The sample flat's dollhouse (`src/lib/explore/sample-flat-model.ts`, served at `/labs/floor-fixture/flat-t101.glb`) is generated from the same invented data as its panoramas and plan; it is lab-only and in no production bundle.

## Floor outline in the Google scene (18 November 2026)

In development with a Maps key, using `/labs/floors?bench=holm-map` (the HOLM draft inside the project board):

- The selected floor's outlines sit on both towers of the HOLM model, at the floor's base and top heights (8th floor at 32.7 m and 35.9 m, 6th at 26.3 m and 29.5 m), and follow the tower footprints at heading 302°.
- Changing floor moves them; hiding the reconstruction removes them; showing it again restores them; clearing the selection removes them and resets the URL.
- The first colour, a pale gold, disappeared against the cream model from the opening camera. It is now burgundy (`FLOOR_OVERLAY_STYLE` in `src/lib/maps/google-3d.ts`).

## Not verified

- Pointing at a floor directly in the Google scene is not implemented; Google's 3D map has no hover events. Floors are chosen from the rail under the map, or on the model in "Floors and homes".
- Touch was tested with touch pointer events at phone width in a desktop browser, not on a physical device.

## Reproducing the four-mode demo (checkpoint, 19 November 2026)

The demo runs on the development lab at `/labs/floors?bench=board` (Surroundings, Building, Apartment and 360° tour). Its source is in Git. Its rendered assets are not: they are generated, synthetic and large, and they stay in the gitignored `media-pilot/.staging/`.

### Inputs that live outside this repository

- **Blender 5.2.4 LTS:** `<workspace>/tools/blender/Blender.app`, checksum-verified against download.blender.org.
- **CC0 furniture and sky:** `<workspace>/research/interior-assets/`, from Poly Haven. It holds 14 models and `hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr`, with authors and sources in `ASSETS.json` and `LICENCE.md`. To rebuild it, download the same asset ids at 1k glTF from polyhaven.com.
- **Environment variables** (set in `.env.local`, which is gitignored):
  - `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, needed for Mode 1. Use a development key restricted to your local origin.
  - `AARVASA_SAMPLE_FLAT_DIR`, the absolute path to `media-pilot/.staging/sample-flat/final`. It is needed only when the dev server runs from outside the worktree.
  - `AARVASA_TEST_TOWER_DIR` is optional. By default the tower is found beside the sample-flat folder.

### Generated assets (local staging, not committed)

| Output | Location | Command (from the worktree root) | Time | Expected |
| --- | --- | --- | --- | --- |
| Sample flat scene | `media-pilot/.staging/sample-flat/scene.json` | `node --experimental-strip-types tools/sample-flat/export-scene.mts media-pilot/.staging/sample-flat/scene.json` | < 1 s | 5 rooms, 5 cameras, 62 furnishings |
| Sample flat, final | `media-pilot/.staging/sample-flat/final/` | `../../tools/blender/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/sample-flat/build_scene.py -- --scene media-pilot/.staging/sample-flat/scene.json --assets ../../research/interior-assets --out media-pilot/.staging/sample-flat/final --quality final` | ~15 min on an Apple-silicon GPU | `pano-{living,kitchen,bedroom,guest,bathroom}-4096.jpg` (0.4–0.7 MB each), `dollhouse.glb` (~8.4 MB), `sample-flat.blend`, `build-final.json` |
| Sample flat, preview | `media-pilot/.staging/sample-flat/preview/` | the same command with `--quality preview --only panos` and `--out .../preview` | ~40 s | 1024 × 512 panoramas |
| TEST-TOWER scene | `media-pilot/.staging/test-tower/tower.json` | `node --experimental-strip-types tools/test-tower/export-tower.mts media-pilot/.staging/test-tower/tower.json` | < 1 s | frame and 6 floor bands |
| TEST-TOWER model | `media-pilot/.staging/test-tower/` | `../../tools/blender/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/test-tower/build_tower.py -- --tower media-pilot/.staging/test-tower/tower.json --out media-pilot/.staging/test-tower --still` | ~5 s | `tower.glb` (~0.5 MB, ~11k triangles), `build.json`, `tower-still.jpg` |

The Cycles renders are denoised path tracing, so they are not byte-identical from run to run. The checkpoint copies have these SHA-256 checksums: `dollhouse.glb` `9d9b4d6c…f8a81`, `pano-living-4096.jpg` `c59b483b…769cc`, `tower.glb` `984269b3…407e`. The tower build is deterministic.

`media-pilot/.staging/sample-flat/final-v1/` keeps the earlier three-room build for comparison. Nothing reads it.

Without these builds, the lab falls back to generated stand-ins: a Node-rendered panorama per room, a box-model dollhouse and a massing tower. Responses say which version was served in an `X-Sample-Source: blender | generated` header.

### Not committed on purpose

- `.env.local`, which holds secrets.
- `media-pilot/.staging/`, which holds the generated assets above.
- `public/media/`, which holds unreleased HOLM media.
- `research/`, which sits in the workspace outside the repository and holds screenshots and assets.
