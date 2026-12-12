import { NextResponse } from "next/server";
import { filterEventsByRange, readFunnelEvents, summarizeTraction, TRACTION_KPI_DEFINITIONS } from "@/lib/analytics/store";
import { getAuthUser } from "@/lib/auth-context";
import { prisma } from "@/lib/prisma";
import { testEmailWhere } from "@/lib/analytics/test-data";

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

  /* Real traction comes from PostgreSQL, not the in-memory buffer above, which
     is per container and empties on every deploy. Accounts and enquiries on
     reserved test domains are counted apart so QA never reads as traction. */
  let dbMetrics: {
    registeredUsers: number;
    testAccounts: number;
    totalInquiries: number;
    testInquiries: number;
    persistedEvents: number;
    testAccountEvents: number;
    productionEventsByName: Record<string, number>;
  } | null = null;
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("127.0.0.1:1")) {
    try {
      const createdAt = {
        ...(fromMs !== undefined && Number.isFinite(fromMs) ? { gte: new Date(fromMs) } : {}),
        ...(toMs !== undefined && Number.isFinite(toMs) ? { lte: new Date(toMs) } : {}),
      };
      const testUser = testEmailWhere();
      const inRange = { createdAt };
      const [registeredUsers, testAccounts, totalInquiries, testInquiries, persistedEvents, testAccountEvents, grouped] =
        await Promise.all([
          prisma.user.count(),
          prisma.user.count({ where: testUser }),
          prisma.inquiry.count(),
          prisma.inquiry.count({ where: testUser }),
          prisma.analyticsEvent.count({ where: inRange }),
          prisma.analyticsEvent.count({ where: { ...inRange, user: { is: testUser } } }),
          prisma.analyticsEvent.groupBy({
            by: ["name"],
            where: { ...inRange, NOT: { user: { is: testUser } } },
            _count: { _all: true },
          }),
        ]);
      dbMetrics = {
        registeredUsers: registeredUsers - testAccounts,
        testAccounts,
        totalInquiries: totalInquiries - testInquiries,
        testInquiries,
        persistedEvents: persistedEvents - testAccountEvents,
        testAccountEvents,
        productionEventsByName: Object.fromEntries(grouped.map((g: { name: string; _count: { _all: number } }) => [g.name, g._count._all])),
      };
    } catch {
      dbMetrics = null;
    }
  }

  return NextResponse.json({
    success: true,
    summary,
    /* `summary` is this container's buffer since its last start; `dbMetrics`
       is the authoritative figure, with test accounts counted apart. */
    dataSources: { summary: "in-memory buffer (this container only)", dbMetrics: "PostgreSQL, test accounts excluded" },
    dbMetrics,
    kpis: TRACTION_KPI_DEFINITIONS,
  });
}
