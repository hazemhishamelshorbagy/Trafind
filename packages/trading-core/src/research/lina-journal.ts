/**
 * What: Lina's insert-only journal: the line format, the hash chain, parsing (with a torn last
 * line), and the writer that appends under a lock, refuses a stale fence or a repeated key, and
 * reads every line back after writing it.
 * Why: Revision 5, section 11. The journal is the truth for whether a trial exists and what it
 * measured; the reg:<id> line reaching disk is the commit point of a registration. Storage is an
 * interface, so the worker writes a file and tests use memory, through the same rules.
 */
import { createHash } from "node:crypto";

export type JournalType =
  | "FENCE"
  | "REG"
  | "REL"
  | "RUN_STARTED"
  | "RUN_FINISHED"
  | "RUN_INTERRUPTED"
  | "FAILED"
  /** A batch's outcome: its hypotheses' states and each direction's count (phase C5a). */
  | "BATCH"
  /** A direction Lina closed. */
  | "CLOSE"
  /** Limits the user raised, applied to the ledger. */
  | "LIMITS"
  /** A confirmation round's result; its key makes a round run once (phase C5b). */
  | "ROUND";

export interface JournalLine {
  seq: number;
  key: string;
  type: JournalType;
  fence: number;
  data: Record<string, unknown>;
  /** The previous line's hash; GENESIS for the first. */
  prev: string;
  hash: string;
}

export const GENESIS = "0".repeat(64);

/** A simulated crash: tests throw it at chosen points; nothing else may catch it. */
export class Crash extends Error {
  constructor(point: string) {
    super(`crash at ${point}`);
    this.name = "Crash";
  }
}

/** Where crashes happen. `tear` asks a storage to write part of a line and then crash. */
export interface Faults {
  hit(point: string): void;
  tear(point: string): boolean;
}

export const NO_FAULTS: Faults = Object.freeze({ hit() {}, tear: () => false });

/** A write the rules forbid: a stale fence or a key already used. */
export class JournalRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JournalRefused";
  }
}

/** The journal cannot be trusted: the user must restore it (crash table rows 9 and 14). */
export class LinaBlocked extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinaBlocked";
  }
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function lineHash(line: Omit<JournalLine, "hash">): string {
  return sha256(JSON.stringify({ seq: line.seq, key: line.key, type: line.type, fence: line.fence, data: line.data, prev: line.prev }));
}

export interface ParsedJournal {
  lines: JournalLine[];
  /** Bytes after the last newline: a line torn by a crash. */
  tail: string;
  /** Byte length of the complete lines, where a torn tail is cut. */
  completeLength: number;
}

export function parseJournal(text: string): ParsedJournal {
  const end = text.lastIndexOf("\n") + 1;
  const lines = text
    .slice(0, end)
    .split("\n")
    .filter(Boolean)
    .map((row, index) => {
      try {
        return JSON.parse(row) as JournalLine;
      } catch {
        throw new LinaBlocked(`journal line ${index + 1} is not JSON`);
      }
    });
  return { lines, tail: text.slice(end), completeLength: Buffer.byteLength(text.slice(0, end)) };
}

