CREATE TYPE "UsageStatus" AS ENUM ('RESERVED', 'COMPLETED', 'REJECTED', 'UNKNOWN');

CREATE TABLE "GatewayKey" (
    "id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "tokenBudget" INTEGER NOT NULL CHECK ("tokenBudget" > 0),
    "usedTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("usedTokens" >= 0),
    "reservedTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("reservedTokens" >= 0),
    "disabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GatewayKey_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UsageLog" (
    "id" UUID NOT NULL,
    "keyId" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "status" "UsageStatus" NOT NULL DEFAULT 'RESERVED',
    "reservedTokens" INTEGER NOT NULL CHECK ("reservedTokens" > 0),
    "inputTokens" INTEGER CHECK ("inputTokens" >= 0),
    "outputTokens" INTEGER CHECK ("outputTokens" >= 0),
    "costNanodollars" BIGINT CHECK ("costNanodollars" >= 0),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "UsageLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UsageLog_keyId_fkey" FOREIGN KEY ("keyId")
        REFERENCES "GatewayKey"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GatewayKey_secretHash_key" ON "GatewayKey"("secretHash");
CREATE INDEX "UsageLog_keyId_status_idx" ON "UsageLog"("keyId", "status");
