import assert from "node:assert/strict"
import test from "node:test"
import { legacyRefreshTransitionExpiry, MAX_LEGACY_REFRESH_GRACE_SECONDS, readLegacyRefreshTransitionConfig } from "../src/lib/mobile-refresh-transition.ts"

const env = (enabled = "1", issuedBefore = "2000", acceptUntil = String(2000 + MAX_LEGACY_REFRESH_GRACE_SECONDS)) => ({
  AARVASA_MOBILE_REFRESH_ROTATION_ENABLED: enabled,
  AARVASA_MOBILE_REFRESH_LEGACY_IAT_BEFORE: issuedBefore,
  AARVASA_MOBILE_REFRESH_LEGACY_ACCEPT_UNTIL: acceptUntil,
})
const legacy = { typ: "refresh", issuedAt: 1999, expiresAt: 2_000_000 }

test("rotation-disabled deployment leaves existing stateless refresh behavior selected", () => {
  assert.equal(readLegacyRefreshTransitionConfig(env("0")).enabled, false)
  assert.equal(legacyRefreshTransitionExpiry(legacy, readLegacyRefreshTransitionConfig(env("0")), 2001), null)
})

test("accepts an untracked legacy token only once eligibility is bounded by issued-before and accept-until", () => {
  const config = readLegacyRefreshTransitionConfig(env())
  assert.equal(legacyRefreshTransitionExpiry(legacy, config, 2001), 2000 + MAX_LEGACY_REFRESH_GRACE_SECONDS)
  assert.equal(legacyRefreshTransitionExpiry({ ...legacy, issuedAt: 2000 }, config, 2001), null)
  assert.equal(legacyRefreshTransitionExpiry(legacy, config, 2000 + MAX_LEGACY_REFRESH_GRACE_SECONDS), null)
  assert.equal(legacyRefreshTransitionExpiry({ ...legacy, expiresAt: 2001 }, config, 2001), null)
})

test("fails closed for absent or overlong transition settings", () => {
  assert.equal(legacyRefreshTransitionExpiry(legacy, readLegacyRefreshTransitionConfig({}), 2001), null)
  const tooLong = readLegacyRefreshTransitionConfig(env("1", "2000", String(2001 + MAX_LEGACY_REFRESH_GRACE_SECONDS)))
  assert.equal(legacyRefreshTransitionExpiry(legacy, tooLong, 2001), null)
})

test("each issued refresh token is unique, even within one second", async () => {
  process.env.AUTH_SECRET ??= "unit-test-secret-0000000000000000000000";
  const { issueTokens, verifyMobileToken } = await import("../src/lib/mobile-auth.ts");
  const user = { id: "u1", email: null, name: null, role: "USER" };
  const [a, b] = await Promise.all([issueTokens(user), issueTokens(user)]);
  assert.notEqual(a.refreshToken, b.refreshToken, "rotation stores tokens by hash, so twins would collide");
  assert.ok(await verifyMobileToken(a.refreshToken, "refresh"));
});
