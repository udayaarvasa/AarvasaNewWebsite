import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIES, isAuthCookie, mustBeSecure } from "../src/lib/auth-cookies.ts";

test("sign-out clears the session cookie and its chunks", () => {
  assert.ok(AUTH_COOKIES.includes("__Secure-authjs.session-token"));
  assert.equal(isAuthCookie("__Secure-authjs.session-token"), true);
  assert.equal(isAuthCookie("__Secure-authjs.session-token.0"), true);
  assert.equal(isAuthCookie("__Secure-authjs.session-token.12"), true);
  assert.equal(isAuthCookie("__Secure-authjs.session-tokenX"), false);
  assert.equal(isAuthCookie("theme"), false);
});

// A deletion of a __Secure-/__Host- cookie without Secure is ignored by browsers,
// which left visitors signed in after "Sign out".
test("prefixed cookies are deleted with the Secure attribute", () => {
  assert.equal(mustBeSecure("__Secure-authjs.session-token"), true);
  assert.equal(mustBeSecure("__Host-authjs.csrf-token"), true);
  assert.equal(mustBeSecure("authjs.session-token"), false);
});
