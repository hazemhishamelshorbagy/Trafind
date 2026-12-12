/**
 * What: How Lina registers a trial and runs it exactly once across crashes: the lease and fence
 * line, the normal path (attempt and trial reservation, reg line, commit; run reservation, run
 * lines, result file, settle), the reconciler that applies section 11's crash-state table until
 * nothing changes, and the invariants checked before every batch.
 * Why: Revision 5, section 11. The reg:<id> line reaching disk is the commit point: before it there
 * is no trial, after it exactly one. Every other effect is keyed and checked before it is written,
 * so repeating any step is harmless, and a stale worker is refused by its fence.
 */
import {
  Journal,
  JournalRefused,
  LinaBlocked,
  NO_FAULTS,
  sha256,
  verifyChain,
  type Faults,
  type JournalLine,
} from "./lina-journal.js";
import {
  available,
  finishReservation,
  insertAttempt,
  insertReservation,
  type LedgerState,
  type LedgerStore,
} from "./lina-ledger.js";

/** Measured events and summaries of one run; written whole (temp file and rename) or not at all. */
export interface ResultStore {
  read(hypothesis: string, run: number): string | undefined;
  write(hypothesis: string, run: number, content: string): void;
}

export class MemoryResultStore implements ResultStore {
  readonly files = new Map<string, string>();
  read(hypothesis: string, run: number) {
    return this.files.get(`${hypothesis}:${run}`);
  }
  write(hypothesis: string, run: number, content: string) {
    this.files.set(`${hypothesis}:${run}`, content);
  }
}

export class BudgetRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetRefused";
  }
}

export const LEASE_TTL_MS = 60_000;

export interface RecorderStores {
  journal: Journal;
  ledger: LedgerStore;
  results: ResultStore;
  faults?: Faults;
  /** Alerts never throw. */
  alert?: (message: string) => void;
}

export interface Measurement {
  content: string;
  /** Measured runtime, charged even past the limit. */
  minutes: number;
}

export type RunOutcome = "FINISHED" | "FAILED_BUDGET" | "FAILED_ERROR" | "ALREADY";

const runKeyParts = (key: string) => {
  // run:<id>:<k>, fin:<id>:<k>, int:<id>:<k>, res:run:<id>:<k>
  const parts = key.split(":");
  return { hypothesis: parts.at(-2)!, run: Number(parts.at(-1)) };
};

/** What the journal says, by key. */
export function journalIndex(lines: readonly JournalLine[]) {
  const byKey = new Map(lines.map((line) => [line.key, line]));
  return {
    byKey,
    has: (key: string) => byKey.has(key),
    regs: lines.filter(({ type }) => type === "REG"),
    started: lines.filter(({ type }) => type === "RUN_STARTED"),
    tip: lines.at(-1),
  };
}

function mirrorTo(state: LedgerState, lines: readonly JournalLine[]) {
  const tip = lines.at(-1);
  state.mirror = {
    lastSeq: tip?.seq ?? 0,
    lastHash: tip?.hash ?? "",
    registered: lines.filter(({ type }) => type === "REG").map(({ key }) => key.slice(4)),
  };
}

export class LinaRecorder {
  private fence = 0;
  private readonly faults: Faults;
  private readonly alert: (message: string) => void;

  constructor(
    private readonly stores: RecorderStores,
    private readonly holder: string,
  ) {
    this.faults = stores.faults ?? NO_FAULTS;
    this.alert = stores.alert ?? (() => {});
  }

  get currentFence() {
    return this.fence;
  }

  /** Lease and fence line, then reconcile. */
  async start(now: number): Promise<number> {
    const fence = await this.stores.ledger.takeLease(this.holder, now, LEASE_TTL_MS);
    if (fence === undefined) throw new JournalRefused("another worker holds the lease");
    this.fence = fence;
    const torn = this.stores.journal.quarantineTail(fence);
    if (torn) this.alert(`journal: a torn last line was quarantined (sha256 ${torn})`);
    this.stores.journal.append({ key: `fence:${fence}`, type: "FENCE", data: { holder: this.holder } }, fence);
    await this.reconcile();
    return fence;
  }

