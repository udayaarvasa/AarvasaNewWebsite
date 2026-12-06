import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { createProtectedMediaUrl, CLOUDFRONT_URL_TTL_SECONDS, protectedMediaKey } from "../src/lib/media/cloudfront-signed-url.ts";
import { REEF_RELEASE_MODELS } from "../src/lib/reef-release-models.ts";

const modelKey = `${REEF_RELEASE_MODELS["reef-996-dubai-production-city"].storageKey}/scene.glb`;
const env = {
  NODE_ENV: "test",
  AARVASA_CLOUDFRONT_SIGNER_ENABLED: "1",
  AARVASA_CLOUDFRONT_MEDIA_ORIGIN: "https://doddmim7wttd0.cloudfront.net",
  AARVASA_CLOUDFRONT_PUBLIC_KEY_ID: "K12345678",
} as NodeJS.ProcessEnv;

describe("CloudFront protected-media signer", () => {
  it("signs only an approved released model for five minutes", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const now = new Date("2026-12-06T12:00:00.000Z");
    const result = await createProtectedMediaUrl(modelKey, {
      env,
      now: () => now,
      loadKey: async () => privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    });
    const url = new URL(result.url);
    assert.equal(url.origin, "https://doddmim7wttd0.cloudfront.net");
    assert.equal(url.pathname, `/${modelKey}`);
    assert.equal(url.searchParams.get("Key-Pair-Id"), "K12345678");
    assert.ok(url.searchParams.get("Signature"));
    assert.equal(Number(url.searchParams.get("Expires")), now.getTime() / 1000 + CLOUDFRONT_URL_TTL_SECONDS);
    assert.equal(result.expiresAt, "2026-12-06T12:05:00.000Z");
  });

  it("allows only immutable release keys and the enhanced-v2 residence package", () => {
    assert.equal(protectedMediaKey(modelKey), modelKey);
    assert.equal(protectedMediaKey("m/reefresidence/75a70e8e5507018f/residence-lite.glb"), "m/reefresidence/75a70e8e5507018f/residence-lite.glb");
    for (const path of ["https://evil.test/x.glb", "m/other-project/model.glb", "m/reefresidence/../secret", "m/reefresidence/%2e%2e/secret", "m/reefresidence/75a70e8e5507018f/other.glb"]) {
      assert.equal(protectedMediaKey(path), null, path);
    }
  });

  it("fails closed when disabled or when the configured origin is not CloudFront HTTPS", async () => {
    await assert.rejects(createProtectedMediaUrl(modelKey, { env: { ...env, AARVASA_CLOUDFRONT_SIGNER_ENABLED: "0" } }), /disabled/);
    await assert.rejects(createProtectedMediaUrl(modelKey, {
      env: { ...env, AARVASA_CLOUDFRONT_MEDIA_ORIGIN: "https://attacker.example" },
      loadKey: async () => "unused",
    }), /origin is invalid/);
  });
});
