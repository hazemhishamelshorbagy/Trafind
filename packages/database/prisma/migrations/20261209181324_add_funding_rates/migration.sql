-- CreateTable
CREATE TABLE "funding_rates" (
    "id" BIGSERIAL NOT NULL,
    "symbol" VARCHAR(20) NOT NULL,
    "fundingTime" TIMESTAMPTZ(3) NOT NULL,
    "fundingRate" DECIMAL(10,8) NOT NULL,
    "markPrice" DECIMAL(30,12),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funding_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "funding_rates_symbol_fundingTime_key" ON "funding_rates"("symbol", "fundingTime");
