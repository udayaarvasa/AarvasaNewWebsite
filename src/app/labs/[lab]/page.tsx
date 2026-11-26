import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FIXTURE_MANIFEST, FIXTURE_MODEL_URL, FIXTURE_PROJECT } from "@/lib/explore/fixtures";
import type { BuildingExploreManifest } from "@/lib/explore/manifest";
import { exploreManifestFor } from "@/lib/explore/registry";
import { exploreBinding, resolveExplore, type ExploreProjectBinding } from "@/lib/explore/resolve";
import { validateTourAgainstPlan } from "@/lib/explore/tour-validation";
import { getProject } from "@/lib/projects";
import { projectViewerConfig } from "@/lib/viewer/project-media";
import { PUBLIC_MODEL_ORIGIN } from "@/lib/viewer/media-origin";
import { exploreAreaMode, MODEL_OVERLAY_PLACEMENT } from "@/lib/maps/google-3d";
import { ExploreArea } from "@/components/property/explore-area";
import { FloorsLab, type FloorsBench } from "./floors-lab";
import { ViewerLab } from "./viewer-lab";

/**
 * Development-only test benches, served at /labs/<name>. Not linked from anywhere.
 *
 * Production exclusion happens at the routing layer: no params are generated in
 * production and `dynamicParams = false` rejects everything else, so /labs/*
 * returns a real 404 without rendering. A notFound() inside the page is not
 * enough on its own here: the root loading.tsx streams a 200 response before
 * the page runs, which turned it into a soft 404.
 */
const LABS = process.env.NODE_ENV === "production" ? [] : ["viewer", "floors"];

export const dynamicParams = false;

export function generateStaticParams() {
  return LABS.map((lab) => ({ lab }));
}

export const metadata: Metadata = {
  title: "Labs | Aarvasa",
  robots: { index: false, follow: false, nocache: true },
};

const HOLM_SLUG = "holm-central-jumeirah-garden-city";

/**
 * Where the synthetic TEST-TOWER stands in Google's 3D scene, in this lab only:
 * an open, unbuilt plot chosen so the invented tower overlaps no real building.
 * Nothing about the site is claimed. `mapScene.groundAltitudeM` is the ground
 * at the anchor in the camera's datum, read from a map click on the plot.
 */
const TEST_TOWER_SITE = {
  anchor: { lat: 25.05919, lng: 55.20784 },
  headingDeg: 0,
  mapScene: { groundAltitudeM: 6.8, source: "Lab test site: read from a Google 3D map click on the plot, 19 November 2026." },
} as const;

const TEST_TOWER_PRESENTATION = {
  materials: [
    // Balcony glass railings: clear architectural glass with sharp reflections
    { material: "balustrade-glass", opacity: 0.28, roughness: 0.04, metalness: 0 },
    // Architectural curtain glazing: dark reflective modern facade glass
    { material: "curtain-glass", opacity: 0.42, roughness: 0.05, metalness: 0.45 },
    // Metallic bronze trim, balcony rails and plant-room louvres
    { material: "bronze", roughness: 0.3, metalness: 0.85 },
    // Dark anodised aluminium mullions and pergola posts
    { material: "mullion-aluminium", roughness: 0.32, metalness: 0.8 },
    // Translucent reflective pool water
    { material: "pool-water", opacity: 0.65, roughness: 0.02, metalness: 0.15 },
    // Natural timber pool deck
    { material: "timber-deck", roughness: 0.65, metalness: 0 },
    // Light precast-concrete slab edges: matt, not glossy
    { material: "slab-white", roughness: 0.62, metalness: 0 },
    // Honed podium stone
    { material: "podium-stone", roughness: 0.55, metalness: 0 },
    // Architectural spandrel panels
    { material: "spandrel", roughness: 0.18, metalness: 0.4 },
  ],
  source: "PBR presentation material looks for synthetic TEST-TOWER model.",
} as const;

