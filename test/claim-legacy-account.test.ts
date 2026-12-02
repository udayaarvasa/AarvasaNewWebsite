import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/lib/prisma.ts";
import { claimLegacyPasswordAccount } from "../src/lib/claim-legacy-account.ts";

test("a verified Google sign-in claims only an unverified password account, removing its password", async () => {
  const calls: unknown[] = [];
  const original = prisma.user.updateMany;
  (prisma.user as unknown as { updateMany: unknown }).updateMany = async (args: unknown) => { calls.push(args); return { count: 1 }; };
  try {
    assert.equal(await claimLegacyPasswordAccount("owner@gmail.com"), 1);
  } finally {
    (prisma.user as unknown as { updateMany: unknown }).updateMany = original;
  }
  const { where, data } = calls[0] as { where: Record<string, unknown>; data: Record<string, unknown> };
  // Never touches a verified account, or one without a password.
  assert.deepEqual(where, { email: { equals: "owner@gmail.com", mode: "insensitive" }, password: { not: null }, emailVerified: null });
  assert.equal(data.password, null);
  assert.ok(data.emailVerified instanceof Date);
});
