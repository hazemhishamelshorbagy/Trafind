/**
 * What: Lina's budget ledger in PostgreSQL: the campaign row, the lease, attempts and
 * reservations; taking the lease, reading a campaign, and one fenced transaction that applies a
 * new state as inserts and status updates.
 * Why: Revision 5, section 11. Every transaction reads the lease with a share lock and aborts if
 * the fence is not the caller's, then locks the campaign row, so two writers cannot overspend and
 * a stale worker cannot write. Rows are never deleted and final states never change (the
 * migration's triggers refuse both); this module refuses them before the database has to.
 */
import { prisma } from "../client.js";

export type LinaAttemptStatusRow = "PENDING" | "COMMITTED" | "RELEASED";
export type LinaReservationStatusRow = "ACTIVE" | "SETTLED" | "RELEASED";
export type LinaBudgetKindRow = "TRIALS" | "EXECUTIONS" | "RUNTIME";

export interface LinaAttemptRow {
  key: string;
  campaign: string;
  hypothesis: string;
  n: number;
  status: LinaAttemptStatusRow;
  reason: string | null;
}

export interface LinaReservationRow {
  key: string;
  campaign: string;
  hypothesis: string;
  attempt: string;
  kind: LinaBudgetKindRow;
  amount: number;
  status: LinaReservationStatusRow;
  settled: number | null;
  reason: string | null;
}

export interface LinaLedgerRow {
  campaign: string;
  trialLimit: number;
  executionLimit: number;
  runtimeLimit: number;
  overdrawn: boolean;
  mirrorLastSeq: number;
  mirrorLastHash: string;
  mirrorRegistered: string[];
}

export interface LinaLeaseRow {
  name: string;
  holder: string;
  fence: number;
  heartbeatAt: Date;
  expiresAt: Date;
}

export interface LinaLedgerSnapshot {
  ledger: LinaLedgerRow;
  lease: LinaLeaseRow;
  attempts: LinaAttemptRow[];
  reservations: LinaReservationRow[];
}

export class LinaFenceError extends Error {
  constructor(
    readonly mine: number,
    readonly current: number,
  ) {
    super(`fence ${mine} is stale: the lease is at ${current}`);
    this.name = "LinaFenceError";
  }
}

export interface LinaLedgerChanges {
  attemptsToInsert: LinaAttemptRow[];
  attemptsToUpdate: Pick<LinaAttemptRow, "key" | "status" | "reason">[];
  reservationsToInsert: LinaReservationRow[];
  reservationsToUpdate: Pick<LinaReservationRow, "key" | "status" | "settled" | "reason">[];
  ledger?: Partial<Omit<LinaLedgerRow, "campaign">>;
}

/**
 * The writes that turn `before` into `after`: inserts, status changes, and the campaign row.
 * Throws on what the ledger never allows: a deleted row, a changed fixed field, a final state
 * left, a changed lease or campaign name.
 */
export function linaLedgerChanges(before: LinaLedgerSnapshot, after: LinaLedgerSnapshot): LinaLedgerChanges {
  if (after.ledger.campaign !== before.ledger.campaign) throw new Error("a transaction cannot change its campaign");
  if (JSON.stringify(after.lease) !== JSON.stringify(before.lease)) throw new Error("a transaction cannot change the lease");
  const changes: LinaLedgerChanges = { attemptsToInsert: [], attemptsToUpdate: [], reservationsToInsert: [], reservationsToUpdate: [] };

  const oldAttempts = new Map(before.attempts.map((row) => [row.key, row]));
  const newAttempts = new Map(after.attempts.map((row) => [row.key, row]));
  for (const key of oldAttempts.keys()) if (!newAttempts.has(key)) throw new Error(`attempt ${key} cannot be deleted`);
  for (const row of after.attempts) {
    const old = oldAttempts.get(row.key);
    if (!old) {
      changes.attemptsToInsert.push(row);
      continue;
    }
    if (row.hypothesis !== old.hypothesis || row.n !== old.n || row.campaign !== old.campaign) throw new Error(`attempt ${row.key} may change only its status and reason`);
    if (row.status === old.status && row.reason === old.reason) continue;
    if (old.status !== "PENDING") throw new Error(`attempt ${row.key} is ${old.status}, which is final`);
    changes.attemptsToUpdate.push({ key: row.key, status: row.status, reason: row.reason });
  }

  const oldReservations = new Map(before.reservations.map((row) => [row.key, row]));
  const newReservations = new Map(after.reservations.map((row) => [row.key, row]));
  for (const key of oldReservations.keys()) if (!newReservations.has(key)) throw new Error(`reservation ${key} cannot be deleted`);
  for (const row of after.reservations) {
    const old = oldReservations.get(row.key);
    if (!old) {
      changes.reservationsToInsert.push(row);
      continue;
    }
    if (row.hypothesis !== old.hypothesis || row.kind !== old.kind || row.amount !== old.amount || row.attempt !== old.attempt || row.campaign !== old.campaign) {
      throw new Error(`reservation ${row.key} may change only its status and settled amount`);
    }
    if (row.status === old.status && row.settled === old.settled && row.reason === old.reason) continue;
    if (old.status !== "ACTIVE") throw new Error(`reservation ${row.key} is ${old.status}, which is final`);
    changes.reservationsToUpdate.push({ key: row.key, status: row.status, settled: row.settled, reason: row.reason });
  }

  const { campaign: _campaign, ...ledger } = after.ledger;
  const { campaign: _before, ...previous } = before.ledger;
  if (JSON.stringify(ledger) !== JSON.stringify(previous)) changes.ledger = ledger;
  return changes;
}

