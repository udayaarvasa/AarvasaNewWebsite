/**
 * AAR-036: every one of the 14 funnel events is either emitted by real code
 * or listed here with the reason it is not, and every emitter's payload is
 * one the sanitiser accepts unchanged (so nothing is silently dropped and
 * nothing outside the allow-list is sent).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  FUNNEL_EVENTS,
  analyticsOptedOut,
  resetFunnelDedupeForTest,
  sanitizeFunnelEvent,
  trackFunnelEvent,
} from "../src/lib/analytics/funnel.ts";

/** Emitted outside this repository. */
const EXTERNAL: Record<string, string> = {
  developer_chat: "aarvasaapplication: src/server/realtimeAndPush.ts, on a new buyer–developer conversation",
};
/** Deliberately not emitted, with the reason. */
const NOT_EMITTED: Record<string, string> = {
  lead_converted: "no lead status exists (Inquiry has none); needs the AAR-048 lead lifecycle before it can be true",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|mts)$/.test(name) && !path.includes("lib/analytics/") ? [path] : [];
  });
}
const source = sourceFiles("src").map((f) => readFileSync(f, "utf8")).join("\n");
const emittedHere = new Set(
  [...source.matchAll(/trackFunnelEvent\(\s*["']([a-z_]+)["']|FunnelBeacon[^>]*name=["']([a-z_]+)["']/g)].map((m) => m[1] ?? m[2]),
);
// FunnelBeacon names can also be ternary branches inside one JSX block.
for (const m of source.matchAll(/<FunnelBeacon\s+name="([a-z_]+)"/g)) emittedHere.add(m[1]);

test("all 14 funnel events are accounted for", () => {
  assert.equal(FUNNEL_EVENTS.length, 14);
  for (const name of FUNNEL_EVENTS) {
    const accounted = emittedHere.has(name) || name in EXTERNAL || name in NOT_EMITTED;
    assert.ok(accounted, `${name} is neither emitted nor documented`);
  }
  for (const name of emittedHere) assert.ok((FUNNEL_EVENTS as readonly string[]).includes(name), `${name} is not an allow-listed event`);
  assert.equal(emittedHere.size + Object.keys(EXTERNAL).length, 13, "13 of 14 emitted; lead_converted is the one documented gap");
});

test("every emitter's payload passes the sanitiser unchanged", () => {
  const payloads: [string, Record<string, unknown>][] = [
    ["landing_visit", { surface: "home" }],
    ["property_search", { surface: "listings", via: "filter", city: "dubai", category: "2bhk", bedrooms: 2, count: 4 }],
    ["filter_applied", { surface: "listings", via: "filter", step: "propertytype", count: 2 }],
    ["property_detail_view", { surface: "project", project: "reef-996-dubai-production-city", city: "dubai", category: "apartments" }],
    ["viewer_opened", { surface: "project", project: "reef-996-dubai-production-city" }],
    ["guided_tour_started", { surface: "project", project: "reef-996-dubai-production-city" }],
    ["guided_tour_completed", { surface: "project", project: "reef-996-dubai-production-city", count: 4 }],
    ["ar_launched", { surface: "project", project: "reef-996-dubai-production-city" }],
    ["compare_action", { surface: "compare", count: 3 }],
    ["ai_advisor_interaction", { surface: "advisor", count: 2 }],
    ["enquiry_started", { surface: "services", via: "cta" }],
    ["enquiry_submitted", { surface: "services", via: "cta" }],
    ["developer_chat", { surface: "mobile", journey: "buyer", project: "reef-996-dubai-production-city" }],
  ];
  for (const [name, props] of payloads) {
    assert.deepEqual(sanitizeFunnelEvent(name, props)?.props, props, name);
  }
});

test("filter_applied reports which filter changed, never its value", () => {
  const filters = readFileSync("src/components/property/property-filters.tsx", "utf8");
  const call = filters.slice(filters.indexOf('trackFunnelEvent("filter_applied"'), filters.indexOf("router.push(`/listings?${params"));
  assert.doesNotMatch(call, /\bvalue\b/);
  assert.match(call, /step: key\.toLowerCase\(\)/);
});

test("Global Privacy Control and Do Not Track stop delivery", () => {
  assert.equal(analyticsOptedOut({ globalPrivacyControl: true }), true);
  assert.equal(analyticsOptedOut({ doNotTrack: "1" }), true);
  assert.equal(analyticsOptedOut({ doNotTrack: "unspecified" }), false);
  assert.equal(analyticsOptedOut({}), false);
  assert.equal(analyticsOptedOut(undefined), false);
});

test("events reach the collector by beacon, unless the browser opts out", () => {
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
  const sent: string[] = [];
  const savedDispatch = g.dispatchEvent;
  g.dispatchEvent = () => true;
  g.window = globalThis;
  const nav = { sendBeacon: (_url: string, blob: Blob) => { void blob.text().then((t) => sent.push(t)); sent.push("beacon"); return true }, globalPrivacyControl: false };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  try {
    resetFunnelDedupeForTest();
    assert.equal(trackFunnelEvent("landing_visit", { surface: "home" }), true);
    assert.equal(sent.filter((s) => s === "beacon").length, 1);
    nav.globalPrivacyControl = true;
    trackFunnelEvent("compare_action", { surface: "compare", count: 2 });
    assert.equal(sent.filter((s) => s === "beacon").length, 1, "opted-out visitor sends nothing");
  } finally {
    g.dispatchEvent = savedDispatch;
    if (saved.window === undefined) delete g.window; else g.window = saved.window;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    resetFunnelDedupeForTest();
  }
});
