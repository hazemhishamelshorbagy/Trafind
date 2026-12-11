-- CreateTable
CREATE TABLE "paper_skipped_orders" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "candleOpenTime" TIMESTAMPTZ(3) NOT NULL,
    "action" "PaperSignalAction" NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "signalReason" VARCHAR(200),
    "signalOpenTime" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paper_skipped_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paper_skipped_orders_candleOpenTime_idx" ON "paper_skipped_orders"("candleOpenTime" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "paper_skipped_orders_accountId_candleOpenTime_key" ON "paper_skipped_orders"("accountId", "candleOpenTime");

-- AddForeignKey
ALTER TABLE "paper_skipped_orders" ADD CONSTRAINT "paper_skipped_orders_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "paper_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