  /** Registers one hypothesis exactly once. */
  async register(hypothesis: string, record: Record<string, unknown>): Promise<"REGISTERED" | "ALREADY"> {
    const { journal, ledger } = this.stores;
    if (journal.lines().some(({ key }) => key === `reg:${hypothesis}`)) return "ALREADY";
    // Steps 2 and 3: attempt PENDING and trial reservation ACTIVE, in one transaction.
    const attempt = await ledger.tx(this.fence, "reserve-trial", (state) => {
      const n = 1 + Object.values(state.attempts).filter((a) => a.hypothesis === hypothesis).reduce((max, a) => Math.max(max, a.n), 0);
      if (state.overdrawn) throw new BudgetRefused("the campaign is OVERDRAWN");
      if (available(state, "trials") < 1) throw new BudgetRefused("no trial is left in the budget");
      const key = `att:${hypothesis}:${n}`;
      insertAttempt(state, { key, hypothesis, n, status: "PENDING" });
      insertReservation(state, { key: `res:${key}:trial`, campaign: state.campaign, hypothesis, attempt: key, kind: "trials", amount: 1, status: "ACTIVE" });
      return key;
    });
    this.faults.hit("after-reserve-trial");
    // Step 4: the commit point.
    journal.append({ key: `reg:${hypothesis}`, type: "REG", data: { ...record, attempt } }, this.fence);
    this.faults.hit("after-reg");
    // Step 5.
    await ledger.tx(this.fence, "commit-trial", (state) => {
      state.attempts[attempt].status = "COMMITTED";
      finishReservation(state, `res:${attempt}:trial`, "SETTLED", 1);
      mirrorTo(state, journal.lines());
    });
    return "REGISTERED";
  }

  /** Appends a record line once (batch outcome or closure); repeating it writes nothing. */
  async note(key: string, type: "BATCH" | "CLOSE" | "ROUND", data: Record<string, unknown>): Promise<"WRITTEN" | "ALREADY"> {
    if (this.stores.journal.lines().some((line) => line.key === key)) return "ALREADY";
    this.stores.journal.append({ key, type, data }, this.fence);
    await this.syncMirror();
    return "WRITTEN";
  }

  /**
   * Applies limits the user raised: the ledger first (never lowered), then the journal line, so a
   * crash between them repeats harmlessly. OVERDRAWN stays: raising limits does not clear it.
   */
  async raiseLimits(key: string, limits: { trials: number; executions: number; runtime: number }, data: Record<string, unknown>): Promise<"WRITTEN" | "ALREADY"> {
    const { journal, ledger } = this.stores;
    if (journal.lines().some((line) => line.key === key)) return "ALREADY";
    await ledger.tx(this.fence, "raise-limits", (state) => {
      for (const kind of ["trials", "executions", "runtime"] as const) {
        if (limits[kind] < state.limits[kind]) throw new BudgetRefused(`limits never fall: ${kind} ${state.limits[kind]} to ${limits[kind]}`);
      }
      state.limits = { ...limits };
    });
    journal.append({ key, type: "LIMITS", data: { ...data, limits } }, this.fence);
    await this.syncMirror();
    return "WRITTEN";
  }

