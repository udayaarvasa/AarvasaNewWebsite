import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isRateLimited } from "../src/lib/ai/rate-limiter.ts";
import {
  PROPERTY_IMAGE_REQUEST_ERRORS,
  PROPERTY_IMAGE_UPLOAD_LIMITS,
  PROPERTY_UPLOAD_RATE,
  declaredUploadTooLarge,
  detectImageType,
  parsePropertyImageUpload,
  propertyImageUploadError,
  propertyUploadRateKey,
} from "../src/lib/property-image-upload.ts";

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const image = (type = "image/jpeg", size = 1024) => ({ type, size });

function uploadRequest(files: { bytes: Uint8Array<ArrayBuffer>; type: string; name?: string }[], extra?: (f: FormData) => void): Request {
  const form = new FormData();
  for (const f of files) form.append("files", new File([f.bytes], f.name ?? "photo", { type: f.type }));
  extra?.(form);
  return new Request("https://example.test/api/upload", { method: "POST", body: form });
}

/** A multipart body streamed without a usable Content-Length, counting what the server pulls. */
function streamedRequest(totalBytes: number, headers: Record<string, string> = {}) {
  let pulled = 0;
  const chunk = new Uint8Array(1024 * 1024);
  // highWaterMark 0: the stream produces a chunk only when the reader asks for one.
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (pulled >= totalBytes) return controller.close();
        pulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
    },
    { highWaterMark: 0 },
  );
  const req = new Request("https://example.test/api/upload", {
    method: "POST",
    body: stream,
    headers: { "content-type": "multipart/form-data; boundary=x", ...headers },
    duplex: "half",
  } as RequestInit);
  return { req, pulled: () => pulled };
}

test("property image uploads enforce count, size and exact MIME types on the server", () => {
  assert.equal(propertyImageUploadError([]), "NO_FILES");
  assert.equal(
    propertyImageUploadError(Array.from({ length: PROPERTY_IMAGE_UPLOAD_LIMITS.maxFiles + 1 }, () => image())),
    "TOO_MANY_FILES",
  );
  assert.equal(propertyImageUploadError([image("image/jpeg", 0)]), "EMPTY_FILE");
  assert.equal(propertyImageUploadError([image("image/jpeg", PROPERTY_IMAGE_UPLOAD_LIMITS.maxFileBytes + 1)]), "FILE_TOO_LARGE");
  assert.equal(propertyImageUploadError([image("image/gif")]), "UNSUPPORTED_TYPE");
  assert.equal(propertyImageUploadError([image("image/svg+xml")]), "UNSUPPORTED_TYPE");
  assert.equal(propertyImageUploadError([image("IMAGE/PNG")]), null);
  assert.equal(propertyImageUploadError([image("image/webp", PROPERTY_IMAGE_UPLOAD_LIMITS.maxFileBytes)]), null);
});

test("declared multipart bodies are refused before parsing when oversized or malformed", () => {
  assert.equal(declaredUploadTooLarge(null), false);
  assert.equal(declaredUploadTooLarge(String(PROPERTY_IMAGE_UPLOAD_LIMITS.maxRequestBytes)), false);
  assert.equal(declaredUploadTooLarge(String(PROPERTY_IMAGE_UPLOAD_LIMITS.maxRequestBytes + 1)), true);
  assert.equal(declaredUploadTooLarge("12 MB"), true);
  assert.equal(declaredUploadTooLarge("-1"), true);
});

test("file signatures, not declared types, decide what an upload is", () => {
  assert.equal(detectImageType(JPEG), "image/jpeg");
  assert.equal(detectImageType(PNG), "image/png");
  assert.equal(detectImageType(WEBP), "image/webp");
  assert.equal(detectImageType(SVG), null);
  assert.equal(detectImageType(new Uint8Array([0xff, 0xd8])), null, "too short to be a JPEG");
});

test("legitimate JPEG, PNG and WebP uploads pass with their bytes intact", async () => {
  const result = await parsePropertyImageUpload(uploadRequest([
    { bytes: JPEG, type: "image/jpeg" },
    { bytes: PNG, type: "image/png" },
    { bytes: WEBP, type: "image/webp" },
  ]));
  assert.ok(result.ok);
  assert.deepEqual(result.files.map((f) => f.type), ["image/jpeg", "image/png", "image/webp"]);
  assert.deepEqual([...result.files[0].bytes], [...JPEG]);
});

