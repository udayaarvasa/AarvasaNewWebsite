import { NextResponse } from "next/server";
import { processAnalyticsPayload } from "@/lib/analytics/ingest";
import { authRateLimited } from "@/lib/rate-limit";
import { getAuthUser } from "@/lib/auth-context";
import { prisma } from "@/lib/prisma";

const ANALYTICS_INGEST_LIMIT = { maxTokens: 60, refillRatePerSecond: 1 };

export async function POST(req: Request) {
  if (authRateLimited(req, "analytics-ingest", ANALYTICS_INGEST_LIMIT)) {
    return NextResponse.json({ success: false, error: "Too many events." }, { status: 429 });
  }

  const raw = await req.text();
  const result = processAnalyticsPayload(raw);
  if (!result.ok) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.status });
  }

  const user = await getAuthUser(req).catch(() => null);
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("127.0.0.1:1")) {
    await prisma.analyticsEvent
      .create({
        data: {
          name: result.event.name,
          project: result.event.props.project ?? null,
          city: result.event.props.city ?? null,
          category: result.event.props.category ?? null,
          bedrooms: result.event.props.bedrooms ?? null,
          surface: result.event.props.surface ?? null,
          journey: result.event.props.journey ?? null,
          via: result.event.props.via ?? null,
          step: result.event.props.step ?? null,
          count: result.event.props.count ?? null,
          userId: user?.id ?? null,
        },
      })
      .catch(() => {});
  }

  return NextResponse.json({ success: true, recorded: result.event.name }, { status: 202 });
}
