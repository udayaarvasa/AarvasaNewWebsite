import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth-context"
import { createOtpChallenge, normalizeEmail, normalizePhone, type OtpChannel, type OtpPurpose } from "@/lib/otp"
import { authRateLimited, otpDestinationRateLimited, OTP_REQUEST_LIMIT } from "@/lib/rate-limit"

export async function POST(request: Request) {
  try {
    if (authRateLimited(request, "auth:otp:request", OTP_REQUEST_LIMIT)) return NextResponse.json({ error: "Too many OTP requests" }, { status: 429 })
    const body = await request.json()
    const channel = body?.channel as OtpChannel
    const purpose = body?.purpose as OtpPurpose
    if (!(channel === "sms" || channel === "email") || !(purpose === "login" || purpose === "verify-email")) return NextResponse.json({ error: "Invalid OTP request" }, { status: 400 })
    const user = await getAuthUser(request)
    if (purpose === "verify-email" && !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    if (purpose === "login" && channel !== "sms") return NextResponse.json({ error: "Email verification is not an email login method" }, { status: 400 })
    const destination = channel === "sms" ? normalizePhone(String(body?.destination ?? "")) : normalizeEmail(String(body?.destination ?? ""))
    if (!destination) return NextResponse.json({ error: channel === "sms" ? "Use an India or UAE international phone number" : "Use a valid email address" }, { status: 400 })
    if (otpDestinationRateLimited(channel, destination)) return NextResponse.json({ error: "Please wait before requesting another OTP" }, { status: 429 })
    if (process.env.OTP_DELIVERY_MODE !== "mock") return NextResponse.json({ success: false, error: "OTP delivery is not configured" }, { status: 503 })
    const result = await createOtpChallenge({ channel, purpose, destination, userId: user?.id })
    return NextResponse.json({ success: true, challengeId: result.challenge.id, expiresIn: 600, ...(process.env.NODE_ENV !== "production" ? { debugCode: result.code } : {}) })
  } catch (error) {
    console.error("[POST /api/auth/otp/request]", error)
    return NextResponse.json({ error: "Could not create OTP challenge" }, { status: 500 })
  }
}