test("disguised and mislabelled files are refused", async () => {
  const svgAsJpeg = await parsePropertyImageUpload(uploadRequest([{ bytes: SVG, type: "image/jpeg", name: "photo.jpg" }]));
  assert.deepEqual(svgAsJpeg, { ok: false, error: "UNSUPPORTED_TYPE" });
  const pngAsJpeg = await parsePropertyImageUpload(uploadRequest([{ bytes: PNG, type: "image/jpeg" }]));
  assert.deepEqual(pngAsJpeg, { ok: false, error: "SIGNATURE_MISMATCH" });
  const svg = await parsePropertyImageUpload(uploadRequest([{ bytes: SVG, type: "image/svg+xml" }]));
  assert.deepEqual(svg, { ok: false, error: "UNSUPPORTED_TYPE" });
});

test("count, emptiness, stray fields and non-multipart bodies are refused", async () => {
  const many = Array.from({ length: PROPERTY_IMAGE_UPLOAD_LIMITS.maxFiles + 1 }, () => ({ bytes: JPEG, type: "image/jpeg" }));
  assert.deepEqual(await parsePropertyImageUpload(uploadRequest(many)), { ok: false, error: "TOO_MANY_FILES" });
  assert.deepEqual(await parsePropertyImageUpload(uploadRequest([{ bytes: new Uint8Array(0), type: "image/jpeg" }])), { ok: false, error: "EMPTY_FILE" });
  assert.deepEqual(await parsePropertyImageUpload(uploadRequest([], (f) => f.append("files", "not a file"))), { ok: false, error: "INVALID_BODY" });
  assert.deepEqual(await parsePropertyImageUpload(uploadRequest([])), { ok: false, error: "NO_FILES" });
  const json = new Request("https://example.test/api/upload", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.deepEqual(await parsePropertyImageUpload(json), { ok: false, error: "NOT_MULTIPART" });
});

test("an oversized body is refused while streaming, whatever Content-Length says", async () => {
  const limit = PROPERTY_IMAGE_UPLOAD_LIMITS.maxRequestBytes;
  // No Content-Length at all (chunked).
  const chunked = streamedRequest(limit * 4);
  assert.deepEqual(await parsePropertyImageUpload(chunked.req), { ok: false, error: "BODY_TOO_LARGE" });
  assert.ok(chunked.pulled() <= limit + 2 * 1024 * 1024, `stopped reading near the limit (pulled ${chunked.pulled()} bytes)`);
  // A Content-Length that understates the body.
  const understated = streamedRequest(limit * 2, { "content-length": "100" });
  assert.deepEqual(await parsePropertyImageUpload(understated.req), { ok: false, error: "BODY_TOO_LARGE" });
  assert.ok(understated.pulled() < limit * 2);
  // A Content-Length that declares too much is refused before any body is read.
  const declared = streamedRequest(limit * 2, { "content-length": String(limit + 1) });
  assert.deepEqual(await parsePropertyImageUpload(declared.req), { ok: false, error: "BODY_TOO_LARGE" });
  assert.equal(declared.pulled(), 0);
});

test("the upload budget is per account and a forged X-Forwarded-For cannot reset it", () => {
  const user = `user-${Date.now()}`;
  for (let i = 0; i < PROPERTY_UPLOAD_RATE.maxTokens; i++) assert.equal(isRateLimited(propertyUploadRateKey(user), PROPERTY_UPLOAD_RATE), false, `attempt ${i + 1}`);
  assert.equal(isRateLimited(propertyUploadRateKey(user), PROPERTY_UPLOAD_RATE), true, "over budget");
  assert.equal(isRateLimited(propertyUploadRateKey(`${user}-other`), PROPERTY_UPLOAD_RATE), false, "another account has its own budget");
  assert.doesNotMatch(propertyUploadRateKey(user), /\d+\.\d+\.\d+\.\d+|unknown/, "the key carries no client-supplied IP");
});

test("refusals and failures name no internals", () => {
  for (const { message } of Object.values(PROPERTY_IMAGE_REQUEST_ERRORS)) assert.doesNotMatch(message, /cloudinary|CLOUDINARY_|env|stack|Error:/i);
  const route = readFileSync(new URL("../src/app/api/upload/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(route, /error:\s*"[^"]*(CLOUDINARY_|\.env)/, "no configuration names in responses");
  // Signed-in check first, then the budget, then parsing: nothing is read for an anonymous caller.
  const auth = route.indexOf("getAuthUser(req)");
  const budget = route.indexOf("isRateLimited(");
  const parse = route.indexOf("parsePropertyImageUpload(req)");
  assert.ok(auth > 0 && auth < budget && budget < parse);
  assert.match(route, /status: 401/);
  assert.doesNotMatch(route, /data:\$\{file\.type\}[^]*file\.type\.toLowerCase|req\.formData\(\)/, "the route never parses the raw body itself");
});
