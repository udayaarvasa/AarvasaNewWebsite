-- One-time refresh-token records. Existing sessions are not invalidated until
-- their next refresh; new login/refresh responses enter this rotation ledger.
CREATE TABLE "MobileRefreshToken" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "legacyTransitionExpiresAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "replacedByHash" TEXT,
  "familyId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MobileRefreshToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MobileRefreshToken_tokenHash_key" ON "MobileRefreshToken"("tokenHash");
-- Every token descends from one sign-in; reuse of a spent token revokes the whole family.
CREATE INDEX "MobileRefreshToken_familyId_idx" ON "MobileRefreshToken"("familyId");
CREATE INDEX "MobileRefreshToken_userId_expiresAt_idx" ON "MobileRefreshToken"("userId", "expiresAt");
ALTER TABLE "MobileRefreshToken" ADD CONSTRAINT "MobileRefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
