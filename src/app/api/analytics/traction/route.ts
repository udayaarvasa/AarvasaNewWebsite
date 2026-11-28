import { NextResponse } from "next/server";
import { filterEventsByRange, readFunnelEvents, summarizeTraction, TRACTION_KPI_DEFINITIONS } from "@/lib/analytics/store";
import { getAuthUser } from "@/lib/auth-context";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getAuthUser(req).catch(() => null);
  if (!user) {
    return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const days = Number(url.searchParams.get("days"));
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const fromMs = Number.isFinite(days) && days > 0 ? Date.now() - days * 86_400_000 : fromParam ? Date.parse(fromParam) : undefined;
  const toMs = toParam ? Date.parse(toParam) : undefined;

  const events = filterEventsByRange(readFunnelEvents(), {
    fromMs: Number.isFinite(fromMs) ? fromMs : undefined,
    toMs: Number.isFinite(toMs) ? toMs : undefined,
  });
  const summary = summarizeTraction(events);

  let dbMetrics: { registeredUsers: number; totalInquiries: number; persistedEvents: number } | null = null;
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("127.0.0.1:1")) {
    try {
      const [registeredUsers, totalInquiries, persistedEvents] = await Promise.all([
        prisma.user.count(),
        prisma.inquiry.count(),
        prisma.analyticsEvent.count(),
      ]);
      dbMetrics = { registeredUsers, totalInquiries, persistedEvents };
    } catch {
      dbMetrics = null;
    }
  }

  return NextResponse.json({
    success: true,
    summary,
    dbMetrics,
    kpis: TRACTION_KPI_DEFINITIONS,
  });
}
