import { NextResponse } from "next/server";
import { bearerFromRequest } from "@/lib/mobile-auth";
import { getAuthUser } from "@/lib/auth-context";
import { authRateLimited } from "@/lib/rate-limit";
import { createProtectedMediaUrl, protectedMediaKey } from "@/lib/media/cloudfront-signed-url";
import { PROTECTED_MEDIA_KEYS } from "@/lib/media/cloudfront-signed-url";
import { prisma } from "@/lib/prisma";
import { MEDIA_KEY_PATTERN } from "../../../../../shared/media-contract.ts";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
const SIGN_LIMIT = { maxTokens: 30, refillRatePerSecond: 30 / 60 };

// POST /api/media/signed-url — authenticate a web session or native bearer
// token, then mint a five-minute URL for one exact released model key.
export async function POST(req: Request) {
  if (process.env.AARVASA_CLOUDFRONT_SIGNER_ENABLED !== "1") {
    return NextResponse.json({ error: "Protected media is unavailable" }, { status: 404, headers: NO_STORE });
  }
  if (authRateLimited(req, "media:signed-url", SIGN_LIMIT)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: NO_STORE });
  }

  const bearer = bearerFromRequest(req);
  if (!bearer) {
    const origin = req.headers.get("origin");
    let requestOrigin = "";
    try { requestOrigin = new URL(req.url).origin; } catch { /* invalid request URL */ }
    if (!origin || origin !== requestOrigin) {
      return NextResponse.json({ error: "Request origin is not allowed" }, { status: 403, headers: NO_STORE });
    }
  }

  const caller = await getAuthUser(req);
  if (!caller) return NextResponse.json({ error: "Authentication required" }, { status: 401, headers: NO_STORE });

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE }); }
  const inputPath = (body as { path?: unknown } | null)?.path;
  const path = protectedMediaKey(inputPath) ?? (typeof inputPath === "string" && MEDIA_KEY_PATTERN.test(inputPath) ? inputPath : null);
  if (!path) return NextResponse.json({ error: "Media is unavailable" }, { status: 404, headers: NO_STORE });

  // Other media keys are signed only while their exact GLB remains a public,
  // reviewed, published model. Upload and review objects never qualify.
  if (!PROTECTED_MEDIA_KEYS.has(path)) {
    const parts = path.split("/");
    const entryFile = parts.pop()!;
    const storageKey = parts.join("/");
    const mediaId = parts[1];
    if (!entryFile.toLowerCase().endsWith(".glb") || !mediaId || parts[0] !== "m") {
      return NextResponse.json({ error: "Media is unavailable" }, { status: 404, headers: NO_STORE });
    }
    const published = await prisma.mediaAsset.findFirst({
      where: {
        id: mediaId,
        storageKey,
        entryFile,
        kind: "MODEL",
        format: "GLB",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        provenance: { not: "INTERNAL_TEST" },
      },
      select: { id: true },
    });
    if (!published) return NextResponse.json({ error: "Media is unavailable" }, { status: 404, headers: NO_STORE });
  }

  try {
    const signed = await createProtectedMediaUrl(path);
    return NextResponse.json(signed, { status: 200, headers: NO_STORE });
  } catch (error) {
    console.error("[POST /api/media/signed-url] signer unavailable", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Protected media is unavailable" }, { status: 503, headers: NO_STORE });
  }
}
