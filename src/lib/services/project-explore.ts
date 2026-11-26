import { prisma } from "@/lib/prisma";
import type { Project } from "@/lib/project-types";
import { exploreManifestFor, exploreMediaAssetIds } from "@/lib/explore/registry";
import { exploreBinding, resolveExplore, type ExploreExperience } from "@/lib/explore/resolve";
import { MEDIA_CDN_ORIGIN } from "@/lib/viewer/media-origin";
import { publishedPanoramaQuery, toPublishedPanoramas, type PublishedPanorama } from "@/lib/viewer/published-panoramas";

/**
 * Server-only: the floor explorer for a project page, or null.
 *
 * Null for every project without a manifest, and for every manifest the gate
 * does not release (drafts, fixtures, unverified floor heights). Panoramas are
 * looked up exactly as the project tour's are: only the ids the manifest names,
 * and only as PUBLISHED panoramas of this project. A manifest with no published
 * media never touches the database.
 */
export async function loadProjectExplore(project: Project): Promise<ExploreExperience | null> {
  const manifest = exploreManifestFor(project.slug);
  if (!manifest) return null;
  // Decided before any lookup: an unreleased manifest costs nothing.
  if (manifest.review !== "approved") return null;

  const ids = exploreMediaAssetIds(manifest);
  let published = new Map<string, PublishedPanorama>();
  if (ids.length > 0) {
    try {
      const rows = await prisma.mediaAsset.findMany(publishedPanoramaQuery(project.slug, ids));
      published = toPublishedPanoramas(rows, project.slug);
    } catch {
      // Media must never break a project page: the units simply have no tour.
      console.error(`[project-explore] could not load published panoramas for ${project.slug}`);
    }
  }
  const { experience, blockers } = resolveExplore(manifest, exploreBinding(project), { surface: "project", published, cdnOrigin: MEDIA_CDN_ORIGIN });
  if (blockers.length > 0 && process.env.NODE_ENV !== "production") console.warn(`[project-explore] ${project.slug}: ${blockers.join("; ")}`);
  return experience;
}
