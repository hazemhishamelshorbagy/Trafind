-- CreateEnum
CREATE TYPE "NewsProvider" AS ENUM ('FEDERAL_RESERVE', 'SEC', 'CFTC', 'GDELT');

-- CreateTable
CREATE TABLE "news_items" (
    "id" BIGSERIAL NOT NULL,
    "provider" "NewsProvider" NOT NULL,
    "source" VARCHAR(120) NOT NULL,
    "title" VARCHAR(500) NOT NULL,
    "url" VARCHAR(1000) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL,
    "availableAt" TIMESTAMPTZ(3) NOT NULL,
    "symbols" VARCHAR(20)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "news_items_url_key" ON "news_items"("url");

-- CreateIndex
CREATE INDEX "news_items_publishedAt_idx" ON "news_items"("publishedAt" DESC);

-- CreateIndex
CREATE INDEX "news_items_provider_availableAt_idx" ON "news_items"("provider", "availableAt" DESC);
