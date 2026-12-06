import { createHash } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { REFRESH_TOKEN_MAX_AGE } from "@/lib/mobile-auth"
import { readLegacyRefreshTransitionConfig } from "@/lib/mobile-refresh-transition"

const hash = (token: string) => createHash("sha256").update(token).digest("hex")

export async function rememberRefreshToken(userId: string, token: string, transitionExpiresAt?: Date | null) {
  if (!readLegacyRefreshTransitionConfig(process.env).enabled) return
  await prisma.mobileRefreshToken.create({
    data: {
      tokenHash: hash(token),
      userId,
      expiresAt: transitionExpiresAt ?? new Date(Date.now() + REFRESH_TOKEN_MAX_AGE * 1000),
      legacyTransitionExpiresAt: transitionExpiresAt ?? undefined,
    },
  })
}

/** Atomically consumes one refresh token. Replays return null. */
export async function consumeRefreshToken(token: string) {
  const tokenHash = hash(token)
  return prisma.$transaction(async (tx) => {
    const record = await tx.mobileRefreshToken.findUnique({ where: { tokenHash } })
    if (!record || record.consumedAt || record.revokedAt || record.expiresAt <= new Date()) return null
    const updated = await tx.mobileRefreshToken.updateMany({
      where: { id: record.id, consumedAt: null, revokedAt: null },
      data: { consumedAt: new Date() },
    })
    return updated.count === 1 ? record : null
  })
}

/** Claims an untracked, verified pre-rollout token exactly once via the unique hash index. */
export async function claimLegacyRefreshToken(token: string, userId: string, expiresAt: Date): Promise<boolean> {
  try {
    await prisma.mobileRefreshToken.create({
      data: { tokenHash: hash(token), userId, expiresAt, consumedAt: new Date(), legacyTransitionExpiresAt: expiresAt },
    })
    return true
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return false
    throw error
  }
}

export async function linkReplacement(token: string, replacement: string) {
  await prisma.mobileRefreshToken.update({
    where: { tokenHash: hash(token) },
    data: { replacedByHash: hash(replacement) },
  })
}
