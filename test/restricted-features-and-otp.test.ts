import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (name: string) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("AAR-061 protected page matcher covers REEF, Advisor and blockchain demo", async () => {
  const proxy = await read("src/proxy.ts");
  assert.match(proxy, /\/experience\/reef\/:path\*/);
  assert.match(proxy, /\/advisor\/:path\*/);
  assert.match(proxy, /\/blockchain\/demo\/:path\*/);
  assert.match(proxy, /callbackUrl/);
});

test("AI and blockchain evidence APIs reject unauthenticated requests", async () => {
  const ai = await read("src/app/api/ai/route.ts");
  const chat = await read("src/app/api/chat/route.ts");
  const proof = await read("src/app/api/blockchain/testnet-proof/route.ts");
  const guide = await read("src/app/api/site-guide/route.ts");
  for (const source of [ai, chat, proof, guide]) assert.match(source, /Authentication required/);
});

test("OTP is mock-only until a delivery provider is approved", async () => {
  const request = await read("src/app/api/auth/otp/request/route.ts");
  const otp = await read("src/lib/otp.ts");
  assert.match(request, /OTP_DELIVERY_MODE !== "mock"/);
  assert.match(otp, /OTP_MAX_ATTEMPTS = 5/);
  assert.match(otp, /OTP_TTL_MS = 10 \* 60 \* 1000/);
  assert.match(otp, /\+91|\+971/);
  assert.match(request, /OTP_REQUEST_LIMIT/);
  assert.match(request, /otpDestinationRateLimited/);
});

test("mobile refresh credentials are persisted as hashed, one-time records", async () => {
  const schema = await read("prisma/schema.prisma");
  const refresh = await read("src/lib/mobile-refresh.ts");
  assert.match(schema, /model MobileRefreshToken/);
  assert.match(refresh, /createHash\("sha256"\)/);
  assert.match(refresh, /consumedAt: null/);
});
