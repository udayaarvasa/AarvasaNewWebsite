import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth-context"
import { prisma } from "@/lib/prisma"
import { issueTokens } from "@/lib/mobile-auth"
import { rememberRefreshToken } from "@/lib/mobile-refresh"
import { getOtpChallenge, verifyOtpChallenge } from "@/lib/otp"
import { authRateLimited, OTP_VERIFY_LIMIT } from "@/lib/rate-limit"

export async function POST(request: Request) {
  try {
    if (authRateLimited(request, "auth:otp:verify", OTP_VERIFY_LIMIT)) return NextResponse.json({ error: "Too many OTP attempts" }, { status: 429 })
    const body = await request.json()
    const challengeId = typeof body?.challengeId === "string" ? body.challengeId : ""
    const code = typeof body?.code === "string" ? body.code : ""
    if (!challengeId || !/^\d{6}$/.test(code)) return NextResponse.json({ error: "Invalid OTP" }, { status: 400 })
    const pending = await getOtpChallenge(challengeId)
    const caller = await getAuthUser(request)
    if (pending?.purpose === "verify-email" && (!caller || pending.userId !== caller.id || pending.channel !== "email")) return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    const challenge = await verifyOtpChallenge(challengeId, code)
    if (!challenge) return NextResponse.json({ error: "Invalid or expired OTP" }, { status: 401 })
    if (challenge.purpose === "verify-email") {
      if (!caller) return NextResponse.json({ error: "Authentication required" }, { status: 401 })
      const existing = await prisma.user.findUnique({ where: { email: challenge.destination }, select: { id: true } })
      if (existing && existing.id !== caller.id) return NextResponse.json({ error: "That email is already in use" }, { status: 409 })
      await prisma.user.update({ where: { id: caller.id }, data: { email: challenge.destination, emailVerified: new Date() } })
      return NextResponse.json({ success: true, verified: true })
    }
    if (challenge.channel !== "sms" || challenge.purpose !== "login") return NextResponse.json({ error: "Invalid OTP purpose" }, { status: 400 })
    let user = await prisma.user.findFirst({ where: { phone: challenge.destination } })
    if (!user) user = await prisma.user.create({ data: { phone: challenge.destination, name: "Aarvasa member", role: "USER" } })
    const tokens = await issueTokens({ id: user.id, email: user.email, name: user.name, role: user.role })
    await rememberRefreshToken(user.id, tokens.refreshToken)
    return NextResponse.json({ success: true, ...tokens, user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, emailVerified: user.emailVerified } })
  } catch (error) {
    console.error("[POST /api/auth/otp/verify]", error)
    return NextResponse.json({ error: "Could not verify OTP" }, { status: 500 })
  }
}