/** One bench: the manifest resolved for the lab, and what the project page would do with it. */
function bench(
  key: FloorsBench["key"],
  title: string,
  summary: string,
  manifest: BuildingExploreManifest,
  binding: ExploreProjectBinding,
  model: FloorsBench["model"],
): FloorsBench {
  const lab = resolveExplore(manifest, binding, { surface: "lab" });
  const page = resolveExplore(manifest, binding, { surface: "project" });
  const e = manifest.evidence;
  // Each tour checked against the plan of the first home that uses it.
  const tourChecks = manifest.tours.flatMap((tour) => {
    const unit = manifest.units.find((u) => u.tourId === tour.id);
    const floor = unit ? manifest.floors.find((f) => f.id === unit.floorId) : undefined;
    const plan = floor?.planId ? manifest.plans.find((p) => p.id === floor.planId) ?? null : null;
    const issues = validateTourAgainstPlan(tour, plan, unit?.slotId ?? null);
    return issues.length === 0
      ? [`${tour.id}: every room reachable, doors two-way, cameras inside the home, hotspots agree with the plan`]
      : issues.map((issue) => `${tour.id}${issue.sceneId ? ` / ${issue.sceneId}` : ""}: ${issue.level} — ${issue.message}`);
  });
  return {
    tourChecks,
    key,
    title,
    summary,
    experience: lab.experience,
    model,
    blockers: lab.blockers,
    projectPage: page.experience ? [] : page.blockers,
    unresolved: [...(manifest.unresolved ?? [])],
    evidence: (
      [
        ["Levels", e.levels],
        ["Floor heights", e.elevations],
        ["Floor plans", e.plans],
        ["Unit mapping", e.unitMapping],
        ["360° tours", e.tours],
      ] as const
    ).map(([fact, evidence]) => ({ fact, status: evidence.status, source: evidence.source, note: evidence.note })),
  };
}

