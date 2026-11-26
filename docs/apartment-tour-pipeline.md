# Apartment tour pipeline: from a validated plan to a published 360° tour

How a real apartment tour is produced for the floor explorer, and what each stage must hand to the next. The viewer, the manifest format and the validation already exist; only the assets and the facts are missing for any real project.

The result is a set of **navigable room panoramas**: the visitor stands at fixed camera positions and looks around, moving between them by hotspots. It is not a freely walkable 3D interior, and the page must not describe it as one.

## 0. Inputs and gates

| Input | Needed for | Gate in code |
| --- | --- | --- |
| Level schedule or section (floor heights) | Selecting floors at all | `evidence.levels` and `evidence.elevations` = `verified` |
| Floor plan drawings with written publication clearance | Showing the plan | `evidence.plans` = `verified`; image under `public/images/<project>/plans/` |
| Unit schedule (number, floor, type) reconciled with the developer's totals | Selecting homes | `evidence.unitMapping` = `verified`; every `unitType` exists in `Project.unitTypes` |
| Dimensioned unit plan for each unit type that gets a tour | Room geometry | Recorded as the dollhouse shell's and the tour's source |
| Finishes schedule, or approval to follow the developer's renders | Materials in a rendered tour | Recorded in the tour's evidence note |
| Licensed 360° captures, or permission to render | Panoramas | `evidence.tours` = `verified`; each panorama a PUBLISHED MediaAsset |

Nothing is shown until its gate is met, and each gate opens its part on its own (`src/lib/explore/resolve.ts`).

## 1. Validated plan to structured room geometry

From the dimensioned unit plan (PDF or DWG), record per room, in metres, in the building frame used by the floor manifest (x east, z south, y up, as in `ExploreFrame`):

- the room outline as a polygon (`ExploreDollhouse.rooms[].polygonM`), with its name;
- ceiling height (one per unit, or per room where it changes);
- each door and window: wall, centre along the wall, width, sill and head heights (`RoomOpening` in `src/lib/explore/sample-room.ts` has the shape).

Rules:
- Dimensions come from the drawing's figured dimensions, never scaled off pixels. Where a dimension must be scaled, say so in the evidence note and keep the uncertainty (±).
- The unit's outline must match its plan slot on the floor plan (same polygon, converted with the plan's stated scale and rotation).
- Commit the geometry as data (JSON or TypeScript) beside the manifest, with the drawing's reference and revision.

## 2. Geometry to a 3D scene (Blender)

- Build walls by extruding the room outlines to the ceiling height; cut doors and windows at their recorded positions.
- Apply finishes from the schedule (floors, walls, joinery, sanitaryware). Keep stated finishes and illustrative furniture on separate collections: furniture is styling, finishes are facts.
- Units: metres, Z up in Blender, exported Y up for glTF.
- Keep the scene file (`.blend`) and a build script under `tools/` so any panorama can be re-rendered after a change.

## 3. Furnished model to equirectangular panoramas

- **Camera positions**: one per room, at 1.5 m eye height, at least 0.6 m from walls and furniture, from where the door to every connected room is visible. Record each position in the plan's coordinates (`planPosition`).
- **Orientation**: render every panorama with plan-up (or north) at the image centre, and record `planYawDeg: 0`. If a capture is stitched otherwise, record the yaw that faces plan-up instead; never rotate the image by eye.
- **Projection**: equirectangular, exactly 2:1.
- **Resolution**: 8192 × 4096 master; publish 6144 × 3072 (desktop) and 4096 × 2048 (phones). The viewer downsizes to the device (`maxPanoramaWidth`: 8192 desktop, 4096 touch).
- **Render**: path traced (Cycles), daylight from the real orientation if known, otherwise a neutral overcast sky, stated as such. Denoise; no lens flare, vignetting or depth of field.
- **Photographed captures** instead of renders: tripod at 1.5 m, nadir patched, levelled horizon, exposure bracketed and merged, no people or personal effects.

## 4. Optimised assets

- JPEG, quality 82–85, sRGB, progressive off; strip EXIF/GPS.
- Typical sizes: 2–4 MB at 6144 × 3072, 1–2 MB at 4096 × 2048. Reject anything that is not 2:1 (the viewer will refuse it).
- Upload through the media studio, so each panorama becomes a MediaAsset (`kind: PANORAMA`) that goes through review and is published to `m/{mediaId}/{hash}/` on the media CDN. Never place tour images in `public/`.
- Production needs a media CDN origin (`MEDIA_CDN_ORIGIN` is null in production builds today).

## 5. Tour manifest

One `ExploreTour` per apartment type (or per unit where layouts differ), in the project's floor manifest:

```ts
{
  id: "type-2br-a",
  label: "2 bedrooms + maid's room, type A",
  startSceneId: "living",
  scenes: [
    {
      id: "living",
      title: "Living and dining",
      image: { source: "published", mediaAssetId: "…" },
      planPosition: { x: 412, y: 233 },   // plan coordinates
      planYawDeg: 0,                        // panorama yaw facing plan-up
      initialView: { yawDeg: 40, pitchDeg: -5, fovDeg: 80 },
      hotspots: [
        // Aimed at the middle of the door from this camera; arriving in the
        // next room facing the way the visitor walked through its door.
        { id: "to-bedroom", label: "Bedroom", yawDeg: 63.2, pitchDeg: -7.5, type: "navigation", targetSceneId: "bedroom", arrivalYawDeg: 48.1 },
      ],
    },
  ],
}
```

Hotspot positioning:
- `yawDeg`/`pitchDeg`: the direction from this room's camera to the middle of the door at 1.1 m, computed from the geometry (`openingHeading`), not placed by eye.
- `arrivalYawDeg`: the direction from the next room's matching door to its camera (`arrivalHeading`), so the visitor arrives facing into the room.
- Every door hotspot has a matching one back.

## 6. Floor and unit binding

- Each `ExploreUnit` names its floor, its plan slot, its `unitType` and its `tourId`. Areas, prices and availability come from `Project.unitTypes` at render time, never from the manifest.
- A typical floor's units share a tour by `tourId` where the layout is the same; mirror-image units need their own panoramas or a recorded mirroring (not supported by the viewer today).

## 7. Validation before release

Automated (`npm test`):
- `validateTourAgainstPlan` (`src/lib/explore/tour-validation.ts`), shown in the development lab:
  - every camera inside the unit's plan outline;
  - every room reachable from the start;
  - every door two-way;
  - every hotspot within 60° of the bearing between the two cameras on the plan (catches rotated panoramas);
  - arrival directions present.
- The gate tests in `test/explore-resolve.test.ts`: nothing unverified reaches a project page; published panoramas only.

Manual, in the development lab (`/labs/floors`), on a desktop and a phone:
- Each hotspot sits on its door; walking through every door arrives facing into the room.
- The minimap dot for each room is where the camera stood.
- Horizons are level and the image is not mirrored (text on signage reads correctly).
- Load time per room on a phone connection.

## 8. Swapping the sample for a real tour

The development sample (TEST-TOWER flat T 101) uses exactly this format with `image: { source: "fixture", … }`. A real tour changes only the data: `source: "published"` with a MediaAsset id, real `planPosition`s, and verified evidence. No viewer, component or route changes.