  /** Runs a registered hypothesis until it has one result or a final failure. */
  async run(hypothesis: string, measure: () => Measurement | Promise<Measurement>, estimateMinutes = 1): Promise<RunOutcome> {
    const { journal, ledger, results } = this.stores;
    const lines = journal.lines();
    const index = journalIndex(lines);
    if (!index.has(`reg:${hypothesis}`)) throw new Error(`${hypothesis} is not registered`);
    if (index.has(`fail:${hypothesis}`) || lines.some(({ key }) => key.startsWith(`fin:${hypothesis}:`))) return "ALREADY";
    const used = [
      ...lines.filter(({ type }) => type === "RUN_STARTED").map(({ key }) => key),
      ...Object.keys((await ledger.read()).reservations)
        .filter((key) => key.startsWith("res:run:") || key.startsWith("rec:run:"))
        .map((key) => key.replace(/:runtime$/, "")),
    ]
      .map(runKeyParts)
      .filter((parts) => parts.hypothesis === hypothesis);
    const k = 1 + used.reduce((max, { run }) => Math.max(max, run), 0);
    const runKey = `res:run:${hypothesis}:${k}`;

    const reserved = await ledger.tx(this.fence, "reserve-run", (state) => {
      if (state.overdrawn || available(state, "executions") < 1 || available(state, "runtime") < estimateMinutes) return false;
      const base = { campaign: state.campaign, hypothesis, attempt: `run:${hypothesis}:${k}`, status: "ACTIVE" as const };
      insertReservation(state, { ...base, key: runKey, kind: "executions", amount: 1 });
      insertReservation(state, { ...base, key: `${runKey}:runtime`, kind: "runtime", amount: estimateMinutes });
      return true;
    });
    if (!reserved) {
      journal.append({ key: `fail:${hypothesis}`, type: "FAILED", data: { reason: "FAILED_BUDGET" } }, this.fence);
      await ledger.tx(this.fence, "overdrawn", (state) => {
        state.overdrawn = true;
        mirrorTo(state, journal.lines());
      });
      this.alert(`${hypothesis}: FAILED_BUDGET, the campaign is OVERDRAWN`);
      return "FAILED_BUDGET";
    }
    this.faults.hit("after-reserve-run");
    journal.append({ key: `run:${hypothesis}:${k}`, type: "RUN_STARTED", data: {} }, this.fence);
    this.faults.hit("after-run-started");

    let measured: Measurement;
    try {
      measured = await measure();
    } catch (error) {
      if ((error as Error).name === "Crash") throw error;
      journal.append({ key: `fail:${hypothesis}`, type: "FAILED", data: { reason: "FAILED_ERROR", run: k, error: String((error as Error).message) } }, this.fence);
      journal.append({ key: `int:${hypothesis}:${k}`, type: "RUN_INTERRUPTED", data: { reason: "error" } }, this.fence);
      await this.settleRun(hypothesis, k, estimateMinutes);
      return "FAILED_ERROR";
    }
    results.write(hypothesis, k, measured.content);
    this.faults.hit("after-result");
    journal.append({ key: `fin:${hypothesis}:${k}`, type: "RUN_FINISHED", data: { hash: sha256(measured.content), minutes: measured.minutes } }, this.fence);
    this.faults.hit("after-run-finished");
    await this.settleRun(hypothesis, k, measured.minutes);
    return "FINISHED";
  }

  /** Registered hypotheses with no result and no final failure (crash table row 7). */
  pendingRuns(): string[] {
    const lines = this.stores.journal.lines();
    const index = journalIndex(lines);
    const done = new Set(
      lines.filter(({ type }) => type === "RUN_FINISHED").map(({ key }) => runKeyParts(key).hypothesis),
    );
    return index.regs.map(({ key }) => key.slice(4)).filter((id) => !done.has(id) && !index.has(`fail:${id}`));
  }

  private async settleRun(hypothesis: string, k: number, minutes: number) {
    const { journal, ledger } = this.stores;
    await ledger.tx(this.fence, "settle-run", (state) => {
      const key = `res:run:${hypothesis}:${k}`;
      if (state.reservations[key]?.status === "ACTIVE") finishReservation(state, key, "SETTLED", 1);
      if (state.reservations[`${key}:runtime`]?.status === "ACTIVE") finishReservation(state, `${key}:runtime`, "SETTLED", minutes);
      if (available(state, "runtime") < 0) state.overdrawn = true;
      mirrorTo(state, journal.lines());
    });
  }

  /** Applies the crash-state table until a full pass changes nothing; returns the rows applied. */
  async reconcile(): Promise<number[]> {
    const applied: number[] = [];
    for (let pass = 0; pass < 20; pass++) {
      const rows = await this.reconcilePass();
      if (!rows.length) {
        await this.syncMirror();
        return applied;
      }
      applied.push(...rows);
    }
    throw new LinaBlocked("reconciliation did not settle in 20 passes");
  }

  private async syncMirror() {
    const lines = this.stores.journal.lines();
    const mirror = (await this.stores.ledger.read()).mirror;
    if (mirror.lastSeq !== (lines.at(-1)?.seq ?? 0) || mirror.lastHash !== (lines.at(-1)?.hash ?? "")) {
      await this.stores.ledger.tx(this.fence, "mirror", (state) => mirrorTo(state, lines));
    }
  }

  private block(message: string): never {
    this.alert(`Lina stopped: ${message}`);
    throw new LinaBlocked(message);
  }