export default async function LabPage({
  params,
  searchParams,
}: {
  params: Promise<{ lab: string }>;
  searchParams: Promise<{ load?: string; bench?: string }>;
}) {
  // Defence in depth: never render a lab in a production build.
  if (process.env.NODE_ENV === "production") notFound();

  const { lab } = await params;
  const { load, bench: rawBench } = await searchParams;
  const benchKey = rawBench || "board";

  if (lab === "floors") {
    const benches = [
      { key: "fixture", title: "TEST-TOWER (synthetic)" },
      { key: "holm", title: "HOLM Central (draft)" },
      { key: "board", title: "TEST-TOWER in the project board" },
      { key: "holm-map", title: "HOLM Central draft in the map scene" },
    ];
    if (benchKey === "holm-map") {
      /* The HOLM draft inside the project page's own board, with the real map
         scene: the one place the selected-floor outline in Google's scene can
         be checked, since the project page never shows a draft. Needs the
         Maps browser key, on an origin its website restrictions allow. */
      const project = getProject(HOLM_SLUG);
      const manifest = exploreManifestFor(HOLM_SLUG);
      const media = project?.immersive;
      if (!project || !manifest || !media?.mapOverlay) notFound();
      const viewer = projectViewerConfig(project);
      const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? null;
      const area = exploreAreaMode({ coordinates: project.coordinates, apiKey });
      const mapModel = { url: `${PUBLIC_MODEL_ORIGIN}/${media.storageKey}/${media.entryFile}`, ...media.mapOverlay };
      const resolved = bench(
        "holm-map",
        "HOLM Central draft in the map scene",
        "The draft floors in the project board, with Google’s 3D scene and the reconstruction standing in it. Choose a floor from the rail under the map: it is outlined on the model, at the draft’s estimated heights.",
        manifest,
        exploreBinding(project),
        viewer ? { label: viewer.label, source: viewer.source, poster: viewer.poster ?? undefined } : null,
      );
      return (
        <FloorsLab
          benches={benches}
          bench={{
            ...resolved,
            layout: "board",
            board: {
              projectName: project.name,
              placement: area.kind === "unavailable" ? null : { anchor: mapModel.coordinates ?? area.center, headingDeg: mapModel.headingDegrees ?? MODEL_OVERLAY_PLACEMENT.orientation.heading },
              surroundings: (
                <ExploreArea
                  name={project.name}
                  location={`${project.location}, ${project.city}`}
                  coordinates={area.kind === "unavailable" ? null : area.center}
                  apiKey={apiKey}
                  approximate
                  locationNote="Developer-published location pin. Model alignment and footprint are approximate."
                  modelOverlay={mapModel}
                  autoOpen
                />
              ),
              model: <p className="px-6 py-16 text-center text-sm text-muted-foreground">Model only: see the HOLM Central (draft) bench.</p>,
            },
          }}
        />
      );
    }
    if (benchKey === "holm") {
      const project = getProject(HOLM_SLUG);
      const manifest = exploreManifestFor(HOLM_SLUG);
      if (!project || !manifest) notFound();
      const viewer = projectViewerConfig(project);
      return (
        <FloorsLab
          benches={benches}
          bench={bench(
            "holm",
            "HOLM Central (draft)",
            "Floor selection on Aarvasa’s exterior study. The level structure is the developer’s; the floor heights are the study’s own assumptions, which is why this is a draft and is not on the project page. In development the model is read from the gitignored public/media directory.",
            manifest,
            exploreBinding(project),
            viewer ? { label: viewer.label, source: viewer.source, poster: viewer.poster ?? undefined } : null,
          )}
        />
      );
    }
    const fixtureModel = { label: "TEST-TOWER, a synthetic building", source: { kind: "model" as const, url: FIXTURE_MODEL_URL, initialView: { yawDeg: 35, pitchDeg: 18, distanceFactor: 2.4 } } };
    if (benchKey === "board") {
      /* All four modes in the project page's board. TEST-TOWER is invented, so
         it has no address: in this lab it stands on an arbitrary test site in
         Google's scene (TEST_TOWER_SITE), labelled as such, to exercise
         Surroundings, the floor outline and picking on the map. Needs the Maps
         browser key, on an origin its website restrictions allow. */
      const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? null;
      const area = exploreAreaMode({ coordinates: TEST_TOWER_SITE.anchor, apiKey });
      // The generated tower is centred on its bounds at 1:10, so its base is originM[1] below its origin.
      const overlay = { url: FIXTURE_MODEL_URL, baseOffsetMetres: FIXTURE_MANIFEST.frame.originM[1], headingDegrees: TEST_TOWER_SITE.headingDeg, openingRangeM: 150 };
      const manifest: BuildingExploreManifest = { ...FIXTURE_MANIFEST, mapScene: TEST_TOWER_SITE.mapScene, presentation: TEST_TOWER_PRESENTATION };
      return (
        <FloorsLab
          benches={benches}
          bench={{
            ...bench(
              "board",
              "TEST-TOWER in the project board",
              "The same synthetic building inside the project page’s 3D board, as a project with a released floor manifest would show it: surroundings, building, apartment and 360° tour. In this lab the invented tower stands on an arbitrary test site in Google’s 3D scene; it is not a real building or a real plot.",
              manifest,
              FIXTURE_PROJECT,
              fixtureModel,
            ),
            layout: "board",
            board: {
              projectName: "TEST-TOWER",
              placement: area.kind === "unavailable" ? null : { anchor: TEST_TOWER_SITE.anchor, headingDeg: TEST_TOWER_SITE.headingDeg },
              surroundings: (
                <ExploreArea
                  name="TEST-TOWER"
                  location="Arbitrary test site"
                  coordinates={area.kind === "unavailable" ? null : area.center}
                  apiKey={apiKey}
                  approximate
                  locationNote="Synthetic test building on an arbitrary site, for development only. Nothing is planned or built here."
                  modelOverlay={overlay}
                  modelOverlayText={{ label: "TEST-TOWER, synthetic", note: "Generated test building · arbitrary site · not a real project" }}
                  autoOpen
                />
              ),
              model: <p className="px-6 py-16 text-center text-sm text-muted-foreground">The model-only viewer stands here on a project page.</p>,
            },
          }}
        />
      );
    }
    return (
      <FloorsLab
        benches={benches}
        bench={bench(
          "fixture",
          "TEST-TOWER (synthetic)",
          "An invented building that exercises every state: unequal floor heights, a concave footprint, levels that cannot be explored, a floor with no plan, a plan with no drawing, homes with and without a tour, and a dollhouse shell.",
          { ...FIXTURE_MANIFEST, presentation: TEST_TOWER_PRESENTATION },
          FIXTURE_PROJECT,
          fixtureModel,
        )}
      />
    );
  }

  if (lab !== "viewer") notFound();

  // ?load=interaction starts in click-to-load mode, to confirm the engine is
  // not downloaded until asked for.
  return <ViewerLab initialLoadOn={load === "interaction" ? "interaction" : "visible"} />;
}
