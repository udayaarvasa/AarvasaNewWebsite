import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isActivePath, routePathFromSegments } from "../src/lib/nav-active.ts";
import { getGuideContext } from "../src/lib/site-guide.ts";

const properties = { href: "/listings", match: ["/listings", "/properties", "/property", "/projects"] };
const home = { href: "/" };

test("route segments become the path the navbar matches on", () => {
  assert.equal(routePathFromSegments([]), "/");
  assert.equal(routePathFromSegments(["projects", "reef-997-dubai-islands"]), "/projects/reef-997-dubai-islands");
  assert.equal(routePathFromSegments(["(auth)", "login"]), "/login", "route groups are not part of the path");
  assert.equal(routePathFromSegments(["listings", "__PAGE__"]), "/listings", "internal page markers are dropped");
  assert.equal(routePathFromSegments(["labs", "media", "a/b"]), "/labs/media/a/b", "catch-all segments arrive joined");
});

test("a not-found page has no active section, whatever URL it answered", () => {
  for (const segments of [["_not-found"], ["/_not-found"]]) {
    const path = routePathFromSegments(segments);
    assert.equal(isActivePath(path, properties), false, `${JSON.stringify(segments)} -> ${path}`);
    assert.equal(isActivePath(path, home), false);
  }
});

test("real pages keep their active section", () => {
  assert.equal(isActivePath(routePathFromSegments(["projects", "holm-central-jumeirah-garden-city"]), properties), true);
  assert.equal(isActivePath(routePathFromSegments(["listings"]), properties), true);
  assert.equal(isActivePath(routePathFromSegments([]), home), true);
  assert.equal(isActivePath(routePathFromSegments(["listings"]), home), false);
  assert.equal(isActivePath("/projectsx", properties), false, "prefix match stops at a segment boundary");
});

test("the navbar derives active links from route segments, not the URL", () => {
  const navbar = readFileSync(new URL("../src/components/layout/navbar.tsx", import.meta.url), "utf8");
  assert.match(navbar, /routePathFromSegments\(useSelectedLayoutSegments\(\)\)/);
  assert.doesNotMatch(navbar, /isActivePath\(pathname/);
});

test("the site guide follows the rendered route too", () => {
  assert.equal(getGuideContext(routePathFromSegments(["_not-found"])), null, "no project guide on a not-found page");
  assert.equal(getGuideContext(routePathFromSegments(["projects", "reef-997-dubai-islands"])), "project");
  assert.equal(getGuideContext(routePathFromSegments([])), "general");
  const guide = readFileSync(new URL("../src/components/shared/site-guide.tsx", import.meta.url), "utf8");
  assert.match(guide, /routePathFromSegments\(useSelectedLayoutSegments\(\)\)/);
  assert.doesNotMatch(guide, /usePathname/);
});