  private async reconcilePass(): Promise<number[]> {
    const { journal, ledger, results } = this.stores;
    let lines: JournalLine[];
    try {
      lines = journal.lines();
    } catch (error) {
      return this.block(`row 14: ${(error as Error).message}`);
    }
    const index = journalIndex(lines);
    const state = await ledger.read();

    // Row 14: the mirror must never be ahead of the journal.
    const { mirror } = state;
    if (mirror.lastSeq > lines.length || (mirror.lastSeq > 0 && lines[mirror.lastSeq - 1]?.hash !== mirror.lastHash)) {
      return this.block("row 14: the mirror is ahead of the journal or disagrees with it; restore the journal from git or the mirror");
    }

    // Row 9: a reg line whose attempt was released.
    for (const reg of index.regs) {
      const attempt = state.attempts[String(reg.data.attempt)];
      if (attempt?.status === "RELEASED") return this.block(`row 9: ${reg.key} names released attempt ${attempt.key}; the user decides`);
    }

    // Rows 3 and 5: PENDING attempts.
    for (const attempt of Object.values(state.attempts).filter(({ status }) => status === "PENDING")) {
      const reg = index.byKey.get(`reg:${attempt.hypothesis}`);
      if (reg && reg.data.attempt === attempt.key) {
        await ledger.tx(this.fence, "row-5", (draft) => {
          draft.attempts[attempt.key].status = "COMMITTED";
          finishReservation(draft, `res:${attempt.key}:trial`, "SETTLED", 1);
          mirrorTo(draft, lines);
        });
        return [5];
      }
      await ledger.tx(this.fence, "row-3", (draft) => {
        draft.attempts[attempt.key].status = "RELEASED";
        draft.attempts[attempt.key].reason = reg ? `another attempt registered ${attempt.hypothesis}` : "crashed before its reg line";
        const reservation = draft.reservations[`res:${attempt.key}:trial`];
        if (reservation?.status === "ACTIVE") finishReservation(draft, reservation.key, "RELEASED");
      });
      return [3];
    }

    // Row 6: a RELEASED attempt with no rel line.
    for (const attempt of Object.values(state.attempts).filter(({ status }) => status === "RELEASED")) {
      if (!index.has(`rel:${attempt.key}`)) {
        journal.append({ key: `rel:${attempt.key}`, type: "REL", data: { reason: attempt.reason ?? "" } }, this.fence);
        return [6];
      }
    }

    // Row 8: a reg line without a settled trial charge (database restored from an older backup).
    for (const reg of index.regs) {
      const hypothesis = reg.key.slice(4);
      const attemptKey = String(reg.data.attempt);
      const charged =
        state.reservations[`res:${attemptKey}:trial`]?.status === "SETTLED" || state.reservations[`rec:${hypothesis}:trial`]?.status === "SETTLED";
      if (charged) continue;
      await ledger.tx(this.fence, "row-8", (draft) => {
        if (!draft.attempts[attemptKey]) {
          insertAttempt(draft, { key: attemptKey, hypothesis, n: Number(attemptKey.split(":").at(-1)), status: "COMMITTED", reason: "recovered from the journal" });
        }
        draft.attempts[attemptKey].status = "COMMITTED";
        const active = draft.reservations[`res:${attemptKey}:trial`];
        if (active?.status === "ACTIVE") finishReservation(draft, active.key, "RELEASED");
        insertReservation(draft, {
          key: `rec:${hypothesis}:trial`, campaign: draft.campaign, hypothesis, attempt: attemptKey, kind: "trials",
          amount: 1, status: "SETTLED", settled: 1, reason: "the journal shows a trial the ledger does not",
        });
        draft.overdrawn = true;
      });
      this.alert(`${hypothesis}: trial charge recovered from the journal (rec:${hypothesis}:trial); the campaign is OVERDRAWN`);
      return [8];
    }

    // Rows 10 to 13: runs.
    const runs = new Set<string>();
    for (const key of Object.keys(state.reservations)) {
      if (key.startsWith("res:run:") && !key.endsWith(":runtime") && state.reservations[key].status === "ACTIVE") runs.add(key.slice(4));
    }
    for (const line of index.started) runs.add(line.key);
    for (const runKey of [...runs].sort()) {
      const { hypothesis, run: k } = runKeyParts(runKey);
      const reservation = state.reservations[`res:${runKey}`] ?? state.reservations[`rec:${runKey}`];
      const runtime = state.reservations[`res:${runKey}:runtime`];
      const started = index.has(runKey);
      const finished = index.byKey.get(`fin:${hypothesis}:${k}`);
      const interrupted = index.has(`int:${hypothesis}:${k}`);
      const active = reservation?.status === "ACTIVE";
      if (!started && active) {
        await ledger.tx(this.fence, "row-10", (draft) => {
          finishReservation(draft, reservation.key, "RELEASED");
          if (draft.reservations[`res:${runKey}:runtime`]?.status === "ACTIVE") finishReservation(draft, `res:${runKey}:runtime`, "RELEASED");
        });
        return [10];
      }
      if (!started) continue;
      if (!finished && !interrupted) {
        const content = results.read(hypothesis, k);
        if (content !== undefined) {
          journal.append({ key: `fin:${hypothesis}:${k}`, type: "RUN_FINISHED", data: { hash: sha256(content), minutes: runtime?.amount ?? 0, recovered: true } }, this.fence);
          return [12];
        }
        journal.append({ key: `int:${hypothesis}:${k}`, type: "RUN_INTERRUPTED", data: { reason: "crashed during the run; nothing was seen" } }, this.fence);
        return [11];
      }
      if (active || runtime?.status === "ACTIVE") {
        const minutes = finished ? Number(finished.data.minutes) : (runtime?.amount ?? 0);
        await ledger.tx(this.fence, "row-13", (draft) => {
          if (draft.reservations[`res:${runKey}`]?.status === "ACTIVE") finishReservation(draft, `res:${runKey}`, "SETTLED", 1);
          if (draft.reservations[`res:${runKey}:runtime`]?.status === "ACTIVE") finishReservation(draft, `res:${runKey}:runtime`, "SETTLED", minutes);
          if (available(draft, "runtime") < 0) draft.overdrawn = true;
        });
        return [finished ? 13 : 11];
      }
      if (!reservation) {
        // Row 8 for a run: the database lost its charge (restored backup); charge it again, settled.
        await ledger.tx(this.fence, "row-8-run", (draft) => {
          insertReservation(draft, {
            key: `rec:${runKey}`, campaign: draft.campaign, hypothesis, attempt: runKey, kind: "executions",
            amount: 1, status: "SETTLED", settled: 1, reason: "the journal shows a run the ledger does not",
          });
          draft.overdrawn = true;
        });
        this.alert(`${runKey}: run charge recovered from the journal; the campaign is OVERDRAWN`);
        return [8];
      }
    }
    return [];
  }
}

