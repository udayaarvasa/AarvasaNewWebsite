/**
 * First-party product & lead-funnel analytics (AAR-036).
 *
 * Mirrors src/lib/viewer/analytics.ts: zero third-party vendor, zero PII,
 * strict allow-listed event names and properties, and time-windowed
 * deduplication. Dispatches DOM CustomEvent ("aarvasa:funnel").
 */

export const FUNNEL_EVENTS = [
  "landing_visit",
  "property_search",
  "filter_applied",
  "property_detail_view",
  "viewer_opened",
  "guided_tour_started",
  "guided_tour_completed",
  "ar_launched",
  "compare_action",
  "ai_advisor_interaction",
  "enquiry_started",
  "enquiry_submitted",
  "developer_chat",
  "lead_converted",
] as const;

export type FunnelEventName = (typeof FUNNEL_EVENTS)[number];

export type FunnelEventProps = {
  project?: string;
  city?: string;
  category?: string;
  bedrooms?: number;
  surface?: "home" | "listings" | "project" | "services" | "compare" | "advisor" | "mobile";
  journey?: "buyer" | "developer" | "partner" | "owner";
  via?: "hero" | "cta" | "filter" | "card" | "viewer" | "nav" | "advisor";
  step?: string;
  count?: number;
};

export type FunnelEvent = { name: FunnelEventName; props: FunnelEventProps; ts: number };

export const FUNNEL_EVENT_TYPE = "aarvasa:funnel";
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const ENUMS: Partial<Record<keyof FunnelEventProps, readonly string[]>> = {
  surface: ["home", "listings", "project", "services", "compare", "advisor", "mobile"],
  journey: ["buyer", "developer", "partner", "owner"],
  via: ["hero", "cta", "filter", "card", "viewer", "nav", "advisor"],
};
const ID_KEYS = ["project", "city", "category", "step"] as const;

/** A free-form label (a city, a type) as an allow-listable id, or undefined. */
export function analyticsId(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const id = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return SAFE_ID.test(id) ? id : undefined;
}

/**
 * The visitor's browser-level opt-out: Global Privacy Control or Do Not Track.
 * When set, events stay on the page (the DOM event still fires for the UI)
 * and nothing is sent to the collector.
 */
export function analyticsOptedOut(nav: unknown = typeof navigator !== "undefined" ? navigator : undefined): boolean {
  if (!nav || typeof nav !== "object") return false;
  const n = nav as { globalPrivacyControl?: unknown; doNotTrack?: unknown; msDoNotTrack?: unknown };
  return n.globalPrivacyControl === true || n.doNotTrack === "1" || n.doNotTrack === "yes" || n.msDoNotTrack === "1";
}

const recentEvents = new Map<string, number>();

export function resetFunnelDedupeForTest(): void {
  recentEvents.clear();
}

export function sanitizeFunnelEvent(
  name: string,
  props: Record<string, unknown> = {},
  now: number = Date.now(),
): FunnelEvent | null {
  if (!(FUNNEL_EVENTS as readonly string[]).includes(name)) return null;
  const clean: Record<string, string | number> = {};
  for (const key of ID_KEYS) {
    const v = props[key];
    if (typeof v === "string" && SAFE_ID.test(v)) clean[key] = v;
  }
  for (const [key, allowed] of Object.entries(ENUMS)) {
    const v = props[key];
    if (typeof v === "string" && allowed.includes(v)) clean[key] = v;
  }
  if (typeof props.bedrooms === "number" && Number.isInteger(props.bedrooms) && props.bedrooms >= 0 && props.bedrooms <= 20) {
    clean.bedrooms = props.bedrooms;
  }
  if (typeof props.count === "number" && Number.isInteger(props.count) && props.count >= 0 && props.count <= 1000) {
    clean.count = props.count;
  }
  return { name: name as FunnelEventName, props: clean as FunnelEventProps, ts: now };
}

export function trackFunnelEvent(
  name: FunnelEventName,
  props: FunnelEventProps = {},
  options: { dedupeWindowMs?: number; now?: number } = {},
): boolean {
  const now = options.now ?? Date.now();
  const windowMs = options.dedupeWindowMs ?? 2000;
  const event = sanitizeFunnelEvent(name, props, now);
  if (!event) return false;

  const dedupeKey = `${event.name}:${JSON.stringify(event.props)}`;
  const last = recentEvents.get(dedupeKey);
  if (last !== undefined && now - last < windowMs) return false;
  recentEvents.set(dedupeKey, now);

  const target = globalThis as unknown as Partial<EventTarget>;
  if (typeof target.dispatchEvent !== "function" || typeof CustomEvent !== "function") return false;
  target.dispatchEvent(new CustomEvent<FunnelEvent>(FUNNEL_EVENT_TYPE, { detail: event }));

  // Deliver to first-party collector when running in a browser context,
  // unless the visitor has opted out through their browser.
  if (typeof window !== "undefined" && !analyticsOptedOut()) {
    const payload = JSON.stringify({ name: event.name, props: event.props });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/analytics/events", new Blob([payload], { type: "application/json" }));
    } else if (typeof fetch === "function") {
      void fetch("/api/analytics/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  }
  return true;
}