/** Problems with the chain; empty when every line follows the one before. */
export function verifyChain(lines: readonly JournalLine[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  let prev = GENESIS;
  let fence = 0;
  lines.forEach((line, index) => {
    if (line.seq !== index + 1) problems.push(`line ${index + 1} has seq ${line.seq}`);
    if (line.prev !== prev) problems.push(`line ${index + 1} does not follow the line before`);
    const { hash, ...rest } = line;
    if (lineHash(rest) !== hash) problems.push(`line ${index + 1} has a wrong hash`);
    if (keys.has(line.key)) problems.push(`key ${line.key} appears twice`);
    if (line.fence < fence) problems.push(`line ${index + 1} has fence ${line.fence} below ${fence}`);
    keys.add(line.key);
    fence = Math.max(fence, line.fence);
    prev = hash;
  });
  return problems;
}

/** Where the journal lives. Only the writer below touches it. */
export interface JournalStorage {
  read(): string;
  /** Appends and makes it durable (fsync). May write part of the bytes and crash. */
  append(bytes: string, faults: Faults, point: string): void;
  /** Cuts the file to this many bytes. */
  truncate(length: number): void;
  /** Keeps torn bytes apart, under their hash. */
  quarantine(bytes: string, hash: string): void;
  /** Runs fn under an exclusive lock. */
  locked<T>(fn: () => T): T;
}

export class Journal {
  constructor(
    private readonly storage: JournalStorage,
    private readonly faults: Faults = NO_FAULTS,
  ) {}

  /** The complete lines; refuses a broken chain. */
  lines(): JournalLine[] {
    const parsed = parseJournal(this.storage.read());
    const problems = verifyChain(parsed.lines);
    if (problems.length) throw new LinaBlocked(`journal chain broken: ${problems[0]}`);
    return parsed.lines;
  }

  tail(): string {
    return parseJournal(this.storage.read()).tail;
  }

  /** Moves a torn last line to quarantine (crash table row 4); returns its hash, if any. */
  quarantineTail(fence: number): string | undefined {
    return this.storage.locked(() => {
      const parsed = parseJournal(this.storage.read());
      if (!parsed.tail) return undefined;
      this.refuseStale(parsed.lines, fence);
      const hash = sha256(parsed.tail);
      this.storage.quarantine(parsed.tail, hash);
      this.storage.truncate(parsed.completeLength);
      return hash;
    });
  }

  /**
   * Appends one line under the lock: refuses a torn tail, a fence below the journal's highest,
   * and a key already used; then reads the journal back and checks the line is there.
   */
  append(entry: { key: string; type: JournalType; data: Record<string, unknown> }, fence: number): JournalLine {
    return this.storage.locked(() => {
      const parsed = parseJournal(this.storage.read());
      if (parsed.tail) throw new JournalRefused("the journal ends in a torn line: reconcile first");
      const problems = verifyChain(parsed.lines);
      if (problems.length) throw new LinaBlocked(`journal chain broken: ${problems[0]}`);
      this.refuseStale(parsed.lines, fence);
      if (parsed.lines.some(({ key }) => key === entry.key)) throw new JournalRefused(`key ${entry.key} is already in the journal`);
      const last = parsed.lines.at(-1);
      const draft = { seq: (last?.seq ?? 0) + 1, key: entry.key, type: entry.type, fence, data: entry.data, prev: last?.hash ?? GENESIS };
      const line: JournalLine = { ...draft, hash: lineHash(draft) };
      this.storage.append(`${JSON.stringify(line)}\n`, this.faults, `write:${entry.type}`);
      const back = parseJournal(this.storage.read()).lines.at(-1);
      if (!back || back.hash !== line.hash) throw new LinaBlocked(`line ${entry.key} did not read back`);
      return line;
    });
  }

  private refuseStale(lines: readonly JournalLine[], fence: number) {
    const highest = lines.reduce((max, line) => Math.max(max, line.fence), 0);
    if (highest > fence) throw new JournalRefused(`fence ${fence} is below the journal's ${highest}: a newer worker holds the lease`);
  }
}

/** Journal storage in memory, for tests and simulation. */
export class MemoryJournalStorage implements JournalStorage {
  text = "";
  readonly quarantined: { bytes: string; hash: string }[] = [];

  read() {
    return this.text;
  }

  append(bytes: string, faults: Faults, point: string) {
    if (faults.tear(point)) {
      this.text += bytes.slice(0, Math.max(1, Math.floor(bytes.length / 2)));
      throw new Crash(`${point} (torn)`);
    }
    this.text += bytes;
  }

  truncate(length: number) {
    this.text = Buffer.from(this.text).subarray(0, length).toString();
  }

  quarantine(bytes: string, hash: string) {
    this.quarantined.push({ bytes, hash });
  }

  locked<T>(fn: () => T): T {
    return fn();
  }
}
