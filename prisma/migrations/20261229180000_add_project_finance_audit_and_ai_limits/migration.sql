ALTER TABLE "FinanceTransaction"
ADD COLUMN "projectId" TEXT;

ALTER TABLE "FinanceTransaction"
ADD CONSTRAINT "FinanceTransaction_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "BusinessProject"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "FinanceTransaction_projectId_occurredAt_idx"
ON "FinanceTransaction"("projectId", "occurredAt");

CREATE TABLE "FinanceTransactionComment" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" VARCHAR(5000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceTransactionComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceTransactionComment_transactionId_createdAt_idx"
ON "FinanceTransactionComment"("transactionId", "createdAt");

ALTER TABLE "FinanceTransactionComment"
ADD CONSTRAINT "FinanceTransactionComment_transactionId_fkey"
FOREIGN KEY ("transactionId") REFERENCES "FinanceTransaction"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FinanceTransactionComment"
ADD CONSTRAINT "FinanceTransactionComment_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FinanceTransactionAttachment" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "contentType" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceTransactionAttachment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceTransactionAttachment_transactionId_createdAt_idx"
ON "FinanceTransactionAttachment"("transactionId", "createdAt");

ALTER TABLE "FinanceTransactionAttachment"
ADD CONSTRAINT "FinanceTransactionAttachment_transactionId_fkey"
FOREIGN KEY ("transactionId") REFERENCES "FinanceTransaction"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "FinanceTransactionAuditAction" AS ENUM ('CREATED', 'UPDATED', 'DELETED');

CREATE TABLE "FinanceTransactionAudit" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "actorId" TEXT,
    "action" "FinanceTransactionAuditAction" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceTransactionAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceTransactionAudit_transactionId_createdAt_idx"
ON "FinanceTransactionAudit"("transactionId", "createdAt");

CREATE INDEX "FinanceTransactionAudit_ownerId_workspaceId_createdAt_idx"
ON "FinanceTransactionAudit"("ownerId", "workspaceId", "createdAt");

ALTER TABLE "FinanceTransactionAudit"
ADD CONSTRAINT "FinanceTransactionAudit_actorId_fkey"
FOREIGN KEY ("actorId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AiRateLimit" (
    "userId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "AiRateLimit_pkey" PRIMARY KEY ("userId", "windowStart")
);

CREATE INDEX "AiRateLimit_windowStart_idx"
ON "AiRateLimit"("windowStart");

ALTER TABLE "AiRateLimit"
ADD CONSTRAINT "AiRateLimit_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
