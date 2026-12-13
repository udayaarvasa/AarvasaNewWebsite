import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { authRateLimited, AUTH_REFRESH_LIMIT } from "@/lib/rate-limit"
import { issueTokens, verifyMobileToken } from "@/lib/mobile-auth"
import { claimLegacyRefreshToken, consumeRefreshToken, familyWasRevoked, linkReplacement, newRefreshFamily, rememberRefreshToken, revokeRefreshFamily } from "@/lib/mobile-refresh"
import { legacyRefreshTransitionExpiry, readLegacyRefreshTransitionConfig } from "@/lib/mobile-refresh-transition"
import { mobileRefreshSchema } from "@/lib/validations/auth"

// POST /api/mobile/auth/refresh — trade a refresh token for a fresh pair
export async function POST(req: Request) {
  try {
    if (authRateLimited(req, "auth:refresh", AUTH_REFRESH_LIMIT)) {
      return NextResponse.json(
        { success: false, error: "Too many attempts. Please try again shortly." },
        { status: 429 }
      )
    }

    const body = await req.json()
    const parsed = mobileRefreshSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const claims = await verifyMobileToken(parsed.data.refreshToken, "refresh")
    if (!claims) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired refresh token" },
        { status: 401 }
      )
    }

    const transition = readLegacyRefreshTransitionConfig(process.env)
    const invalid = () => NextResponse.json({ success: false, error: "Invalid or expired refresh token" }, { status: 401 })
    let transitionExpiresAt: Date | null = null
    let familyId: string = newRefreshFamily()
    if (transition.enabled) {
      const spent = await consumeRefreshToken(parsed.data.refreshToken, claims.sub)
      if (spent.status === "concurrent") {
        // The same token was just spent by a parallel request from this client.
        // Refuse without ending the sign-in; the client keeps the winner's tokens.
        return NextResponse.json(
          { success: false, error: "A refresh for this session is already in progress", code: "refresh_in_progress" },
          { status: 409 }
        )
      }
      if (spent.status === "replayed") {
        console.warn("[POST /api/mobile/auth/refresh] refresh token reuse; family revoked", { userId: claims.sub })
        return NextResponse.json(
          { success: false, error: "This session has ended. Please sign in again.", code: "refresh_reuse_detected" },
          { status: 401 }
        )
      }
      if (spent.status === "invalid") return invalid()
      if (spent.status === "untracked") {
        const expiry = legacyRefreshTransitionExpiry(claims, transition)
        const claimed = expiry === null ? null : await claimLegacyRefreshToken(parsed.data.refreshToken, claims.sub, new Date(expiry * 1000))
        if (!claimed || expiry === null) return invalid()
        transitionExpiresAt = new Date(expiry * 1000)
        familyId = claimed.familyId
      } else {
        familyId = spent.record.familyId
        if (spent.record.legacyTransitionExpiresAt) {
          if (spent.record.legacyTransitionExpiresAt <= new Date()) return invalid()
          transitionExpiresAt = spent.record.legacyTransitionExpiresAt
        }
      }
    }

    // Re-read the user rather than trusting the claims: this is the point where
    // a deleted account or a changed role takes effect on a long-lived session.
    const user = await prisma.user.findUnique({ where: { id: claims.sub } })
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired refresh token" },
        { status: 401 }
      )
    }

    const refreshTokenMaxAge = transitionExpiresAt
      ? Math.floor((transitionExpiresAt.getTime() - Date.now()) / 1000)
      : undefined
    if (refreshTokenMaxAge !== undefined && refreshTokenMaxAge <= 0) {
      return NextResponse.json({ success: false, error: "Invalid or expired refresh token" }, { status: 401 })
    }
    const tokens = await issueTokens({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    }, { refreshTokenMaxAge })
    await rememberRefreshToken(user.id, tokens.refreshToken, transitionExpiresAt, familyId)
    if (transition.enabled) {
      await linkReplacement(parsed.data.refreshToken, tokens.refreshToken)
      if (await familyWasRevoked(familyId)) {
        await revokeRefreshFamily(familyId)
        return invalid()
      }
    }

    return NextResponse.json({
      success: true,
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
        image: user.image,
        phone: user.phone,
      },
    })
  } catch (err) {
    console.error("[POST /api/mobile/auth/refresh]", err)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}
