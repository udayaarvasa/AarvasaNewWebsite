# TEST-TOWER: Blender build

A detailed model of the synthetic TEST-TOWER for the floor explorer's development lab (Modes 1 and 2), built from the fixture's own floor bands (`src/lib/explore/fixtures.ts`). Synthetic and lab-only: not a real building, never committed or published.

It has:
- **Podium:** travertine cladding and columns, recessed glazing with a warm-lit lobby, an entrance canopy, and a timber-decked terrace with planting, trees, sun loungers and a mosaic-lined pool in the tower's notch.
- **Residential floors:** curtain wall with precast slab edges, dark anodised mullions (deeper every third, as pilasters) and spandrels, plus travertine corner fins.
- **Balconies:** timber-decked with timber soffits and glass balustrades, most with a planter.
- **Behind the glass:** rooms rather than an empty shell — timber floors, ceilings with warm light panels, a core, partitions, and curtains drawn across some bays.
- **Roof:** a concrete deck with a timber terrace, a pergola and planters, a glass parapet, and a plant room behind bronze louvres.

Materials are generated, seamless PBR sets shared with the sample flat (`tools/sample-flat/pbr_textures.py` and `blender_pbr.py`). Planting is noise-displaced foliage clumps, not plain spheres. Material names the lab's runtime looks refer to are kept: `curtain-glass`, `balustrade-glass`, `bronze`, `pool-water`, `timber-deck`, `slab-white`, `podium-stone` and `spandrel`, plus the new `mullion-aluminium`.

The balconies stay off the north and west faces of levels 1 and 2, because the sample flat's 360° views from those floors show plain glass.

## Run

From the worktree root:

```bash
node --experimental-strip-types tools/test-tower/export-tower.mts media-pilot/.staging/test-tower/tower.json
```

```bash
../../tools/blender/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/test-tower/build_tower.py -- --tower media-pilot/.staging/test-tower/tower.json --out media-pilot/.staging/test-tower --still
```

The build takes about 5 seconds and writes these files to the gitignored `media-pilot/.staging/test-tower/`:
- `tower.glb` (about 1.8 MB, 20k triangles, one mesh per material, 512 px textures);
- `build.json`;
- with `--still`, a Cycles preview `tower-still.jpg`.

`/labs/floor-fixture/tower.glb` serves this model when it exists. It looks in `AARVASA_TEST_TOWER_DIR`, then in a `test-tower` folder beside the sample flat's staging folder. Without a build it falls back to the generated massing model.

## Alignment

The model is written in the fixture's own frame: model units are building metres minus `frame.originM`, divided by `frame.metresPerUnit`. No node carries a transform. Every floor stands exactly in its band, from the ground at 0 m to the plant room's top at 20.1 m.

Floor picking, the floor outline in Google's scene, and the model's placement there all read the same bands. Changing a band in the fixture and rebuilding moves them all together.
