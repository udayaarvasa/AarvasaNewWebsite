/**
 * Which top-level navigation link is active, decided from the rendered route
 * rather than the address bar.
 *
 * An unknown URL (/projects/<unknown>, /listings/<unknown>) is answered with
 * the prerendered not-found page. That page was rendered on the server for no
 * path at all, while `usePathname()` in the browser reads the real URL — so a
 * navbar keyed on the URL marked "Properties" active on the client only, added
 * its pill, and React refused to hydrate (#418). The route segments come from
 * the same rendered tree on both sides, so they always agree, and a not-found
 * page simply has no active section.
 */
export type NavMatch = { href: string; match?: readonly string[] };

/** "/a/b" from the segments under the root layout, without route groups or Next's internal page markers. */
export function routePathFromSegments(segments: readonly string[]): string {
  const visible = segments.filter((s) => s && !(s.startsWith("(") && s.endsWith(")")) && !s.startsWith("__"));
  return `/${visible.join("/")}`.replace(/\/{2,}/g, "/");
}

export function isActivePath(path: string, link: NavMatch): boolean {
  const paths = link.match ?? [link.href];
  return paths.some((p) => (p === "/" ? path === "/" : path === p || path.startsWith(`${p}/`)));
}
