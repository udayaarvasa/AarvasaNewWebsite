# Sample flat T 101: Blender build

Renders the synthetic sample apartment's 360° panoramas and exports its 3D dollhouse from **one** scene, so every view of the flat shows the same rooms, doors, windows and furniture. Synthetic and lab-only: the room sizes are invented, nothing here depicts a real home, and the outputs are never committed or published.

## Pieces

| File | Role |
| --- | --- |
| `src/lib/explore/sample-flat-scene.ts` | The canonical scene: rooms and IDs (from the fixture's dollhouse shell), doors and windows and camera positions (from `sample-rooms.ts`), and the furnishing layout |
| `tools/sample-flat/export-scene.mts` | Writes that scene to JSON for Blender |
| `tools/sample-flat/build_scene.py` | Builds the scene in Blender, renders one equirectangular panorama per tour room, exports the dollhouse GLB, and saves the `.blend` |
| `src/lib/explore/sample-flat-render.ts` | Lets the development lab find the outputs |
| `research/interior-assets/` (workspace, outside the repo) | CC0 furniture from Poly Haven, with `ASSETS.json` and `LICENCE.md` |
| `tools/blender/Blender.app` (workspace, outside the repo) | Blender 5.2.4 LTS, checksum-verified against download.blender.org |

## Run

From the worktree root:

```bash
node --experimental-strip-types tools/sample-flat/export-scene.mts media-pilot/.staging/sample-flat/scene.json
```

```bash
../../tools/blender/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/sample-flat/build_scene.py -- --scene media-pilot/.staging/sample-flat/scene.json --assets ../../research/interior-assets --out media-pilot/.staging/sample-flat/final --quality final
```

- `--quality preview`: 1024 × 512 panoramas at 48 samples (about 10 s a room on an Apple-silicon GPU), for checking a layout change.
- `--quality final`: 4096 × 2048 at up to 256 samples with denoising.
- `--only panos|glb` and `--cameras living,kitchen` limit the run.

Outputs, in the gitignored `media-pilot/.staging/sample-flat/final/`: `pano-<room>-4096.jpg`, `dollhouse.glb`, `sample-flat.blend` and `build-final.json` (timings and sizes). Point the dev server at them with `AARVASA_SAMPLE_FLAT_DIR` in `.env.local`, or run the server from the worktree root. The lab routes add the "generated sample · not a real home" labels to every panorama, serve a 2048-wide copy to phones, and fall back to the generated preview flat when there is no build.

## What the build does

- **The flat**: two bedrooms, 97.5 m² — an open living and dining room with full-height glazing to the north, an open kitchen with an island, a main bedroom, a second bedroom and a stone-clad bathroom. Five rooms, five 360° cameras.
- **Frame**: scene metres are x east, y up, z south; Blender is x east, y north, z up. Each 360° camera looks north with east to its right, so the image centre is yaw 0, as the viewer and the hotspots expect.
- **Architecture**: walls along each room outline, with collinear walls merged first (coincident walls render black), cut around every door and window; window frames and glass; door casings; dark caps on the wall tops for the dollhouse's cut-section look. For the panoramas only: a ceiling with downlights, and a lit cove round a raised ceiling in the living room and both bedrooms.
- **Materials**: generated, seamless PBR sets (`pbr_textures.py`, numpy inside Blender): albedo, roughness and normal maps for oak planks, wood veneer, Carrara-like marble and stone tiles, upholstery weave, linen, wool, plaster, quartz, brushed metal and leather. Most are neutral detail maps multiplied by each material's colour (exported as `baseColorFactor`), so one image serves every fabric or every veneer. `blender_pbr.py` wires them as plain glTF-compatible materials and gives every built mesh world-scale box-projected UVs, so a texture repeats at its real size whatever the piece. Nothing is downloaded or copied for them.
- **Furniture**: CC0 assets at their real-world size (`research/interior-assets/ASSETS.json`), standing on the floor at their footprint centre and turned to the scene's yaw; the sectional sofa, media wall, kitchen run, island, stools, pendants, beds, wardrobes, desk, lamps, bath, vanity, WC and curtains are modelled parametrically to the sizes in the scene. The artwork is generated here (soft abstract shapes), not copied.
- **The view**: a generated city of curtain-wall towers round a park with trees and a pond, and a landscaped podium with a pool at the foot of the building — boxes, spheres and a fixed random seed, no real place and no photograph. Panoramas only.
- **Light**: Poly Haven's partly-cloudy sky (CC0), with glass that lets shadow rays through so daylight reaches the rooms; warm downlights, cove strips, pendants and lamps. Cycles on the GPU (Metal), AgX view transform, denoised.
- **Dollhouse GLB**: the same scene without its ceiling, coves, lights or city, with see-through glass the web viewer can draw.
  - **Baked ambient occlusion:** floors, walls and wall caps are joined into one `architecture` mesh with lightmap UVs (`AO`). Their ambient occlusion is baked in Cycles with the room open to the sky, so corners darken and every piece of furniture leaves a contact shadow on the floor. The bake is exported as the glTF `occlusionTexture` (texCoord 1, 1024 px), and the web viewer lets it darken direct light too (`occludeDirect`).
  - **Web budget:** heavy CC0 assets are decimated to about 6,000 triangles and heavy modelled pieces to about 1,500. Fine detail maps are 256 px; wood, stone and floors 512 px.
  - **Packing:** identical buffer data is shared by `compact_glb.py`.

## Replacing the sample with a real apartment

Same pipeline, real inputs: a canonical scene built from a dimensioned unit plan (rooms, doors, windows, ceiling heights) and a finishes schedule, and licensed furniture. See `docs/apartment-tour-pipeline.md`. The viewer, tour manifest and hotspot aiming do not change.

## Walkable night export (the REEF 3D experience)

`export_walkable.py` turns the final `sample-flat.blend` into the walkable show residence of `/experience/reef` (`docs/reef-3d-experience.md`):

```bash
../../tools/blender/Blender.app/Contents/MacOS/Blender --background media-pilot/.staging/sample-flat/final/sample-flat.blend --python tools/sample-flat/export_walkable.py -- --scene media-pilot/.staging/sample-flat/scene.json --out media-pilot/.staging/residence --variant full
```

Run it again with `--variant lite`, then stage both with `node --experimental-strip-types tools/experience/stage-assets.mts`.

**What it does:**

- **Night.** Drops the generated city and the cameras, and gives the world a dark night sky. It dims the cove strips and adds one soft warm fill light per room.
- **Walkmap.** Slices walls and furniture at 0.2, 0.5, 0.9 and 1.4 m, rasterises the slices into 5 cm cells, grows them by the walker's 0.2 m radius, and flood-fills from the arrival point. The run fails if any room has less than 1 m² to walk in.
- **Lightmap.**
  - Joins walls, floors and ceilings into one shell. Closed meshes get their faces pointed outward first, because a bake has no camera to flip back faces.
  - Bakes Cycles COMBINED lighting onto a new `Lightmap` UV set, then auto-exposes it on the mid-tones with a soft shoulder.
  - Stores it as an sRGB JPEG: 4096 px for full, 2048 px for lite.
  - The engine draws it unlit, as material `baked-shell`.
- **Budget.** Decimates furniture to 8,000 / 2,000 triangles (full) or 2,500 / 800 (lite), and caps textures at 512 or 256 px.
- **Metadata.** Writes `residence.json`:
  - `synthetic: true` and the label "Illustrative show residence — not a real REEF unit";
  - rooms and an entrance zone for the captions, the spawn point, the lamp positions, the walkmap;
  - each GLB's size and sha256.

**Options:**

- `--preview out.png`: renders a still from the arrival point instead of exporting, for tuning the light.
- `--fill`: the fill-light strength in W/m².
- `--skip-bake`: exports without a lightmap.
