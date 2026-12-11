-- CreateTable
CREATE TABLE "research_batches" (
    "id" VARCHAR(40) NOT NULL,
    "origin" VARCHAR(20) NOT NULL,
    "template" VARCHAR(80) NOT NULL,
    "axes" JSONB NOT NULL,
    "plannedOn" VARCHAR(10) NOT NULL,
    "market" "MarketType" NOT NULL,
    "family" VARCHAR(20) NOT NULL,
    "idea" TEXT NOT NULL,
    "periodStart" VARCHAR(10) NOT NULL,
    "periodEnd" VARCHAR(10) NOT NULL,
    "runStatus" VARCHAR(10) NOT NULL,
    "runAt" TIMESTAMPTZ(3),
    "runError" TEXT,
    "trialsCounted" INTEGER,
    "refused" JSONB NOT NULL,
    "duplicates" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "research_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_trials" (
    "id" VARCHAR(20) NOT NULL,
    "batchId" VARCHAR(40) NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "spec" JSONB NOT NULL,
    "neighbours" VARCHAR(20)[],
    "verdict" VARCHAR(10) NOT NULL,
    "reasons" TEXT[],
    "sample" INTEGER,
    "netDouble" DECIMAL(30,12),
    "signalNetDouble" DECIMAL(30,12),
    "deflatedSharpe" DOUBLE PRECISION,
    "holmP" DOUBLE PRECISION,
    "noProfitShare" DOUBLE PRECISION,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "research_trials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "research_trials_batchId_idx" ON "research_trials"("batchId");

-- AddForeignKey
ALTER TABLE "research_trials" ADD CONSTRAINT "research_trials_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "research_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

