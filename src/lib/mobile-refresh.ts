import { createHash } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { REFRESH_TOKEN_MAX_AGE } from "@/lib/mobile-auth"

const hash = (token: string) => createHash("sha256").update(token).digest("hex")

export async function rememberRefreshToken(userId: string, token: string) {
  await prisma.mobileRefreshToken.create({
    data: {
      tokenHash: hash(token),
      userId,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_MAX_AGE * 1000),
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

export async function linkReplacement(token: string, replacement: string) {
  await prisma.mobileRefreshToken.update({
    where: { tokenHash: hash(token) },
    data: { replacedByHash: hash(replacement) },
  })
}
