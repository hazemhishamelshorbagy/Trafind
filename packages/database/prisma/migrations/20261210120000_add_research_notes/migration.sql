-- CreateEnum
CREATE TYPE "ResearchNoteKind" AS ENUM ('SOURCE', 'LESSON', 'IDEA');

-- CreateEnum
CREATE TYPE "ResearchReading" AS ENUM ('MAIN_PARTS', 'ABSTRACT', 'OWN_WORK');

-- CreateEnum
CREATE TYPE "ResearchEvidence" AS ENUM ('GOOD', 'MIXED', 'WEAK');

-- CreateEnum
CREATE TYPE "ResearchIdeaStatus" AS ENUM ('PROPOSED', 'POSTPONED', 'FAILED', 'PAPER_TRADING');

-- CreateTable
CREATE TABLE "research_notes" (
    "id" SERIAL NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "kind" "ResearchNoteKind" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "titleAr" VARCHAR(200) NOT NULL,
    "summary" TEXT NOT NULL,
    "summaryAr" TEXT NOT NULL,
    "limits" TEXT NOT NULL,
    "limitsAr" TEXT NOT NULL,
    "evidence" "ResearchEvidence" NOT NULL,
    "reading" "ResearchReading" NOT NULL,
    "ideaStatus" "ResearchIdeaStatus",
    "authors" VARCHAR(200),
    "year" INTEGER,
    "url" VARCHAR(1000),
    "basedOn" VARCHAR(80)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "research_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "research_notes_slug_key" ON "research_notes"("slug");

