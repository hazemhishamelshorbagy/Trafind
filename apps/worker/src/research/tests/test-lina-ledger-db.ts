/**
 * What: Manual check of Lina's ledger on a real PostgreSQL database: fenced transactions, the
 * partial unique index, the triggers that keep final states final, a stale fence refused, and
 * crash sequences that register and measure exactly once.
 * Why: The offline tests use an in-memory copy of the repository; this runs the same rules
 * through Prisma and SQL. Ledger rows can never be deleted, so it runs only on a throwaway
 * database that has the add_lina_ledger migration:
 *   LINA_LEDGER_TEST=throwaway pnpm exec tsx --env-file=packages/database/.env apps/worker/src/research/tests/test-lina-ledger-db.ts
 */
import { randomUUID } from "node:crypto";
import {
  checkInvariants,
  Crash,
  Journal,
  LinaRecorder,
  MemoryJournalStorage,
  MemoryResultStore,
  seededRandom,
  StaleFence,
  type Faults,
} from "@trafind/trading-core";
import { linaActiveIndexExists, prisma } from "@trafind/database";
import { DatabaseLedger } from "../lina-ledger-db.js";

if (process.env.LINA_LEDGER_TEST !== "throwaway") {
  console.error("Refusing: ledger rows are never deleted. Set LINA_LEDGER_TEST=throwaway on a throwaway database only.");
  process.exit(2);
}

const LIMITS = { trials: 100, executions: 1000, runtime: 10_000 };
let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};
const rejects = async (promise: Promise<unknown>) => promise.then(() => false, () => true);

async function main() {
  check(await linaActiveIndexExists(), "the partial unique index exists");

  const campaign = `test-${randomUUID().slice(0, 8)}`;
  const ledger = new DatabaseLedger(campaign);
  await ledger.open(LIMITS);
  const journal = new Journal(new MemoryJournalStorage());
  const results = new MemoryResultStore();
  const old = new LinaRecorder({ journal, ledger, results }, "a");
  await old.start(Date.now());
  const fresh = new LinaRecorder({ journal, ledger, results }, "b");
  await fresh.start(Date.now() + 61_000);
  check(await old.register("h-1", {}).then(() => false, (error) => error instanceof StaleFence), "a stale fence is refused");
  await fresh.register("h-1", {});
  await fresh.run("h-1", () => ({ content: "x", minutes: 1 }));
  check(checkInvariants(journal.lines(), await ledger.read()).length === 0, "invariants hold after the normal path");

  check(await rejects(prisma.linaReservation.update({ where: { key: "res:att:h-1:1:trial" }, data: { status: "ACTIVE" } })), "a SETTLED reservation cannot be reopened");
  check(await rejects(prisma.linaAttempt.delete({ where: { key: "att:h-1:1" } })), "an attempt cannot be deleted");
  const row = { campaign, hypothesis: "h-dup", attempt: "x", kind: "TRIALS" as const, amount: 1, status: "ACTIVE" as const };
  await prisma.linaReservation.create({ data: { ...row, key: `dup-1-${campaign}` } });
  check(await rejects(prisma.linaReservation.create({ data: { ...row, key: `dup-2-${campaign}` } })), "a second ACTIVE reservation per hypothesis and kind is refused");

  for (let seed = 1; seed <= 20; seed++) {
    const random = seededRandom(seed);
    const faults: Faults = {
      hit(point) {
        if (random() < 0.08) throw new Crash(point);
      },
      tear: () => random() < 0.08,
    };
    const id = `test-${randomUUID().slice(0, 8)}`;
    const db = new DatabaseLedger(id);
    await db.open(LIMITS);
    const log = new Journal(new MemoryJournalStorage(), faults);
    const ids = [`h-${seed}-a`, `h-${seed}-b`];
    let now = Date.now() + seed * 10_000_000;
    for (let session = 0; session < 200; session++) {
      now += 61_000;
      const recorder = new LinaRecorder({ journal: log, ledger: db, results: new MemoryResultStore(), faults }, `w${session}`);
      try {
        await recorder.start(now);
        for (const h of ids) await recorder.register(h, {});
        for (const h of recorder.pendingRuns()) await recorder.run(h, () => ({ content: h, minutes: 1 }));
        break;
      } catch (error) {
        if (!(error instanceof Crash)) throw error;
      }
    }
    const lines = log.lines();
    const ok =
      checkInvariants(lines, await db.read()).length === 0 &&
      ids.every((h) => lines.filter(({ key }) => key === `reg:${h}`).length === 1 && lines.filter(({ key }) => key.startsWith(`fin:${h}:`)).length === 1);
    check(ok, `crash sequence ${seed}: exactly once`);
  }
}

await main().finally(() => prisma.$disconnect());
console.log(failures ? `${failures} check(s) failed` : "Every check passed.");
process.exit(failures ? 1 : 0);
