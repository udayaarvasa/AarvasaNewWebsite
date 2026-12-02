import { prisma } from "./prisma.ts"

/**
 * Before verified signup, anyone could create a password account for any
 * address. When Google later proves who owns that mailbox (Gmail or Google
 * Workspace, checked by the caller with googleControlsEmail), the Google
 * holder is the owner: mark the address verified and remove the unconfirmed
 * password, so a password someone else may have set stops working. The
 * account's data (listings, saved properties, role) is kept.
 *
 * Only accounts still unverified are touched, so a verified account's
 * password is never removed. Returns how many accounts were claimed (0 or 1).
 */
export async function claimLegacyPasswordAccount(email: string): Promise<number> {
  const { count } = await prisma.user.updateMany({
    where: { email: { equals: email, mode: "insensitive" }, password: { not: null }, emailVerified: null },
    data: { password: null, emailVerified: new Date() },
  })
  if (count > 0) console.info("[auth] legacy password account claimed by verified Google sign-in")
  return count
}
