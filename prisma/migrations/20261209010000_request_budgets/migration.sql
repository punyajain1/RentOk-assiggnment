BEGIN;

-- Keep the former token-budget fields for existing keys and usage records.
ALTER TABLE "GatewayKey"
    ALTER COLUMN "tokenBudget" DROP NOT NULL,
    ALTER COLUMN "usedTokens" DROP NOT NULL,
    ALTER COLUMN "usedTokens" DROP DEFAULT,
    ALTER COLUMN "reservedTokens" DROP NOT NULL,
    ALTER COLUMN "reservedTokens" DROP DEFAULT,
    ADD COLUMN "requestBudget" INTEGER NOT NULL DEFAULT 10 CHECK ("requestBudget" > 0),
    ADD COLUMN "usedRequests" INTEGER NOT NULL DEFAULT 0 CHECK ("usedRequests" >= 0),
    ADD COLUMN "reservedRequests" INTEGER NOT NULL DEFAULT 0 CHECK ("reservedRequests" >= 0);

UPDATE "GatewayKey" SET "requestBudget" = 2 WHERE "label" = 'demo-a';
ALTER TABLE "GatewayKey" ALTER COLUMN "requestBudget" DROP DEFAULT;

ALTER TABLE "UsageLog" ALTER COLUMN "reservedTokens" DROP NOT NULL;

COMMIT;
