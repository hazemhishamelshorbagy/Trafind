/**
 * What: Lina's ledger on PostgreSQL behind trading-core's LedgerStore: maps the ledger state to the
 * database rows and back, and runs every transaction fenced and all or nothing.
 * Why: Revision 5, section 11. The recorder and its crash tests use one interface; the memory
 * ledger and this one must behave the same, which the tests check by running the same crash
 * sequences against both (this one over an in-memory copy of the repository).
 */
import {
  createLinaLedger,
  LinaFenceError,
  readLinaLedger,
  runLinaLedgerTransaction,
  takeLinaLease,
  type LinaLedgerSnapshot,
  type LinaReservationRow,
} from "@trafind/database";
import { StaleFence, type BudgetKind, type LedgerState, type LedgerStore } from "@trafind/trading-core";

type LinaBudgetKindRowAlias = LinaReservationRow["kind"];

const KIND_TO_ROW: Record<BudgetKind, LinaBudgetKindRowAlias> = { trials: "TRIALS", executions: "EXECUTIONS", runtime: "RUNTIME" };
const ROW_TO_KIND: Record<LinaBudgetKindRowAlias, BudgetKind> = { TRIALS: "trials", EXECUTIONS: "executions", RUNTIME: "runtime" };

export const leaseNameOf = (campaign: string) => `lina:${campaign}`;

export function snapshotToState(snapshot: LinaLedgerSnapshot): LedgerState {
  const { ledger, lease } = snapshot;
  return {
    campaign: ledger.campaign,
    lease: { name: lease.name, holder: lease.holder, fence: lease.fence, expiry: lease.expiresAt.getTime() },
    limits: { trials: ledger.trialLimit, executions: ledger.executionLimit, runtime: ledger.runtimeLimit },
    attempts: Object.fromEntries(
      snapshot.attempts.map(({ key, hypothesis, n, status, reason }) => [key, { key, hypothesis, n, status, ...(reason === null ? {} : { reason }) }]),
    ),
    reservations: Object.fromEntries(
      snapshot.reservations.map((row) => [
        row.key,
        {
          key: row.key,
          campaign: row.campaign,
          hypothesis: row.hypothesis,
          attempt: row.attempt,
          kind: ROW_TO_KIND[row.kind],
          amount: row.amount,
          status: row.status,
          ...(row.settled === null ? {} : { settled: row.settled }),
          ...(row.reason === null ? {} : { reason: row.reason }),
        },
      ]),
    ),
    overdrawn: ledger.overdrawn,
    mirror: { lastSeq: ledger.mirrorLastSeq, lastHash: ledger.mirrorLastHash, registered: [...ledger.mirrorRegistered] },
  };
}

export function stateToSnapshot(state: LedgerState, lease: LinaLedgerSnapshot["lease"]): LinaLedgerSnapshot {
  return {
    ledger: {
      campaign: state.campaign,
      trialLimit: state.limits.trials,
      executionLimit: state.limits.executions,
      runtimeLimit: state.limits.runtime,
      overdrawn: state.overdrawn,
      mirrorLastSeq: state.mirror.lastSeq,
      mirrorLastHash: state.mirror.lastHash,
      mirrorRegistered: [...state.mirror.registered],
    },
    lease,
    attempts: Object.values(state.attempts)
      .map(({ key, hypothesis, n, status, reason }) => ({ key, campaign: state.campaign, hypothesis, n, status, reason: reason ?? null }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    reservations: Object.values(state.reservations)
      .map((r) => ({
        key: r.key,
        campaign: r.campaign,
        hypothesis: r.hypothesis,
        attempt: r.attempt,
        kind: KIND_TO_ROW[r.kind],
        amount: r.amount,
        status: r.status,
        settled: r.settled ?? null,
        reason: r.reason ?? null,
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

/** The repository functions the ledger uses; tests pass an in-memory copy. */
export interface LinaLedgerRepository {
  createLinaLedger: typeof createLinaLedger;
  takeLinaLease: typeof takeLinaLease;
  readLinaLedger: typeof readLinaLedger;
  runLinaLedgerTransaction: typeof runLinaLedgerTransaction;
}

const DATABASE: LinaLedgerRepository = { createLinaLedger, takeLinaLease, readLinaLedger, runLinaLedgerTransaction };

export class DatabaseLedger implements LedgerStore {
  private readonly leaseName: string;

  constructor(
    private readonly campaign: string,
    private readonly repository: LinaLedgerRepository = DATABASE,
  ) {
    this.leaseName = leaseNameOf(campaign);
  }

  /** Creates the campaign's rows if missing; limits come from the approved campaign file. */
  async open(limits: Record<BudgetKind, number>): Promise<void> {
    await this.repository.createLinaLedger(
      { campaign: this.campaign, trialLimit: limits.trials, executionLimit: limits.executions, runtimeLimit: limits.runtime },
      this.leaseName,
    );
  }

  takeLease(holder: string, now: number, ttlMs: number): Promise<number | undefined> {
    return this.repository.takeLinaLease(this.leaseName, holder, new Date(now), ttlMs);
  }

  async tx<T>(fence: number, _label: string, fn: (state: LedgerState) => T): Promise<T> {
    try {
      return await this.repository.runLinaLedgerTransaction(this.campaign, this.leaseName, fence, (snapshot) => {
        const draft = snapshotToState(snapshot);
        const result = fn(draft);
        if (draft.lease.fence !== snapshot.lease.fence) throw new Error("a transaction cannot change the lease");
        return { after: stateToSnapshot(draft, snapshot.lease), result };
      });
    } catch (error) {
      if (error instanceof LinaFenceError) throw new StaleFence(error.mine, error.current);
      throw error;
    }
  }

  async read(): Promise<LedgerState> {
    return snapshotToState(await this.repository.readLinaLedger(this.campaign, this.leaseName));
  }
}
