import { createHash, randomUUID } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { REFRESH_TOKEN_MAX_AGE } from "@/lib/mobile-auth"
import { readLegacyRefreshTransitionConfig } from "@/lib/mobile-refresh-transition"

/**
 * Refresh-token ledger (only while AARVASA_MOBILE_REFRESH_ROTATION_ENABLED=1).
 *
 * Tokens are stored by SHA-256 hash, never raw. Every token belongs to a family:
 * one sign-in and every token rotated from it. A token may be spent once. If a
 * spent token comes back after the concurrency leeway, someone holds a copy
 * (the legitimate client already moved on), so the whole family is revoked and
 * that sign-in must authenticate again.
 */
export const hashRefreshToken = (token: string) => createHash("sha256").update(token).digest("hex")

/**
 * A spent token presented again within this window is treated as the same client
 * retrying (double-submitted request, app resumed twice), not as theft: the
 * request is refused without revoking the family. Later reuse is a replay.
 */
export const CONCURRENT_REFRESH_LEEWAY_MS = 10_000

export const newRefreshFamily = () => randomUUID()

export async function rememberRefreshToken(
  userId: string,
  token: string,
  transitionExpiresAt?: Date | null,
  familyId: string = newRefreshFamily(),
) {
  if (!readLegacyRefreshTransitionConfig(process.env).enabled) return
  await prisma.mobileRefreshToken.create({
    data: {
      tokenHash: hashRefreshToken(token),
      userId,
      familyId,
      expiresAt: transitionExpiresAt ?? new Date(Date.now() + REFRESH_TOKEN_MAX_AGE * 1000),
      legacyTransitionExpiresAt: transitionExpiresAt ?? undefined,
    },
  })
}

type StoredRefresh = NonNullable<Awaited<ReturnType<typeof prisma.mobileRefreshToken.findUnique>>>

export type ConsumeResult =
  | { status: "consumed"; record: StoredRefresh }
  /** No ledger row: a pre-rotation token (may qualify for the legacy window). */
  | { status: "untracked" }
  /** Revoked, expired, or belonging to another user. */
  | { status: "invalid" }
  /** Spent moments ago by the same client; refused, family kept. */
  | { status: "concurrent" }
  /** Spent earlier and presented again; the family has been revoked. */
  | { status: "replayed"; familyId: string }

/**
 * Atomically spends one refresh token. The single conditional UPDATE is the
 * authority: of any number of simultaneous requests exactly one matches it.
 * Every loser is classified afterwards from the row it lost to.
 */
export async function consumeRefreshToken(token: string, userId: string, now = new Date()): Promise<ConsumeResult> {
  const tokenHash = hashRefreshToken(token)
  const spent = await prisma.mobileRefreshToken.updateMany({
    where: { tokenHash, userId, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  })
  const record = await prisma.mobileRefreshToken.findUnique({ where: { tokenHash } })
  if (spent.count === 1 && record) return { status: "consumed", record }
  if (!record) return { status: "untracked" }
  if (record.userId !== userId || record.revokedAt || record.expiresAt <= now || !record.consumedAt) return { status: "invalid" }
  if (now.getTime() - record.consumedAt.getTime() < CONCURRENT_REFRESH_LEEWAY_MS) return { status: "concurrent" }
  await revokeRefreshFamily(record.familyId, now)
  return { status: "replayed", familyId: record.familyId }
}

/** Revokes every live token of one sign-in in a single statement. Returns the count. */
export async function revokeRefreshFamily(familyId: string, now = new Date()) {
  const result = await prisma.mobileRefreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: now },
  })
  return result.count
}

/** Claims an untracked, verified pre-rollout token exactly once via the unique hash index. */
export async function claimLegacyRefreshToken(token: string, userId: string, expiresAt: Date): Promise<{ familyId: string } | null> {
  const familyId = newRefreshFamily()
  try {
    await prisma.mobileRefreshToken.create({
      data: { tokenHash: hashRefreshToken(token), userId, familyId, expiresAt, consumedAt: new Date(), legacyTransitionExpiresAt: expiresAt },
    })
    return { familyId }
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return null
    throw error
  }
}

export async function linkReplacement(token: string, replacement: string) {
  await prisma.mobileRefreshToken.update({
    where: { tokenHash: hashRefreshToken(token) },
    data: { replacedByHash: hashRefreshToken(replacement) },
  })
}

/**
 * Logout: ends the sign-in the presented refresh token belongs to. A tracked
 * token revokes its whole family. An untracked (pre-rotation) token is recorded
 * as revoked, so it can no longer be claimed through the legacy window.
 * Idempotent: logging out twice is not an error.
 */
export async function revokeRefreshTokenOnLogout(token: string, userId: string, expiresAt: Date, now = new Date()) {
  const tokenHash = hashRefreshToken(token)
  const record = await prisma.mobileRefreshToken.findUnique({ where: { tokenHash } })
  if (record) {
    if (record.userId !== userId) return 0
    return revokeRefreshFamily(record.familyId, now)
  }
  try {
    await prisma.mobileRefreshToken.create({
      data: { tokenHash, userId, familyId: newRefreshFamily(), expiresAt, consumedAt: now, revokedAt: now },
    })
    return 1
  } catch (error) {
    // Lost a race with a refresh or another logout of the same token: revoke what won.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const winner = await prisma.mobileRefreshToken.findUnique({ where: { tokenHash } })
      return winner && winner.userId === userId ? revokeRefreshFamily(winner.familyId, now) : 0
    }
    throw error
  }
}

/** Ends every sign-in of the user (logout everywhere). */
export async function revokeAllRefreshTokens(userId: string, now = new Date()) {
  const result = await prisma.mobileRefreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  })
  return result.count
}

/**
 * Closes the logout/refresh race. A refresh stores its replacement and then asks
 * whether the family was revoked meanwhile (logout or replay). Under READ
 * COMMITTED either the revoking UPDATE saw the new row, or this read sees the
 * revoked parent; in both cases the replacement does not survive.
 */
export async function familyWasRevoked(familyId: string) {
  return (await prisma.mobileRefreshToken.count({ where: { familyId, revokedAt: { not: null } } })) > 0
}
