import assert from "node:assert/strict";
import { test } from "node:test";

import nextConfig from "../next.config.ts";

test("bare /projects and /property go to listings instead of the 404 shell", async () => {
  const redirects = await nextConfig.redirects!();
  for (const source of ["/projects", "/property"]) {
    const rule = redirects.find((r) => r.source === source);
    assert.ok(rule, `${source} has a redirect`);
    assert.equal(rule.destination, "/listings");
    assert.equal("permanent" in rule && rule.permanent, false, "temporary, so an index page can replace it");
  }
  // Only the bare paths: project and property detail pages are untouched.
  assert.ok(redirects.every((r) => !r.source.includes(":")));
});
