/**
 * What: Lina's journal and result files on disk: append with fsync under an exclusive lock file,
 * truncate a torn tail, quarantine its bytes, and result files written whole (temp file, fsync,
 * rename).
 * Why: Revision 5, section 11. Each campaign has its own journal,
 * apps/worker/research-journal/lina-<campaign>.jsonl, because its ledger and mirror are per campaign;
 * it is committed with every batch so git keeps a copy off the machine. The rules of writing it
 * live in trading-core's Journal; this file only gives it a durable place.
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Crash, sha256, type Faults, type JournalStorage, type ResultStore } from "@trafind/trading-core";
import { REPO_ROOT } from "./paths.js";

export const LINA_JOURNAL_DIR = join(REPO_ROOT, "apps/worker/research-journal");
export const JOURNAL_FILE = /^lina-([a-z0-9-]+)\.jsonl$/;

export function linaJournalPath(campaign: string, dir = LINA_JOURNAL_DIR): string {
  if (!/^[a-z0-9-]+$/.test(campaign)) throw new Error(`not a campaign id: ${campaign}`);
  return join(dir, `lina-${campaign}.jsonl`);
}

export const linaResultsDir = (campaign: string, dir = LINA_JOURNAL_DIR) => join(dir, "results", campaign);

/** A lock older than this was left by a dead process; the fence, not the lock, keeps writes safe. */
const STALE_LOCK_MS = 120_000;
const LOCK_WAIT_MS = 10_000;

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function fsyncDirectory(path: string) {
  try {
    const fd = openSync(path, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // Windows cannot open a directory for fsync; the rename is still atomic there.
  }
}

export class FileJournalStorage implements JournalStorage {
  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
  }

  read(): string {
    return existsSync(this.path) ? readFileSync(this.path, "utf8") : "";
  }

  append(bytes: string, faults: Faults, point: string): void {
    const fd = openSync(this.path, "a");
    try {
      if (faults.tear(point)) {
        writeSync(fd, bytes.slice(0, Math.max(1, Math.floor(bytes.length / 2))));
        fsyncSync(fd);
        throw new Crash(`${point} (torn)`);
      }
      writeSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  truncate(length: number): void {
    truncateSync(this.path, length);
    const fd = openSync(this.path, "r+");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  quarantine(bytes: string, hash: string): void {
    const dir = join(dirname(this.path), "quarantine");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${hash}.bytes`), bytes, { flag: "w" });
  }

  locked<T>(fn: () => T): T {
    const lock = `${this.path}.lock`;
    const deadline = Date.now() + LOCK_WAIT_MS;
    let fd: number | undefined;
    while (fd === undefined) {
      try {
        fd = openSync(lock, "wx");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) rmSync(lock, { force: true });
        else if (Date.now() > deadline) throw new Error(`the journal lock ${lock} is held`);
        else sleep(25);
      }
    }
    try {
      writeSync(fd, String(process.pid));
      return fn();
    } finally {
      closeSync(fd);
      rmSync(lock, { force: true });
    }
  }
}

/** One file per run, written whole: a temp file, fsync, then rename. */
export class FileResultStore implements ResultStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private file(hypothesis: string, run: number) {
    if (!/^[A-Za-z0-9-]+$/.test(hypothesis)) throw new Error(`not a hypothesis id: ${hypothesis}`);
    return join(this.dir, `${hypothesis}.${run}.json`);
  }

  read(hypothesis: string, run: number): string | undefined {
    const file = this.file(hypothesis, run);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  }

  write(hypothesis: string, run: number, content: string): void {
    const file = this.file(hypothesis, run);
    const temp = `${file}.${process.pid}.tmp`;
    const fd = openSync(temp, "w");
    try {
      writeSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
    fsyncDirectory(this.dir);
  }
}

/** The hash a RUN_FINISHED line holds for a result file. */
export const resultHash = sha256;
