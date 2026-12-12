/**
 * What: Lina's budget ledger, attempts, lease and mirror: their state, the transaction rules
 * (fence checked first, all or nothing, unique keys), what is still available, and an in-memory
 * store with the same semantics for tests and simulation.
 * Why: Revision 5, sections 10 and 11. Reservations are ACTIVE, SETTLED or RELEASED, and the last
 * two are final; a reservation is inserted only if the limit covers it; a worker whose fence is
 * not the lease's cannot write. The database store (apps/worker) keeps exactly these semantics.
 */
import { NO_FAULTS, type Faults } from "./lina-journal.js";

export type BudgetKind = "trials" | "executions" | "runtime";

export interface Reservation {
  key: string;
  campaign: string;
  hypothesis: string;
  /** The attempt or run key it belongs to. */
  attempt: string;
  kind: BudgetKind;
  amount: number;
  status: "ACTIVE" | "SETTLED" | "RELEASED";
  /** What was charged when SETTLED. */
  settled?: number;
  /** Why it was created outside the normal path, e.g. a recovery charge. */
  reason?: string;
}

export interface Attempt {
  /** att:<id>:<n> */
  key: string;
  hypothesis: string;
  n: number;
  status: "PENDING" | "COMMITTED" | "RELEASED";
  reason?: string;
}

export interface Lease {
  name: string;
  holder: string;
  fence: number;
  /** Milliseconds since the epoch. */
  expiry: number;
}

export interface LedgerState {
  campaign: string;
  lease: Lease;
  limits: Record<BudgetKind, number>;
  attempts: Record<string, Attempt>;
  reservations: Record<string, Reservation>;
  /** Starts nothing new until the user raises a limit or closes the campaign. */
  overdrawn: boolean;
  /** A projection of the journal: never ahead of it. */
  mirror: { lastSeq: number; lastHash: string; registered: string[] };
}

export class StaleFence extends Error {
  constructor(mine: number, current: number) {
    super(`fence ${mine} is stale: the lease is at ${current}`);
    this.name = "StaleFence";
  }
}

export class UniqueKeyError extends Error {
  constructor(key: string) {
    super(`key ${key} already exists`);
    this.name = "UniqueKeyError";
  }
}

export function emptyLedger(campaign: string, limits: Record<BudgetKind, number>): LedgerState {
  return {
    campaign,
    lease: { name: `lina:${campaign}`, holder: "", fence: 0, expiry: 0 },
    limits: { ...limits },
    attempts: {},
    reservations: {},
    overdrawn: false,
    mirror: { lastSeq: 0, lastHash: "", registered: [] },
  };
}

/** A_k = L_k − Σ ACTIVE amounts − Σ SETTLED amounts. */
export function available(state: LedgerState, kind: BudgetKind): number {
  let used = 0;
  for (const reservation of Object.values(state.reservations)) {
    if (reservation.kind !== kind) continue;
    if (reservation.status === "ACTIVE") used += reservation.amount;
    else if (reservation.status === "SETTLED") used += reservation.settled ?? 0;
  }
  return state.limits[kind] - used;
}

export function insertAttempt(state: LedgerState, attempt: Attempt) {
  if (state.attempts[attempt.key]) throw new UniqueKeyError(attempt.key);
  state.attempts[attempt.key] = attempt;
}

export function insertReservation(state: LedgerState, reservation: Reservation) {
  if (state.reservations[reservation.key]) throw new UniqueKeyError(reservation.key);
  if (reservation.status === "ACTIVE") {
    const twin = Object.values(state.reservations).find(
      (other) => other.status === "ACTIVE" && other.hypothesis === reservation.hypothesis && other.kind === reservation.kind,
    );
    // The partial unique index: at most one ACTIVE reservation per hypothesis and kind.
    if (twin) throw new UniqueKeyError(`ACTIVE ${reservation.kind} of ${reservation.hypothesis} (${twin.key})`);
  }
  state.reservations[reservation.key] = reservation;
}

/** SETTLED and RELEASED are final: a reservation only leaves ACTIVE. */
export function finishReservation(state: LedgerState, key: string, status: "SETTLED" | "RELEASED", settled?: number) {
  const reservation = state.reservations[key];
  if (!reservation) throw new Error(`no reservation ${key}`);
  if (reservation.status !== "ACTIVE") throw new Error(`reservation ${key} is ${reservation.status}, which is final`);
  reservation.status = status;
  if (status === "SETTLED") reservation.settled = settled ?? reservation.amount;
}

export interface LedgerStore {
  /** Takes the lease if it expired or is the caller's: fence + 1. Undefined if someone else holds it. */
  takeLease(holder: string, now: number, ttlMs: number): Promise<number | undefined>;
  /** One transaction: checks the fence first, applies all of fn or nothing. */
  tx<T>(fence: number, label: string, fn: (state: LedgerState) => T): Promise<T>;
  /** A copy of the state, for reading. */
  read(): Promise<LedgerState>;
}

/** The ledger in memory, with a crash point before each commit. */
export class MemoryLedger implements LedgerStore {
  state: LedgerState;

  constructor(
    campaign: string,
    limits: Record<BudgetKind, number>,
    private readonly faults: Faults = NO_FAULTS,
  ) {
    this.state = emptyLedger(campaign, limits);
  }

  async takeLease(holder: string, now: number, ttlMs: number): Promise<number | undefined> {
    const { lease } = this.state;
    if (lease.holder && lease.holder !== holder && lease.expiry > now) return undefined;
    this.state = { ...this.state, lease: { ...lease, holder, fence: lease.fence + 1, expiry: now + ttlMs } };
    return this.state.lease.fence;
  }

  async tx<T>(fence: number, label: string, fn: (state: LedgerState) => T): Promise<T> {
    const draft = structuredClone(this.state);
    if (draft.lease.fence !== fence) throw new StaleFence(fence, draft.lease.fence);
    const result = fn(draft);
    this.faults.hit(`tx:${label}`);
    this.state = draft;
    return result;
  }

  async read(): Promise<LedgerState> {
    return structuredClone(this.state);
  }
}

