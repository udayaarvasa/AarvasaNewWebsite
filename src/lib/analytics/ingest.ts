import { sanitizeFunnelEvent, type FunnelEvent } from "./funnel.ts";
import { recordFunnelEvent } from "./store.ts";

export const MAX_ANALYTICS_BODY_BYTES = 4_096;

export function processAnalyticsPayload(rawBody: string):
  | { ok: true; status: 202; event: FunnelEvent }
  | { ok: false; status: 400 | 413; error: string } {
  if (rawBody.length > MAX_ANALYTICS_BODY_BYTES) {
    return { ok: false, status: 413, error: "Payload too large." };
  }
  let parsed: { name?: unknown; props?: unknown };
  try {
    parsed = JSON.parse(rawBody) as { name?: unknown; props?: unknown };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
  if (typeof parsed?.name !== "string") {
    return { ok: false, status: 400, error: "Invalid event" };
  }
  const props = parsed.props && typeof parsed.props === "object" ? (parsed.props as Record<string, unknown>) : {};
  const sanitized = sanitizeFunnelEvent(parsed.name, props);
  if (!sanitized) {
    return { ok: false, status: 400, error: "Unsupported event" };
  }
  recordFunnelEvent(sanitized);
  return { ok: true, status: 202, event: sanitized };
}
