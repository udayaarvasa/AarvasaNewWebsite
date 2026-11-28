import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUNNEL_EVENT_TYPE,
  resetFunnelDedupeForTest,
  sanitizeFunnelEvent,
  trackFunnelEvent,
} from "../src/lib/analytics/funnel.ts";
import {
  clearFunnelBufferForTest,
  readFunnelEvents,
  recordFunnelEvent,
  summarizeTraction,
  TRACTION_KPI_DEFINITIONS,
} from "../src/lib/analytics/store.ts";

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

test("analytics store records, persists, and summarizes traction without inventing figures", () => {
  clearFunnelBufferForTest();
  const e1 = sanitizeFunnelEvent("property_detail_view", { project: "reef-997-dubai-islands", journey: "buyer" }, 1000)!;
  const e2 = sanitizeFunnelEvent("enquiry_submitted", { project: "reef-997-dubai-islands", journey: "buyer" }, 2000)!;
  recordFunnelEvent(e1);
  recordFunnelEvent(e2);

  const events = readFunnelEvents();
  assert.equal(events.length, 2);
  const summary = summarizeTraction(events);
  assert.equal(summary.totalEvents, 2);
  assert.equal(summary.byEvent.property_detail_view, 1);
  assert.equal(summary.byEvent.enquiry_submitted, 1);
  assert.equal(summary.leadConversionRate, 1);
  assert.ok(TRACTION_KPI_DEFINITIONS.length >= 6);
});
