ALTER TABLE "FinanceTransaction"
ADD COLUMN "importFingerprint" TEXT;

CREATE UNIQUE INDEX "FinanceTransaction_ownerId_importFingerprint_key"
ON "FinanceTransaction"("ownerId", "importFingerprint");
