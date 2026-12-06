import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { connection } from "next/server";
import { reefExperienceEnabled } from "@/lib/experience/flag";

/**
 * Every entry point into /experience/reef goes through this component.
 *
 * The REEF flag is a task-definition setting (AARVASA_REEF_EXPERIENCE), read when
 * the request is served, never when the page is built: `connection()` opts the
 * rendering page out of build-time prerendering, so turning the flag on or off on
 * the running service shows or hides every entry link with no rebuild. Without
 * it a prerendered page (such as /reef) kept whatever the build saw.
 *
 * The link is shown to signed-out visitors too: the experience itself sends them
 * to sign in and back (callbackUrl=/experience/reef).
 */
export async function ReefEntryLink({ variant }: { variant: "collection" | "project" }) {
  await connection();
  if (!reefExperienceEnabled()) return null;
  if (variant === "collection") {
    return (
      <div className="mt-[var(--s-6)]" data-reef-entry="collection">
        <Link
          href="/experience/reef"
          className="inline-flex items-center gap-2 rounded-full border border-gold/60 bg-[rgba(80,8,14,0.55)] px-5 py-3 text-sm text-stage-ink transition-colors hover:bg-[rgba(80,8,14,0.8)]"
        >
          Open the REEF 3D collection <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <p className="mt-2 max-w-[52ch] text-xs text-stage-muted">
          Owner preview: staged towers, approximate reconstructions and an illustrative show residence.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-[var(--s-6)] border-t border-rule pt-[var(--s-5)]" data-reef-entry="project">
      <Link href="/experience/reef" className="underline decoration-rule underline-offset-4 hover:text-ink">
        Open the REEF collection in 3D ↗
      </Link>
      <p className="mt-2 text-[13px] text-ink-muted">
        Owner preview with staged towers and an illustrative show residence — not a real unit.
      </p>
    </div>
  );
}
