/**
 * The REEF 3D experience is not public. Development serves it at
 * /experience/reef; production serves it only while the running task has
 * AARVASA_REEF_EXPERIENCE=1, and otherwise the route is a 404.
 *
 * Read this at request time only: the experience page and every entry link
 * (components/experience/reef-entry-link.tsx) call `connection()` first, so
 * enabling or withdrawing the experience is a task-definition change, never a
 * rebuild. A prerendered caller would freeze the value its build saw.
 */
type Env = Readonly<Record<string, string | undefined>>;

export function reefExperienceEnabled(env: Env = process.env): boolean {
  return env.NODE_ENV !== "production" || env.AARVASA_REEF_EXPERIENCE === "1";
}

/**
 * Where the illustrative residence (residence.json and its GLBs) is served from.
 * Development: the gitignored public/media copy (tools/experience/stage-assets.mts).
 * Production: only an explicitly configured origin; there is none until the owner
 * approves hosting it, and then the step-inside reports that it cannot load.
 */
export function residenceBase(env: Env = process.env): string | null {
  const configured = env.AARVASA_REEF_RESIDENCE_ORIGIN?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return env.NODE_ENV === "production" ? null : "/media/experience/residence";
}
