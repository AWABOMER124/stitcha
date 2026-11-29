CREATE TABLE "business_mobile_sessions" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "authVersion" INTEGER NOT NULL,
 "accessHash" TEXT NOT NULL UNIQUE, "refreshHash" TEXT NOT NULL UNIQUE,
 "accessExpiresAt" TIMESTAMP(3) NOT NULL, "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
 "revokedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "business_mobile_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "business_mobile_sessions_userId_idx" ON "business_mobile_sessions"("userId");
CREATE INDEX "business_mobile_sessions_refreshExpiresAt_idx" ON "business_mobile_sessions"("refreshExpiresAt");
