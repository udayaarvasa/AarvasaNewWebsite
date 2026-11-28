import { NextResponse } from "next/server";
import { sanitizeFunnelEvent } from "@/lib/analytics/funnel";
import { recordFunnelEvent } from "@/lib/analytics/store";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: unknown; props?: unknown };
    if (typeof body?.name !== "string") {
      return NextResponse.json({ success: false, error: "Invalid event" }, { status: 400 });
    }
    const props = body.props && typeof body.props === "object" ? (body.props as Record<string, unknown>) : {};
    const sanitized = sanitizeFunnelEvent(body.name, props);
    if (!sanitized) {
      return NextResponse.json({ success: false, error: "Unsupported event" }, { status: 400 });
    }
    recordFunnelEvent(sanitized);
    return NextResponse.json({ success: true, recorded: sanitized.name }, { status: 202 });
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }
}
