import { NextResponse } from "next/server"
import { authRateLimited, AUTH_REFRESH_LIMIT } from "@/lib/rate-limit"
import { bearerFromRequest, verifyMobileToken } from "@/lib/mobile-auth"
import { revokeAllRefreshTokens, revokeRefreshTokenOnLogout } from "@/lib/mobile-refresh"
import { readLegacyRefreshTransitionConfig } from "@/lib/mobile-refresh-transition"
import { mobileLogoutSchema } from "@/lib/validations/auth"

/**
 * POST /api/mobile/auth/logout — end this sign-in on the server.
 *
 * Authenticated: needs `Authorization: Bearer <accessToken>` and, in the body,
 * the refresh token of the same account. With rotation on, that token's family
 * (this sign-in and every token rotated from it) is revoked, or every sign-in
 * of the account with `allDevices: true`. With rotation off, refresh tokens are
 * stateless and there is nothing to revoke: the call succeeds with revoked 0 and
 * never touches the database, so it is safe before the rotation migration.
 * Access tokens stay valid until they expire (at most one hour).
 */
export async function POST(req: Request) {
  try {
    if (authRateLimited(req, "auth:logout", AUTH_REFRESH_LIMIT)) {
      return NextResponse.json({ success: false, error: "Too many attempts. Please try again shortly." }, { status: 429 })
    }
    const bearer = bearerFromRequest(req)
    const access = bearer ? await verifyMobileToken(bearer, "access") : null
    if (!access) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })

    const parsed = mobileLogoutSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const refresh = await verifyMobileToken(parsed.data.refreshToken, "refresh")
    // A refresh token of another account (or a forged one) is never revoked through this session.
    if (!refresh || refresh.sub !== access.sub) {
      return NextResponse.json({ success: false, error: "Invalid refresh token" }, { status: 400 })
    }

    if (!readLegacyRefreshTransitionConfig(process.env).enabled) {
      return NextResponse.json({ success: true, revoked: 0, rotation: "disabled" })
    }
    const revoked = parsed.data.allDevices
      ? await revokeAllRefreshTokens(access.sub)
      : await revokeRefreshTokenOnLogout(parsed.data.refreshToken, access.sub, new Date(refresh.expiresAt * 1000))
    return NextResponse.json({ success: true, revoked })
  } catch (err) {
    console.error("[POST /api/mobile/auth/logout]", err)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}