/** Section 11's invariants; empty when they all hold. */
export function checkInvariants(lines: readonly JournalLine[], state: LedgerState): string[] {
  const problems: string[] = [...verifyChain(lines)];
  const index = journalIndex(lines);
  const reservations = Object.values(state.reservations);

  for (const reg of index.regs) {
    const hypothesis = reg.key.slice(4);
    const attempt = state.attempts[String(reg.data.attempt)];
    if (attempt?.status !== "COMMITTED") problems.push(`${reg.key}: its attempt is not COMMITTED`);
    const charges = reservations.filter(
      (r) => r.kind === "trials" && r.hypothesis === hypothesis && r.status === "SETTLED" && (r.settled ?? 0) > 0,
    );
    if (charges.length !== 1) problems.push(`${reg.key}: ${charges.length} settled trial charges, not 1`);
  }
  for (const reservation of reservations) {
    if (reservation.kind === "trials" && reservation.status === "ACTIVE" && state.attempts[reservation.attempt]?.status !== "PENDING") {
      problems.push(`${reservation.key}: ACTIVE but its attempt is not PENDING`);
    }
  }
  const active = new Map<string, number>();
  for (const r of reservations.filter(({ status }) => status === "ACTIVE")) {
    const key = `${r.hypothesis}/${r.kind}`;
    active.set(key, (active.get(key) ?? 0) + 1);
  }
  for (const [key, count] of active) if (count > 1) problems.push(`${count} ACTIVE reservations for ${key}`);
  for (const started of index.started) {
    const { hypothesis, run } = runKeyParts(started.key);
    if (!index.has(`fin:${hypothesis}:${run}`) && !index.has(`int:${hypothesis}:${run}`)) problems.push(`${started.key} has no end`);
  }
  const settledTrials = reservations.filter((r) => r.kind === "trials" && r.status === "SETTLED").reduce((sum, r) => sum + (r.settled ?? 0), 0);
  if (settledTrials !== index.regs.length) problems.push(`settled trials ${settledTrials} differ from the journal's ${index.regs.length} registrations`);
  const tip = index.tip;
  if (state.mirror.lastSeq !== (tip?.seq ?? 0) || state.mirror.lastHash !== (tip?.hash ?? "")) problems.push("the mirror's last line differs from the journal's");
  return problems;
}
