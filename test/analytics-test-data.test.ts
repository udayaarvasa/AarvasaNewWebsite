import { test } from "node:test";
import assert from "node:assert/strict";
import { isTestEmail, testEmailWhere, TEST_EMAIL_SUFFIXES } from "../src/lib/analytics/test-data.ts";
import { analyticsId, sanitizeFunnelEvent } from "../src/lib/analytics/funnel.ts";

test("QA and automation addresses on reserved domains are test data", () => {
  for (const email of ["qa-buyer@qa.aarvasa.test", "QA@Example.com", "bot@ci.invalid", "a@dev.localhost", "x@example.org"]) {
    assert.equal(isTestEmail(email), true, email);
  }
});

test("real addresses are production data", () => {
  for (const email of ["buyer@gmail.com", "ops@aarvasa.com", "someone@test.com", "me@examples.com", null, undefined, ""]) {
    assert.equal(isTestEmail(email), false, String(email));
  }
});

test("the Prisma filter covers every reserved suffix, case-insensitively", () => {
  const where = testEmailWhere();
  assert.equal(where.OR.length, TEST_EMAIL_SUFFIXES.length);
  for (const clause of where.OR) assert.equal(clause.email.mode, "insensitive");
});

test("analyticsId turns a label into an allow-listed id or nothing", () => {
  assert.equal(analyticsId("Dubai"), "dubai");
  assert.equal(analyticsId("Navi Mumbai"), "navi-mumbai");
  assert.equal(analyticsId(""), undefined);
  assert.equal(analyticsId(undefined), undefined);
  assert.equal(analyticsId("—"), undefined);
});

test("funnel events drop free text: an advisor turn carries only its ordinal", () => {
  const event = sanitizeFunnelEvent("ai_advisor_interaction", {
    surface: "advisor",
    count: 3,
    message: "my phone is 9999999999",
    query: "2 BHK near my office",
  });
  assert.deepEqual(event?.props, { surface: "advisor", count: 3 });
});
