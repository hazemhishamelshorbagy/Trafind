/**
 * What: Saves the research notes to the database: `pnpm research`.
 * Why: The notes are reviewed in Git and read from the table. Running it again
 * updates the rows instead of adding copies.
 */
import { prisma, saveResearchNotes } from "@trafind/database";
import { RESEARCH_NOTES } from "./research-notes.js";

try {
  console.log(`Saved ${await saveResearchNotes(RESEARCH_NOTES)} research notes.`);
} finally {
  await prisma.$disconnect();
}
