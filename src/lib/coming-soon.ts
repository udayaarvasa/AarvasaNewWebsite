export interface CoverageProjectInput {
  slug: string;
  city: string;
  country: string;
  published: boolean;
}

export interface CoverageArea {
  city: string;
  country: string;
  activeProjects: number;
  projectSlugs: string[];
  status: "active" | "coming-soon";
}

export const VERIFIED_COVERAGE_FALLBACK: readonly CoverageArea[] = [
  {
    city: "Bhopal",
    country: "India",
    activeProjects: 2,
    projectSlugs: ["aaradhyam-pearl-badwai-bhopal", "aaradhyam-prime-jatkhedi-bhopal"],
    status: "active",
  },
  {
    city: "Dubai",
    country: "UAE",
    activeProjects: 6,
    projectSlugs: [
      "reef-996-dubai-production-city",
      "reef-997-dubai-islands",
      "reef-998-dlrc",
      "reef-999-al-furjan",
      "reef-1000-dlrc",
      "holm-central-jumeirah-garden-city",
    ],
    status: "active",
  },
];

/**
 * Derives geographic coverage strictly from verified published projects.
 * Never invents upcoming projects or unannounced launch dates (AAR-024).
 */
export function getVerifiedCoverageAreas(projectList?: readonly CoverageProjectInput[]): CoverageArea[] {
  if (!projectList) return [...VERIFIED_COVERAGE_FALLBACK];
  const byCity = new Map<string, CoverageArea>();
  for (const p of projectList) {
    if (!p.published) continue;
    const key = `${p.city.toLowerCase()}|${p.country.toLowerCase()}`;
    const existing = byCity.get(key);
    if (existing) {
      existing.activeProjects += 1;
      existing.projectSlugs.push(p.slug);
    } else {
      byCity.set(key, {
        city: p.city,
        country: p.country,
        activeProjects: 1,
        projectSlugs: [p.slug],
        status: "active",
      });
    }
  }
  return Array.from(byCity.values());
}

export function resolveAreaStatus(
  cityInput: string,
  projectList?: readonly CoverageProjectInput[],
): {
  city: string;
  covered: boolean;
  activeProjects: number;
  headline: string;
  detail: string;
} {
  const clean = cityInput.trim();
  const normalized = clean.toLowerCase();
  const areas = getVerifiedCoverageAreas(projectList);
  const match = areas.find((a) => a.city.toLowerCase() === normalized);
  if (match) {
    return {
      city: match.city,
      covered: true,
      activeProjects: match.activeProjects,
      headline: `${match.activeProjects} verified development${match.activeProjects === 1 ? "" : "s"} in ${match.city}`,
      detail: `Browse developer-filed specifications and immersive 3D models in ${match.city}.`,
    };
  }
  return {
    city: clean || "your area",
    covered: false,
    activeProjects: 0,
    headline: `Coming soon to ${clean || "your area"}`,
    detail: `Aarvasa currently publishes verified developments in ${areas.map((a) => a.city).join(" and ")}.`,
  };
}
