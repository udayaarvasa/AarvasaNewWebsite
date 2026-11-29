import { projects } from "@/lib/projects";

/** True when the slug names a project in the public catalogue (the listings live there, not in Property). */
export function isCatalogueProject(slug: string): boolean {
  return projects.some((p) => p.slug === slug);
}
