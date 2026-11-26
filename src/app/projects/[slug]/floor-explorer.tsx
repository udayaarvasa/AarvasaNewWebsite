"use client";

import dynamic from "next/dynamic";
import { ExploreProvider } from "@/components/explore/explore-context";
import type { BoardFloors } from "./explore-board";

const BuildingExplorer = dynamic(() => import("@/components/explore/building-explorer").then((m) => m.BuildingExplorer));

/**
 * The floor explorer on its own, for a project page that has a released floor
 * manifest but no combined map board (no map key, or no verified coordinates).
 */
export function ProjectFloorExplorer({ floors, projectSlug }: { floors: BoardFloors; projectSlug: string }) {
  return (
    <ExploreProvider experience={floors.experience} analyticsId={projectSlug} placement={null}>
      <BuildingExplorer model={floors.model} />
    </ExploreProvider>
  );
}
