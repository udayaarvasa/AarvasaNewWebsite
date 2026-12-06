import { createHash, randomInt } from "node:crypto"
import { prisma } from "@/lib/prisma"

export type OtpChannel = "sms" | "email"
export type OtpPurpose = "login" | "verify-email"
export const OTP_TTL_MS = 10 * 60 * 1000
export const OTP_MAX_ATTEMPTS = 5

export function normalizePhone(value: string) {
  const compact = value.replace(/[\s().-]/g, "")
  if (!/^\+\d{8,15}$/.test(compact)) return null
  if (!(compact.startsWith("+91") || compact.startsWith("+971"))) return null
  return compact
}

export function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null
}

const hashCode = (challengeId: string, code: string) => createHash("sha256").update(`${challengeId}:${code}`).digest("hex")

export async function createOtpChallenge(input: { channel: OtpChannel; purpose: OtpPurpose; destination: string; userId?: string }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const challenge = await prisma.otpChallenge.create({
    data: {
      channel: input.channel,
      purpose: input.purpose,
      destination: input.destination,
      codeHash: hashCode("pending", code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      userId: input.userId,
    },
  })
  const corrected = await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { codeHash: hashCode(challenge.id, code) } })
  return { challenge: corrected, code }
}

export async function verifyOtpChallenge(id: string, code: string) {
  const challenge = await prisma.otpChallenge.findUnique({ where: { id } })
  if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date() || challenge.attempts >= OTP_MAX_ATTEMPTS) return null
  if (hashCode(id, code) !== challenge.codeHash) {
    await prisma.otpChallenge.update({ where: { id }, data: { attempts: { increment: 1 } } })
    return null
  }
  await prisma.otpChallenge.update({ where: { id }, data: { consumedAt: new Date() } })
  return challenge
}

export async function getOtpChallenge(id: string) {
  return prisma.otpChallenge.findUnique({ where: { id } })
}
