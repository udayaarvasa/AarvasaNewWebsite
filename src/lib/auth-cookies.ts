/** Auth.js / NextAuth cookies a sign-out must clear (base names; large sessions add .0, .1, … chunks). */
export const AUTH_COOKIES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
  "authjs.callback-url",
  "__Secure-authjs.callback-url",
  "authjs.csrf-token",
  "__Host-authjs.csrf-token",
  "__Secure-authjs.csrf-token",
] as const

/** True for an auth cookie or one of its numbered chunks (e.g. __Secure-authjs.session-token.0). */
export function isAuthCookie(name: string): boolean {
  return AUTH_COOKIES.some((base) => name === base || (name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1))))
}

/**
 * Browsers ignore a cookie whose name starts with __Secure- or __Host- unless
 * it carries the Secure attribute — a deletion included. Without it the real
 * session cookie survives and the visitor stays signed in.
 */
export function mustBeSecure(name: string): boolean {
  return name.startsWith("__Secure-") || name.startsWith("__Host-")
}
