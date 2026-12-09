-- CreateTable
CREATE TABLE "symbol_rules" (
    "id" SERIAL NOT NULL,
    "symbol" VARCHAR(20) NOT NULL,
    "marketType" "MarketType" NOT NULL,
    "status" VARCHAR(40) NOT NULL,
    "tickSize" DECIMAL(30,12) NOT NULL,
    "stepSize" DECIMAL(30,12) NOT NULL,
    "minQuantity" DECIMAL(30,12) NOT NULL,
    "maxQuantity" DECIMAL(30,12) NOT NULL,
    "minNotional" DECIMAL(30,12) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "symbol_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "symbol_rules_symbol_marketType_key" ON "symbol_rules"("symbol", "marketType");
