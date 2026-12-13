import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the Prisma client ships the engine the Alpine runtime image needs", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const docker = readFileSync("Dockerfile", "utf8");
  assert.match(docker, /^FROM node:24-alpine AS run$/m, "runtime is Alpine (musl)");
  assert.match(docker, /apk add --no-cache[^\n]*openssl/, "runtime installs OpenSSL 3");
  assert.match(schema, /binaryTargets = \[[^\]]*"linux-musl-arm64-openssl-3\.0\.x"/, "musl OpenSSL 3 engine generated");
  assert.match(schema, /binaryTargets = \[[^\]]*"linux-arm64-openssl-3\.0\.x"/, "Lambda engine kept");
});
