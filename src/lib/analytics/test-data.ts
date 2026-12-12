/**
 * Test-data separation for traction reporting (AAR-035).
 *
 * KPIs must count real people. QA and automation accounts use reserved
 * domains (RFC 2606 / RFC 6761) — `.test`, `.example`, `.invalid`,
 * `.localhost`, `example.com/net/org` — so any address on one of them is
 * treated as test data and reported separately rather than as traction.
 */

export const TEST_EMAIL_SUFFIXES = [
  ".test",
  ".example",
  ".invalid",
  ".localhost",
  "@example.com",
  "@example.net",
  "@example.org",
] as const;

export function isTestEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return TEST_EMAIL_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

/** Prisma `where` fragment matching an email on a reserved test domain. */
export function testEmailWhere(): { OR: { email: { endsWith: string; mode: "insensitive" } }[] } {
  return { OR: TEST_EMAIL_SUFFIXES.map((suffix) => ({ email: { endsWith: suffix, mode: "insensitive" as const } })) };
}
