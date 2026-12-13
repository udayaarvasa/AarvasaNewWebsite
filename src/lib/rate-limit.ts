import { isRateLimited } from "./ai/rate-limiter.ts"

/**
 * Per-IP throttling for the public auth endpoints.
 *
 * These were fine unthrottled while they sat behind a browser session, but as
 * public token endpoints they are a credential-stuffing target.
 *
 * Caveat: the underlying bucket store is in-memory, so limits apply per server
 * instance. Behind a multi-instance deployment an attacker gets the limit
 * multiplied by the instance count — still a large reduction, but move this to
 * a shared store (Redis/Upstash) if abuse becomes real.
 */

/** ~10 sign-in attempts per IP per 15 minutes. */
export const AUTH_LOGIN_LIMIT = { maxTokens: 10, refillRatePerSecond: 10 / 900 }

/** ~5 new accounts per IP per hour. */
export const AUTH_REGISTER_LIMIT = { maxTokens: 5, refillRatePerSecond: 5 / 3600 }

/** ~10 listing inquiries per address per hour: anonymous, and each one is a stored lead. */
export const INQUIRY_LIMIT = { maxTokens: 10, refillRatePerSecond: 10 / 3600 }

/** Refresh is legitimate and frequent, so it gets much more headroom. */
export const AUTH_REFRESH_LIMIT = { maxTokens: 60, refillRatePerSecond: 60 / 3600 }

/** OTP requests: five per IP per fifteen minutes. */
export const OTP_REQUEST_LIMIT = { maxTokens: 5, refillRatePerSecond: 5 / 900 }
/** OTP verification attempts: ten per IP per fifteen minutes. */
export const OTP_VERIFY_LIMIT = { maxTokens: 10, refillRatePerSecond: 10 / 900 }
/** One delivery request per destination per minute, per app instance. */
export const OTP_DESTINATION_LIMIT = { maxTokens: 1, refillRatePerSecond: 1 / 60 }

/** ~20 password attempts per account per 15 minutes, whatever address they come from. */
export const AUTH_ACCOUNT_LIMIT = { maxTokens: 20, refillRatePerSecond: 20 / 900 }

/**
 * How many proxies in front of the app append to X-Forwarded-For and can be
 * trusted to. Each appends the address it received the request from, so the
 * caller is the entry that many places from the end; everything to its left
 * was sent by the caller and is not evidence of anything.
 *
 * Production ECS sits behind CloudFront (ALL_VIEWER origin request policy) and
 * an ALB in append mode, so it sees "<caller-supplied...>, <viewer>, <edge>"
 * and should run with AARVASA_TRUSTED_PROXY_HOPS=2. Unset or invalid keeps the
 * historical leftmost-entry behaviour, which a caller can forge.
 */
export function trustedProxyHops(value = process.env.AARVASA_TRUSTED_PROXY_HOPS): number {
  if (!value || !/^[1-9]$/.test(value)) return 0
  return Number(value)
}

/** Client IP for throttling, read from the right by the trusted hop count. */
export function clientIp(req: Request, hops = trustedProxyHops()): string {
  const forwarded = req.headers.get("x-forwarded-for")
  if (forwarded) {
    const entries = forwarded.split(",").map((e) => e.trim()).filter(Boolean)
    if (entries.length) return entries[hops ? Math.max(0, entries.length - hops) : 0]!
  }
  return req.headers.get("x-real-ip") ?? "unknown"
}

export function authRateLimited(
  req: Request,
  scope: string,
  config: { maxTokens: number; refillRatePerSecond: number }
): boolean {
  return isRateLimited(`${scope}:${clientIp(req)}`, config)
}

export function otpDestinationRateLimited(channel: string, destination: string): boolean {
  return isRateLimited(`auth:otp:destination:${channel}:${destination}`, OTP_DESTINATION_LIMIT)
}

/**
 * Web password sign-in budget: per address and, independently, per account, so
 * a forged or rotating address still cannot hammer one account. Both stores are
 * in-memory and per server instance (see above).
 */
export function passwordSignInThrottled(req: Request | undefined, email: string): boolean {
  const account = isRateLimited(`auth:web-login:account:${email.trim().toLowerCase()}`, AUTH_ACCOUNT_LIMIT)
  const address = req ? authRateLimited(req, "auth:web-login", AUTH_LOGIN_LIMIT) : false
  return account || address
}
