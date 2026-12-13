"use client";

import { useRouter } from "next/navigation";
import ReefExperienceView, { type ReefExperienceProps } from "@/lib/experience/ReefExperienceView";
import "@/lib/experience/reef-experience.css";

/** The website's host for the shared experience view: exit goes back to the REEF collection page. */
export function ReefExperienceClient(props: Omit<ReefExperienceProps, "onExit" | "projectHref" | "onLink">) {
  const router = useRouter();
  return (
    <ReefExperienceView
      {...props}
      exitLabel="Exit"
      projectHref={(id) => `/projects/${id}`}
      onLink={(href) => router.push(href)}
      onExit={() => router.push("/reef")}
    />
  );
}
