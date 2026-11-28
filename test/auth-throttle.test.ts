import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AUTH_ACCOUNT_LIMIT, INQUIRY_LIMIT, authRateLimited, clientIp, passwordSignInThrottled, trustedProxyHops } from "../src/lib/rate-limit.ts";

const req = (xff?: string) =>
  new Request("https://example.test/api/auth/callback/credentials", { method: "POST", headers: xff ? { "x-forwarded-for": xff } : {} });

test("the trusted hop count is explicit and conservative", () => {
  assert.equal(trustedProxyHops(undefined), 0);
  assert.equal(trustedProxyHops("2"), 2);
  for (const bad of ["0", "-1", "two", "10", " 2"]) assert.equal(trustedProxyHops(bad), 0, bad);
});

test("behind CloudFront and an ALB, a forged X-Forwarded-For does not change the caller", () => {
  // <forged>, <viewer added by CloudFront>, <edge added by the ALB>
  assert.equal(clientIp(req("6.6.6.6, 203.0.113.7, 130.176.1.1"), 2), "203.0.113.7");
  assert.equal(clientIp(req("1.1.1.1, 2.2.2.2, 203.0.113.7, 130.176.1.1"), 2), "203.0.113.7");
  assert.equal(clientIp(req("203.0.113.7, 130.176.1.1"), 2), "203.0.113.7", "no forged prefix");
  assert.equal(clientIp(req("203.0.113.7"), 2), "203.0.113.7", "shorter chain than expected falls back to what is there");
  // Unset keeps the historical (forgeable) leftmost entry.
  assert.equal(clientIp(req("6.6.6.6, 203.0.113.7, 130.176.1.1"), 0), "6.6.6.6");
  assert.equal(clientIp(req(), 2), "unknown");
});

test("one account cannot be hammered from rotating addresses", () => {
  const email = `victim-${Date.now()}@example.test`;
  for (let i = 0; i < AUTH_ACCOUNT_LIMIT.maxTokens; i++) {
    assert.equal(passwordSignInThrottled(req(`10.0.${i}.1`), email), false, `attempt ${i + 1}`);
  }
  assert.equal(passwordSignInThrottled(req("10.9.9.9"), email.toUpperCase()), true, "case and address changes do not reset it");
  assert.equal(passwordSignInThrottled(req("10.9.9.9"), `other-${email}`), false, "other accounts are unaffected");
});

test("web password sign-in is throttled before the user lookup", () => {
  const auth = readFileSync(new URL("../src/auth.ts", import.meta.url), "utf8");
  const throttle = auth.indexOf("passwordSignInThrottled(request");
  const lookup = auth.indexOf("prisma.user.findUnique", auth.indexOf("CredentialsProvider"));
  assert.ok(throttle > 0 && throttle < lookup);
});

test("anonymous inquiries have a per-address budget checked before anything is read", () => {
  const r = req(`198.51.100.${Date.now() % 250}`);
  for (let i = 0; i < INQUIRY_LIMIT.maxTokens; i++) assert.equal(authRateLimited(r, "inquiry-test", INQUIRY_LIMIT), false);
  assert.equal(authRateLimited(r, "inquiry-test", INQUIRY_LIMIT), true);
  const route = readFileSync(new URL("../src/app/api/inquiries/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("authRateLimited(req") < route.indexOf("req.json()"));
  assert.match(route, /status: 429/);
});
