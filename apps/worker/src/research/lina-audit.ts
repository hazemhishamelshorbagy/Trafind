/**
 * What: The Lina part of `pnpm research:audit`: for every campaign journal, the hash chain, a torn
 * tail, and section 11's invariants against the campaign's ledger in the database; and that the
 * partial unique index of reservations still exists.
 * Why: Revision 5, section 11: the invariants are checked before every batch and by
 * research:audit. An invariant that fails stops Lina; nothing is repaired by guessing. With no
 * journal yet it reads nothing, so the audit still runs without a database.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkInvariants, Journal, type LedgerState } from "@trafind/trading-core";
import { FileJournalStorage, JOURNAL_FILE, LINA_JOURNAL_DIR } from "./lina-journal-file.js";

export function linaJournals(dir = LINA_JOURNAL_DIR): { campaign: string; path: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => ({ name, match: JOURNAL_FILE.exec(name) }))
    .filter(({ match }) => match)
    .map(({ name, match }) => ({ campaign: match![1], path: join(dir, name) }))
    .sort((a, b) => a.campaign.localeCompare(b.campaign));
}

export interface LinaAuditSources {
  readLedger: (campaign: string) => Promise<LedgerState>;
  activeIndexExists: () => Promise<boolean>;
}

async function databaseSources(): Promise<LinaAuditSources> {
  const [{ DatabaseLedger }, { linaActiveIndexExists }] = await Promise.all([import("./lina-ledger-db.js"), import("@trafind/database")]);
  return { readLedger: (campaign) => new DatabaseLedger(campaign).read(), activeIndexExists: linaActiveIndexExists };
}

/** Problems found; empty when every journal and ledger agree. */
export async function auditLina(dir = LINA_JOURNAL_DIR, sources?: LinaAuditSources): Promise<string[]> {
  const journals = linaJournals(dir);
  if (!journals.length) return [];
  const from = sources ?? (await databaseSources());
  const problems: string[] = [];
  if (!(await from.activeIndexExists())) problems.push("lina: the index lina_reservations_one_active is missing; a migration dropped it");
  for (const { campaign, path } of journals) {
    const journal = new Journal(new FileJournalStorage(path));
    if (journal.tail()) problems.push(`lina ${campaign}: the journal ends in a torn line; start Lina to quarantine it`);
    let lines;
    try {
      lines = journal.lines();
    } catch (error) {
      problems.push(`lina ${campaign}: ${(error as Error).message}`);
      continue;
    }
    let state: LedgerState;
    try {
      state = await from.readLedger(campaign);
    } catch (error) {
      problems.push(`lina ${campaign}: cannot read its ledger: ${(error as Error).message}`);
      continue;
    }
    for (const problem of checkInvariants(lines, state)) problems.push(`lina ${campaign}: ${problem}`);
  }
  return problems;
}
