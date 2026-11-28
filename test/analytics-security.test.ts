import { test } from "node:test";
import assert from "node:assert/strict";
import { processAnalyticsPayload } from "../src/lib/analytics/ingest.ts";
import { clearFunnelBufferForTest, filterEventsByRange, readFunnelEvents } from "../src/lib/analytics/store.ts";

test("analytics ingest rejects oversized payloads, malformed JSON, and unsupported events", () => {
  const resBig = processAnalyticsPayload(JSON.stringify({ name: "landing_visit", pad: "x".repeat(5000) }));
  assert.equal(resBig.ok, false);
  if (!resBig.ok) assert.equal(resBig.status, 413);

  const resBadJson = processAnalyticsPayload("{not-json");
  assert.equal(resBadJson.ok, false);
  if (!resBadJson.ok) assert.equal(resBadJson.status, 400);

  const resUnsupported = processAnalyticsPayload(JSON.stringify({ name: "arbitrary_evil_event" }));
  assert.equal(resUnsupported.ok, false);
  if (!resUnsupported.ok) assert.equal(resUnsupported.status, 400);
});

test("analytics ingest accepts allow-listed events and strips PII before recording", () => {
  clearFunnelBufferForTest();
  const res = processAnalyticsPayload(
    JSON.stringify({
      name: "landing_visit",
      props: { surface: "home", journey: "buyer", email: "pii@example.com", phone: "+919999999999" },
    }),
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.status, 202);
    assert.deepEqual(res.event.props, { surface: "home", journey: "buyer" });
  }
  assert.equal(readFunnelEvents().length, 1);
});

test("filterEventsByRange narrows analytics events by fromMs and toMs", () => {
  const sample = [
    { name: "landing_visit" as const, props: {}, ts: 1000 },
    { name: "property_search" as const, props: {}, ts: 5000 },
    { name: "enquiry_submitted" as const, props: {}, ts: 9000 },
  ];
  assert.equal(filterEventsByRange(sample, { fromMs: 2000, toMs: 8000 }).length, 1);
});
