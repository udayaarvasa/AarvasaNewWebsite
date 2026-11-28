import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PROPERTY_IMAGE_UPLOAD_LIMITS,
  declaredUploadTooLarge,
  propertyImageUploadError,
} from "../src/lib/property-image-upload.ts";

const image = (type = "image/jpeg", size = 1024) => ({ type, size });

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
