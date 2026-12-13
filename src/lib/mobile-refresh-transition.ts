export const MAX_LEGACY_REFRESH_GRACE_SECONDS = 14 * 24 * 60 * 60

export type LegacyRefreshTransitionConfig = {
  enabled: boolean
  issuedBefore: number | null
  acceptUntil: number | null
}

export function readLegacyRefreshTransitionConfig(env: Record<string, string | undefined>): LegacyRefreshTransitionConfig {
  const issuedBefore = Number(env.AARVASA_MOBILE_REFRESH_LEGACY_IAT_BEFORE)
  const acceptUntil = Number(env.AARVASA_MOBILE_REFRESH_LEGACY_ACCEPT_UNTIL)
  return {
    enabled: env.AARVASA_MOBILE_REFRESH_ROTATION_ENABLED === "1",
    issuedBefore: Number.isSafeInteger(issuedBefore) && issuedBefore > 0 ? issuedBefore : null,
    acceptUntil: Number.isSafeInteger(acceptUntil) && acceptUntil > 0 ? acceptUntil : null,
  }
}

/** Returns the bounded lineage expiry for a verified pre-rotation token, or null. */
export function legacyRefreshTransitionExpiry(
  claims: { typ: string; issuedAt: number; expiresAt: number },
  config: LegacyRefreshTransitionConfig,
  nowSeconds = Math.floor(Date.now() / 1000),
): number | null {
  if (!config.enabled || claims.typ !== "refresh" || config.issuedBefore === null || config.acceptUntil === null) return null
  if (config.acceptUntil <= config.issuedBefore || config.acceptUntil - config.issuedBefore > MAX_LEGACY_REFRESH_GRACE_SECONDS) return null
  if (nowSeconds >= config.acceptUntil || claims.issuedAt >= config.issuedBefore || claims.expiresAt <= nowSeconds) return null
  return Math.min(claims.expiresAt, config.acceptUntil)
}
