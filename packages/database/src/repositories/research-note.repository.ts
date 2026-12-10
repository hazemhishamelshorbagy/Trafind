/**
 * What: Saves what research taught us.
 * Why: Keeps every source, lesson, and idea in one place, with its limits beside it.
 */
import { prisma } from "../client.js";
import type {
  ResearchEvidence,
  ResearchIdeaStatus,
  ResearchNoteKind,
  ResearchReading
} from "../generated/prisma/enums.js";

export interface SaveResearchNoteInput {
  slug: string;
  kind: ResearchNoteKind;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  limits: string;
  limitsAr: string;
  evidence: ResearchEvidence;
  reading: ResearchReading;
  ideaStatus?: ResearchIdeaStatus;
  authors?: string;
  year?: number;
  url?: string;
  basedOn?: string[];
}

/** Adds new notes and updates those with the same slug, all or none. Never deletes. */
export async function saveResearchNotes(notes: readonly SaveResearchNoteInput[]): Promise<number> {
  const saved = await prisma.$transaction(
    notes.map((note) => {
      const data = {
        ...note,
        ideaStatus: note.ideaStatus ?? null,
        authors: note.authors ?? null,
        year: note.year ?? null,
        url: note.url ?? null,
        basedOn: note.basedOn ?? []
      };
      return prisma.researchNote.upsert({ where: { slug: note.slug }, create: data, update: data });
    })
  );
  return saved.length;
}