const leaseEpoch = new Date(0);

/** Creates the campaign's ledger row and its lease row if they do not exist. */
export async function createLinaLedger(ledger: Omit<LinaLedgerRow, "overdrawn" | "mirrorLastSeq" | "mirrorLastHash" | "mirrorRegistered">, leaseName: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.linaCampaignLedger.createMany({
      data: [{ ...ledger, overdrawn: false, mirrorLastSeq: 0, mirrorLastHash: "", mirrorRegistered: [] }],
      skipDuplicates: true,
    });
    await tx.linaLease.createMany({
      data: [{ name: leaseName, holder: "", fence: 0, heartbeatAt: leaseEpoch, expiresAt: leaseEpoch }],
      skipDuplicates: true,
    });
  });
}

/**
 * Takes the lease in one statement, only if it expired or is already the caller's: fence + 1.
 * Returns the new fence, or undefined if another holder's lease is live.
 */
export async function takeLinaLease(name: string, holder: string, now: Date, ttlMs: number): Promise<number | undefined> {
  const expires = new Date(now.getTime() + ttlMs);
  const rows = await prisma.$queryRaw<{ fence: number }[]>`
    UPDATE "lina_leases"
    SET "fence" = "fence" + 1, "holder" = ${holder}, "heartbeatAt" = ${now}, "expiresAt" = ${expires}
    WHERE "name" = ${name} AND ("expiresAt" <= ${now} OR "holder" = ${holder} OR "holder" = '')
    RETURNING "fence"`;
  return rows[0]?.fence;
}

type Client = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function load(tx: Client, campaign: string, leaseName: string): Promise<LinaLedgerSnapshot> {
  const [ledger, lease, attempts, reservations] = await Promise.all([
    tx.linaCampaignLedger.findUnique({ where: { campaign } }),
    tx.linaLease.findUnique({ where: { name: leaseName } }),
    tx.linaAttempt.findMany({ where: { campaign }, orderBy: { key: "asc" } }),
    tx.linaReservation.findMany({ where: { campaign }, orderBy: { key: "asc" } }),
  ]);
  if (!ledger) throw new Error(`no Lina ledger for campaign ${campaign}`);
  if (!lease) throw new Error(`no lease ${leaseName}`);
  return {
    ledger: {
      campaign: ledger.campaign,
      trialLimit: Number(ledger.trialLimit),
      executionLimit: Number(ledger.executionLimit),
      runtimeLimit: Number(ledger.runtimeLimit),
      overdrawn: ledger.overdrawn,
      mirrorLastSeq: ledger.mirrorLastSeq,
      mirrorLastHash: ledger.mirrorLastHash,
      mirrorRegistered: ledger.mirrorRegistered,
    },
    lease: { name: lease.name, holder: lease.holder, fence: lease.fence, heartbeatAt: lease.heartbeatAt, expiresAt: lease.expiresAt },
    attempts: attempts.map(({ key, campaign: c, hypothesis, n, status, reason }) => ({ key, campaign: c, hypothesis, n, status, reason })),
    reservations: reservations.map((row) => ({
      key: row.key,
      campaign: row.campaign,
      hypothesis: row.hypothesis,
      attempt: row.attempt,
      kind: row.kind,
      amount: Number(row.amount),
      status: row.status,
      settled: row.settled === null ? null : Number(row.settled),
      reason: row.reason,
    })),
  };
}

export async function readLinaLedger(campaign: string, leaseName: string): Promise<LinaLedgerSnapshot> {
  return load(prisma as unknown as Client, campaign, leaseName);
}

/**
 * One fenced transaction: share-locks the lease and checks the fence, locks the campaign row,
 * loads the campaign, applies `apply` (synchronous), and writes the difference.
 */
export async function runLinaLedgerTransaction<T>(
  campaign: string,
  leaseName: string,
  fence: number,
  apply: (snapshot: LinaLedgerSnapshot) => { after: LinaLedgerSnapshot; result: T },
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const lease = await tx.$queryRaw<{ fence: number }[]>`SELECT "fence" FROM "lina_leases" WHERE "name" = ${leaseName} FOR SHARE`;
    const current = lease[0]?.fence ?? 0;
    if (current !== fence) throw new LinaFenceError(fence, current);
    await tx.$queryRaw`SELECT "campaign" FROM "lina_campaign_ledgers" WHERE "campaign" = ${campaign} FOR UPDATE`;
    const before = await load(tx, campaign, leaseName);
    const { after, result } = apply(before);
    const changes = linaLedgerChanges(before, after);
    if (changes.attemptsToInsert.length) await tx.linaAttempt.createMany({ data: changes.attemptsToInsert });
    for (const { key, status, reason } of changes.attemptsToUpdate) await tx.linaAttempt.update({ where: { key }, data: { status, reason } });
    if (changes.reservationsToInsert.length) await tx.linaReservation.createMany({ data: changes.reservationsToInsert });
    for (const { key, status, settled, reason } of changes.reservationsToUpdate) {
      await tx.linaReservation.update({ where: { key }, data: { status, settled, reason } });
    }
    if (changes.ledger) await tx.linaCampaignLedger.update({ where: { campaign }, data: changes.ledger });
    return result;
  });
}

/** Whether the partial unique index the migration adds is still there (research:audit). */
export async function linaActiveIndexExists(): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM pg_indexes
    WHERE tablename = 'lina_reservations' AND indexname = 'lina_reservations_one_active'`;
  return Number(rows[0]?.count ?? 0) === 1;
}
