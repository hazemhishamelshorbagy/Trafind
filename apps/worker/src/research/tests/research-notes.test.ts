import { expect, test } from "vitest";
import { RESEARCH_NOTES } from "../research-notes.js";

const slugs = new Set(RESEARCH_NOTES.map(({ slug }) => slug));

test("every note has its own name, both languages, and fits its columns", () => {
  expect(slugs.size).toBe(RESEARCH_NOTES.length);
  for (const note of RESEARCH_NOTES) {
    expect(note.slug).toMatch(/^[a-z0-9-]{3,80}$/);
    expect(Math.max(note.title.length, note.titleAr.length), note.slug).toBeLessThanOrEqual(200);
    for (const text of [note.summary, note.limits]) expect(text.trim(), note.slug).not.toBe("");
    for (const text of [note.titleAr, note.summaryAr, note.limitsAr]) {
      expect(text, note.slug).toMatch(/[\u0600-\u06FF]/);
    }
  }
});

test("sources have a link, and everything else names what it rests on", () => {
  for (const note of RESEARCH_NOTES) {
    if (note.kind === "SOURCE") {
      expect(note.url, note.slug).toMatch(/^https:\/\//);
    } else if (note.reading !== "OWN_WORK") {
      expect(note.basedOn?.length, note.slug).toBeGreaterThan(0);
    }
    expect(note.ideaStatus !== undefined, note.slug).toBe(note.kind === "IDEA");
    for (const slug of note.basedOn ?? []) {
      expect(slugs, note.slug).toContain(slug);
      expect(slug).not.toBe(note.slug);
    }
  }
});
