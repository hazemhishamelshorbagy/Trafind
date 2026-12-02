-- CreateTable
CREATE TABLE "paper_equity_snapshots" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "candleOpenTime" TIMESTAMPTZ(3) NOT NULL,
    "cash" DECIMAL(30,12) NOT NULL,
    "assetQuantity" DECIMAL(30,12) NOT NULL,
    "markPrice" DECIMAL(30,12) NOT NULL,
    "equity" DECIMAL(30,12) NOT NULL,
    "realizedPnl" DECIMAL(30,12) NOT NULL,
    "unrealizedPnl" DECIMAL(30,12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paper_equity_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paper_equity_snapshots_accountId_candleOpenTime_idx" ON "paper_equity_snapshots"("accountId", "candleOpenTime" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "paper_equity_snapshots_accountId_candleOpenTime_key" ON "paper_equity_snapshots"("accountId", "candleOpenTime");

-- AddForeignKey
ALTER TABLE "paper_equity_snapshots" ADD CONSTRAINT "paper_equity_snapshots_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "paper_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
