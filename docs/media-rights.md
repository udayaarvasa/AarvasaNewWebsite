# Media rights register

What Aarvasa may publish, and on what basis. A missing entry means "not cleared".

## REEF developer images and renders

| Field | Record |
| --- | --- |
| Status | Cleared for use, on the owner's confirmation |
| Date | 30 October 2026 |
| Basis | The Aarvasa project owner confirmed in the working session: first that REEF had agreed to the images being restored, then "all the reef properties have been cleared u can add the images for them too" |
| Projects | REEF 996, 997, 998, 999 and 1000 |
| Scope | Images and renders only |
| Enforced in | `IMAGERY_PERMISSION`, `src/lib/projects.ts` |
| Not on file | The written permission itself. The confirmation names no person at REEF, no date of REEF's agreement and no document reference, so none is recorded here |

**Action:** file REEF's written permission (who agreed, when, and what it covers)
and put its reference in this table and in `IMAGERY_PERMISSION`.

## HOLM Central developer renders, floor plans and films

| Field | Record |
| --- | --- |
| Status | Published on the owner's instruction |
| Date | 12 December 2026 |
| Basis | The Aarvasa project owner asked in the working session for HOLM pictures to be added from the assets they had supplied: "add some pictures for holm i sent u the assets one right take the photos and videos from there" |
| Project | HOLM Central (`holm-central-jumeirah-garden-city`) |
| Scope | Ten marketing renders, the three-sheet developer floor plan, a 30-second excerpt of the developer project film and the 16-second podium film |
| Source | HOLM Developments' project page gallery and asset library, as supplied on 16 November 2026 |
| Where | `public/images/holm-central`, `public/videos/holm-central`, `src/lib/holm-central-imagery.ts` |
| Not on file | Written permission from HOLM Developments. The instruction names no person at HOLM and no document reference |

**Action:** file HOLM's written permission (who agreed, when, and what it covers)
and record it here.

## Not covered by that confirmation

- **360° tours.** Rights remain `UNCONFIRMED` in `src/lib/panorama-sources.ts`.
  Do not publish, embed or link them without separate authorisation.
- **Films.** REEF films remain unpublished (`src/lib/immersive-tours.ts`).
- **3D models** are Aarvasa's own reconstructions, governed separately by
  `PUBLIC_MODEL_APPROVALS`.

## Other media

| Asset | Status |
| --- | --- |
| Partner logos (`public/images/partners`) | Unconfirmed: owner to confirm each relationship |
| Aaradhyam layout plan | Supplied developer drawing; written confirmation not on file |
| Unsplash photographs (About page) | Unsplash License |

Earlier copies of withdrawn or restored media remain in Git history; this
repository is public.

## Aaradhyam imagery — 10 November 2026

The owner requested online sourcing and addition of Pearl and Prime images.
Prime's project brochure renders are labelled as renders. No separate written
developer permission was supplied in this session. Pearl's photographs show
Bhopal city context under CC BY-SA 4.0, with public credits, source links,
license links and crop notices. They do not depict the project site. See
`docs/aaradhyam-imagery.md` for the source register and review decisions.
