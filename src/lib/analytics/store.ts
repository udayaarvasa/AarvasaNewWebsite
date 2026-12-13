import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FunnelEvent, FunnelEventName } from "./funnel.ts";

const MAX_IN_MEMORY_EVENTS = 1000;
const memoryBuffer: FunnelEvent[] = [];

export interface TractionKpiDefinition {
  id: string;
  label: string;
  authoritativeSource: string;
  formulaOrQuery: string;
}

export const TRACTION_KPI_DEFINITIONS: readonly TractionKpiDefinition[] = [
  {
    id: "registered_users",
    label: "Registered users",
    authoritativeSource: "PostgreSQL User",
    formulaOrQuery: 'SELECT role, COUNT(*) FROM "User" GROUP BY role;',
  },
  {
    id: "active_users",
    label: "Active signed-in users (DAU/WAU/MAU by range)",
    authoritativeSource: "PostgreSQL AnalyticsEvent (test-domain accounts excluded); anonymous visitors are counted as events, not people",
    formulaOrQuery: 'SELECT COUNT(DISTINCT "userId") FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "createdAt" BETWEEN $from AND $to; -- minus test-domain users',
  },
  {
    id: "property_views",
    label: "Property detail views",
    authoritativeSource: "aarvasa:funnel (property_detail_view)",
    formulaOrQuery: "COUNT(events WHERE name = 'property_detail_view')",
  },
  {
    id: "viewer_3d_ar",
    label: "3D & AR engagement",
    authoritativeSource: "aarvasa:viewer + aarvasa:funnel (viewer_opened, guided_tour_started, ar_launched)",
    formulaOrQuery: "COUNT(events WHERE name IN ('viewer_opened','guided_tour_started','ar_launched'))",
  },
  {
    id: "enquiries_leads",
    label: "Enquiries & qualified leads",
    authoritativeSource: "PostgreSQL Inquiry + aarvasa:funnel (enquiry_submitted, lead_converted)",
    formulaOrQuery: 'SELECT status, COUNT(*) FROM "Inquiry" GROUP BY status;',
  },
  {
    id: "conversion_rate",
    label: "Lead conversion rate",
    authoritativeSource: "PostgreSQL AnalyticsEvent, production events only",
    formulaOrQuery: "(enquiry_submitted + developer_chat) / NULLIF(property_detail_view, 0) over the requested range",
  },
];

export function recordFunnelEvent(event: FunnelEvent, logPath?: string): void {
  memoryBuffer.push(event);
  if (memoryBuffer.length > MAX_IN_MEMORY_EVENTS) {
    memoryBuffer.shift();
  }
  const targetPath = logPath ?? process.env.AARVASA_ANALYTICS_LOG_PATH;
  if (targetPath) {
    try {
      mkdirSync(dirname(targetPath), { recursive: true });
      appendFileSync(targetPath, `${JSON.stringify(event)}\n`, "utf8");
    } catch {
      /* read-only filesystem fallback: keep in-memory ring buffer */
    }
  }
}

export function readFunnelEvents(logPath?: string): FunnelEvent[] {
  const targetPath = logPath ?? process.env.AARVASA_ANALYTICS_LOG_PATH;
  if (targetPath && existsSync(targetPath)) {
    try {
      const lines = readFileSync(targetPath, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      return lines.map((l) => JSON.parse(l) as FunnelEvent);
    } catch {
      return [...memoryBuffer];
    }
  }
  return [...memoryBuffer];
}

export function clearFunnelBufferForTest(): void {
  memoryBuffer.length = 0;
}

export function filterEventsByRange(
  events: readonly FunnelEvent[],
  options: { fromMs?: number; toMs?: number } = {},
): FunnelEvent[] {
  return events.filter((e) => {
    if (options.fromMs !== undefined && e.ts < options.fromMs) return false;
    if (options.toMs !== undefined && e.ts > options.toMs) return false;
    return true;
  });
}

export function summarizeTraction(events: readonly FunnelEvent[]) {
  const byEvent: Partial<Record<FunnelEventName, number>> = {};
  const byProject: Record<string, number> = {};
  const byJourney: Record<string, number> = {};

  for (const e of events) {
    byEvent[e.name] = (byEvent[e.name] ?? 0) + 1;
    if (e.props.project) byProject[e.props.project] = (byProject[e.props.project] ?? 0) + 1;
    if (e.props.journey) byJourney[e.props.journey] = (byJourney[e.props.journey] ?? 0) + 1;
  }

  const views = byEvent.property_detail_view ?? 0;
  const leads = (byEvent.enquiry_submitted ?? 0) + (byEvent.developer_chat ?? 0);
  return {
    totalEvents: events.length,
    byEvent,
    byProject,
    byJourney,
    leadConversionRate: views > 0 ? Number((leads / views).toFixed(4)) : 0,
  };
}
