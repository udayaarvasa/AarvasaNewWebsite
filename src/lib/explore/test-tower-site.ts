/**
 * The synthetic TEST-TOWER's stand-in site and presentation, shared by the
 * development lab (/labs/floors?bench=board) and the staging-only review route
 * (src/app/review/four-modes/page.review.tsx). Both label the tower as
 * synthetic and the site as arbitrary; nothing here describes a real project.
 */

/**
 * Where the synthetic TEST-TOWER stands in Google's 3D scene, in the lab and the review route only:
 * an open, unbuilt plot chosen so the invented tower overlaps no real building.
 * Nothing about the site is claimed. `mapScene.groundAltitudeM` is the ground
 * at the anchor in the camera's datum, read from a map click on the plot.
 */
export const TEST_TOWER_SITE = {
  anchor: { lat: 25.05919, lng: 55.20784 },
  headingDeg: 0,
  mapScene: { groundAltitudeM: 6.8, source: "Lab test site: read from a Google 3D map click on the plot, 19 November 2026." },
} as const;

export const TEST_TOWER_PRESENTATION = {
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
