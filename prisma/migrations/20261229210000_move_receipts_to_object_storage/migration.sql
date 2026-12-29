ALTER TABLE "FinanceTransactionAttachment"
ALTER COLUMN "data" DROP NOT NULL;

ALTER TABLE "FinanceTransactionAttachment"
ADD COLUMN "storageKey" TEXT;
