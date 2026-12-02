import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Behind CloudFront and the load balancer, request.url is the container's own
// address (http://ip-…ec2.internal:3000). Logout must never redirect there.
test("logout redirects relatively, never to the request's own host", () => {
  const source = readFileSync(new URL("../src/app/api/auth/logout/route.ts", import.meta.url), "utf8");
  assert.match(source, /Location: "\/"/);
  assert.doesNotMatch(source, /new URL\(request\.url/);
});
