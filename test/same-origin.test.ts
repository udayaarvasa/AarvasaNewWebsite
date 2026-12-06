import assert from "node:assert/strict";
import test from "node:test";
import { isSameOriginRequest } from "../src/lib/http/same-origin.ts";

// Standalone Next builds req.url from its own listener, not the public host.
const req = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/media/signed-url", { method: "POST", headers });

test("production: the browser origin matches the forwarded public host", () => {
  assert.equal(isSameOriginRequest(req({ origin: "https://www.aarvasa.com", host: "www.aarvasa.com" }), true), true);
  assert.equal(isSameOriginRequest(req({ origin: "https://www.aarvasa.com", host: "alb.internal", "x-forwarded-host": "www.aarvasa.com" }), true), true);
  assert.equal(isSameOriginRequest(req({ origin: "https://aarvasa.com", host: "aarvasa.com" }), true), true);
});

test("cross-site, missing, opaque and downgraded origins are refused", () => {
  assert.equal(isSameOriginRequest(req({ origin: "https://evil.example", host: "www.aarvasa.com" }), true), false);
  assert.equal(isSameOriginRequest(req({ origin: "https://aarvasa.com", host: "www.aarvasa.com" }), true), false);
  assert.equal(isSameOriginRequest(req({ host: "www.aarvasa.com" }), true), false);
  assert.equal(isSameOriginRequest(req({ origin: "null", host: "www.aarvasa.com" }), true), false);
  assert.equal(isSameOriginRequest(req({ origin: "http://www.aarvasa.com", host: "www.aarvasa.com" }), true), false);
  assert.equal(isSameOriginRequest(req({ origin: "https://www.aarvasa.com.evil.example", host: "www.aarvasa.com" }), true), false);
});

test("local loopback checks work over http", () => {
  assert.equal(isSameOriginRequest(req({ origin: "http://localhost:3000", host: "localhost:3000" }), true), true);
  assert.equal(isSameOriginRequest(req({ origin: "http://127.0.0.1:3412", host: "127.0.0.1:3412" }), true), true);
});
