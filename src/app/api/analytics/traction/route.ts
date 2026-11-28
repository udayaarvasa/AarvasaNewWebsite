import { NextResponse } from "next/server";
import { readFunnelEvents, summarizeTraction, TRACTION_KPI_DEFINITIONS } from "@/lib/analytics/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const events = readFunnelEvents();
  return NextResponse.json({
    success: true,
    summary: summarizeTraction(events),
    kpis: TRACTION_KPI_DEFINITIONS,
  });
}
