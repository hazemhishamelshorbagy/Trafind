-- CreateEnum
CREATE TYPE "PortfolioIdea" AS ENUM ('WEEKLY_LONG_SHORT', 'NEW_LISTING_SHORT');

-- AlterTable
ALTER TABLE "paper_accounts" ADD COLUMN     "portfolioId" UUID;

-- CreateTable
CREATE TABLE "portfolios" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "idea" "PortfolioIdea" NOT NULL,
    "status" "PaperAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "capitalPerCoin" DECIMAL(30,12) NOT NULL,
    "startsAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "futures_contracts" (
    "symbol" VARCHAR(20) NOT NULL,
    "underlyingType" VARCHAR(20) NOT NULL,
    "underlyingSubTypes" VARCHAR(40)[],
    "onboardAt" TIMESTAMPTZ(3) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "firstSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "futures_contracts_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "futures_universe" (
    "id" SERIAL NOT NULL,
    "chosenAt" TIMESTAMPTZ(3) NOT NULL,
    "rank" INTEGER NOT NULL,
    "symbol" VARCHAR(20) NOT NULL,
    "medianVolume" DECIMAL(30,12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "futures_universe_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portfolios_name_key" ON "portfolios"("name");

-- CreateIndex
CREATE INDEX "futures_contracts_onboardAt_idx" ON "futures_contracts"("onboardAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "futures_universe_chosenAt_rank_key" ON "futures_universe"("chosenAt", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "futures_universe_chosenAt_symbol_key" ON "futures_universe"("chosenAt", "symbol");

-- CreateIndex
CREATE INDEX "paper_accounts_portfolioId_idx" ON "paper_accounts"("portfolioId");

-- AddForeignKey
ALTER TABLE "paper_accounts" ADD CONSTRAINT "paper_accounts_portfolioId_fkey" FOREIGN KEY ("portfolioId") REFERENCES "portfolios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

