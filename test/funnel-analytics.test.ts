import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUNNEL_EVENT_TYPE,
  resetFunnelDedupeForTest,
  sanitizeFunnelEvent,
  trackFunnelEvent,
} from "../src/lib/analytics/funnel.ts";

test("funnel analytics strips unknown keys and PII, keeping only allow-listed props", () => {
  const evt = sanitizeFunnelEvent("enquiry_submitted", {
    project: "reef-997-dubai-islands",
    surface: "project",
    journey: "buyer",
    email: "user@example.com",
    freeText: "call me",
    bedrooms: 2,
  });
  assert.ok(evt);
  assert.deepEqual(evt.props, {
    project: "reef-997-dubai-islands",
    surface: "project",
    journey: "buyer",
    bedrooms: 2,
  });
});

test("funnel analytics rejects unknown event names", () => {
  assert.equal(sanitizeFunnelEvent("unknown_event", { project: "reef-996" }), null);
});

test("funnel analytics deduplicates identical events within the window", () => {
  resetFunnelDedupeForTest();
  const dispatched: unknown[] = [];
  const origDispatch = globalThis.dispatchEvent;
  const origCustomEvent = globalThis.CustomEvent;
  globalThis.CustomEvent = class MockCustomEvent {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  } as unknown as typeof CustomEvent;
  globalThis.dispatchEvent = ((e: Event) => {
    dispatched.push(e);
    return true;
  }) as typeof globalThis.dispatchEvent;

  try {
    assert.equal(trackFunnelEvent("landing_visit", { surface: "home", journey: "buyer" }, { now: 1000 }), true);
    assert.equal(trackFunnelEvent("landing_visit", { surface: "home", journey: "buyer" }, { now: 1500 }), false);
    assert.equal(trackFunnelEvent("landing_visit", { surface: "home", journey: "buyer" }, { now: 3500 }), true);
    assert.equal(dispatched.length, 2);
    assert.equal((dispatched[0] as { type: string }).type, FUNNEL_EVENT_TYPE);
  } finally {
    globalThis.dispatchEvent = origDispatch;
    globalThis.CustomEvent = origCustomEvent;
  }
});
