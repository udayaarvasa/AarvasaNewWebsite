import { NextResponse } from "next/server";
import { filterEventsByRange, readFunnelEvents, summarizeTraction, TRACTION_KPI_DEFINITIONS } from "@/lib/analytics/store";
import { getAuthUser } from "@/lib/auth-context";
import { prisma } from "@/lib/prisma";
import { computeTractionDbMetrics, parseTractionRange, type TractionDbMetrics } from "@/lib/analytics/traction-db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getAuthUser(req).catch(() => null);
  if (!user) {
    return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const parsed = parseTractionRange(new URL(req.url).searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }
  const { range } = parsed;

  const summary = summarizeTraction(filterEventsByRange(readFunnelEvents(), range));

  let dbMetrics: TractionDbMetrics | null = null;
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("127.0.0.1:1")) {
    try {
      dbMetrics = await computeTractionDbMetrics(prisma, range);
    } catch {
      dbMetrics = null;
    }
  }

  return NextResponse.json({
    success: true,
    summary,
    /* `summary` is this container's buffer since its last start; `dbMetrics`
       is the authoritative figure, with test accounts counted apart. */
    range: { from: range.fromMs ? new Date(range.fromMs).toISOString() : null, to: range.toMs ? new Date(range.toMs).toISOString() : null },
    dataSources: { summary: "in-memory buffer (this container only)", dbMetrics: "PostgreSQL, test accounts excluded" },
    dbMetrics,
    kpis: TRACTION_KPI_DEFINITIONS,
  });
}
