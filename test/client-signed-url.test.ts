import assert from "node:assert/strict";
import test from "node:test";
import { resolveProtectedMediaUrl, SIGNED_MEDIA_PREFIXES } from "../src/lib/media/client-signed-url.ts";

const CDN = "https://doddmim7wttd0.cloudfront.net";
const residence = `${CDN}/m/reefresidence/75a70e8e5507018f/residence-full.glb`;
const legacy = `${CDN}/m/3eecb8df7d61b40c456ee53d/0756752510fe54e4/scene.glb`;

const fetcher = (status: number, body: unknown = {}) => {
  const calls: unknown[] = [];
  const fn = (async (...args: unknown[]) => {
    calls.push(args);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
};

test("only the CDN-protected prefix is signed; legacy models load unsigned without calling the signer", async () => {
  assert.deepEqual(SIGNED_MEDIA_PREFIXES, ["m/reefresidence/"]);
  const f = fetcher(401);
  assert.equal(await resolveProtectedMediaUrl(legacy, { production: true, fetcher: f.fn }), legacy);
  assert.equal(await resolveProtectedMediaUrl("/media/brochure.jpg", { production: true, fetcher: f.fn }), "/media/brochure.jpg");
  assert.equal(f.calls.length, 0, "no signer request, so no sign-in or database lookup for public models");
});

test("protected residence assets use the signed URL and fail closed on auth or service errors", async () => {
  const signedUrl = `${residence}?Expires=1&Signature=abc&Key-Pair-Id=K3SVKCONPL5545`;
  const ok = fetcher(200, { url: signedUrl });
  assert.equal(await resolveProtectedMediaUrl(residence, { production: true, fetcher: ok.fn }), signedUrl);
  assert.equal(ok.calls.length, 1);
  await assert.rejects(resolveProtectedMediaUrl(residence, { production: true, fetcher: fetcher(401).fn }), /401/);
  await assert.rejects(resolveProtectedMediaUrl(residence, { production: true, fetcher: fetcher(503).fn }), /503/);
  await assert.rejects(
    resolveProtectedMediaUrl(residence, { production: true, fetcher: fetcher(200, { url: "https://evil.example/x.glb" }).fn }),
    /invalid/,
  );
});

test("development loads local files unsigned", async () => {
  const f = fetcher(500);
  assert.equal(await resolveProtectedMediaUrl(residence, { production: false, fetcher: f.fn }), residence);
  assert.equal(f.calls.length, 0);
});
