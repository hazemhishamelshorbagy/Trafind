-- CreateEnum
CREATE TYPE "FuturesIndexKind" AS ENUM ('MARK_PRICE', 'PREMIUM_INDEX');

-- CreateTable
CREATE TABLE "futures_index_candles" (
    "id" BIGSERIAL NOT NULL,
    "symbol" VARCHAR(20) NOT NULL,
    "kind" "FuturesIndexKind" NOT NULL,
    "interval" "CandleInterval" NOT NULL,
    "openTime" TIMESTAMPTZ(3) NOT NULL,
    "open" DECIMAL(30,12) NOT NULL,
    "high" DECIMAL(30,12) NOT NULL,
    "low" DECIMAL(30,12) NOT NULL,
    "close" DECIMAL(30,12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "futures_index_candles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "open_interest" (
    "id" BIGSERIAL NOT NULL,
    "symbol" VARCHAR(20) NOT NULL,
    "time" TIMESTAMPTZ(3) NOT NULL,
    "openInterest" DECIMAL(30,12) NOT NULL,
    "openInterestValue" DECIMAL(30,12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "open_interest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "futures_index_candles_symbol_kind_interval_openTime_key" ON "futures_index_candles"("symbol", "kind", "interval", "openTime");

-- CreateIndex
CREATE UNIQUE INDEX "open_interest_symbol_time_key" ON "open_interest"("symbol", "time");
