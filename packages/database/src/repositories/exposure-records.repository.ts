/**
 * What: Stores what Trafind showed: Mira's descriptions, delivered messages, and the office's
 * market-data reads.
 * Why: Lina's holdout days count as exposed only when a stored record shows it (Revision 5,
 * decision 5). These tables are insert-only; the database refuses changes and deletions.
 */
import { createHash } from "node:crypto";

import { prisma } from "../client.js";
import type { MarketType } from "../generated/prisma/enums.js";
import type { Prisma } from "../generated/prisma/client.js";

/** JSON with object keys sorted, so equal content always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function contentHash(content: unknown): string {
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

export interface SaveMiraSnapshotInput {
  symbol: string;
  dataStart: Date;
  dataEnd: Date;
  markets: MarketType[];
  generator: string;
  content: Prisma.InputJsonValue;
}

/**
 * Stores the description unless it equals the coin's latest one. Returns whether a row was
 * written. A per-coin lock makes the hash chain safe when two requests arrive together.
 */
export async function saveMiraSnapshot(input: SaveMiraSnapshotInput): Promise<boolean> {
  const hash = contentHash(input.content);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`mira-snapshot:${input.symbol}`}))`;
    const latest = await tx.miraSnapshot.findFirst({
      where: { symbol: input.symbol },
      orderBy: { createdAt: "desc" },
      select: { contentHash: true },
    });
    if (latest?.contentHash === hash) {
      return false;
    }
    await tx.miraSnapshot.create({
      data: { ...input, contentHash: hash, previousHash: latest?.contentHash ?? null },
    });
    return true;
  });
}

export interface SaveSentMessageInput {
  key: string;
  severity: string;
  channel: string;
  text: string;
  symbols: string[];
}

export async function saveSentMessage(input: SaveSentMessageInput): Promise<void> {
  await prisma.sentMessage.create({ data: input });
}

export interface SaveApiReadInput {
  path: string;
  query: Prisma.InputJsonValue;
  symbol: string | null;
  status: number;
}

export async function saveApiRead(input: SaveApiReadInput): Promise<void> {
  await prisma.apiReadLog.create({ data: input });
}

export interface ExposureRecordCount {
  rows: number;
  latest: Date | null;
}

/** How many records each exposure table holds, and when the latest was written. */
export async function countExposureRecords(): Promise<{
  miraSnapshots: ExposureRecordCount;
  sentMessages: ExposureRecordCount;
  apiReads: ExposureRecordCount;
}> {
  const [snapshots, messages, reads] = await Promise.all([
    prisma.miraSnapshot.aggregate({ _count: { _all: true }, _max: { createdAt: true } }),
    prisma.sentMessage.aggregate({ _count: { _all: true }, _max: { sentAt: true } }),
    prisma.apiReadLog.aggregate({ _count: { _all: true }, _max: { requestedAt: true } }),
  ]);
  return {
    miraSnapshots: { rows: snapshots._count._all, latest: snapshots._max.createdAt },
    sentMessages: { rows: messages._count._all, latest: messages._max.sentAt },
    apiReads: { rows: reads._count._all, latest: reads._max.requestedAt },
  };
}

/** Every stored record the holdout exposure audit reads (Revision 5, section 9). */
export interface ExposureSourceRows {
  backtests: { id: string; symbol: string; marketType: MarketType; strategyName: string; startTime: Date; endTimeExclusive: Date }[];
  paperAccounts: { id: string; name: string; symbol: string; marketType: MarketType; createdAt: Date; lastProcessedOpenTime: Date | null; updatedAt: Date }[];
  miraSnapshots: { id: string; symbol: string; markets: MarketType[]; dataStart: Date; dataEnd: Date }[];
  sentMessages: { id: string; key: string; sentAt: Date; symbols: string[] }[];
  apiReads: { id: bigint; path: string; requestedAt: Date; query: unknown; symbol: string | null }[];
  /** When the migration that started logging reads, reports and Mira finished; null if not applied. */
  exposureLoggingSince: Date | null;
  /** The query text of each source, for the evidence file. */
  queries: Record<"backtest_runs" | "paper_trading" | "mira_snapshots" | "sent_messages" | "api_read_log", string>;
}

export async function readExposureSources(): Promise<ExposureSourceRows> {
  const [backtests, paperAccounts, miraSnapshots, sentMessages, apiReads, migration] = await Promise.all([
    prisma.backtestRun.findMany({ select: { id: true, symbol: true, marketType: true, strategyName: true, startTime: true, endTimeExclusive: true } }),
    prisma.paperAccount.findMany({ select: { id: true, name: true, symbol: true, marketType: true, createdAt: true, lastProcessedOpenTime: true, updatedAt: true } }),
    prisma.miraSnapshot.findMany({ select: { id: true, symbol: true, markets: true, dataStart: true, dataEnd: true } }),
    prisma.sentMessage.findMany({ select: { id: true, key: true, sentAt: true, symbols: true } }),
    prisma.apiReadLog.findMany({ where: { status: { lt: 400 } }, select: { id: true, path: true, requestedAt: true, query: true, symbol: true } }),
    prisma.$queryRaw<{ finished_at: Date | null }[]>`
      SELECT finished_at FROM _prisma_migrations
      WHERE migration_name LIKE '%_add_exposure_records' AND rolled_back_at IS NULL
      ORDER BY finished_at LIMIT 1`,
  ]);
  return {
    backtests,
    paperAccounts,
    miraSnapshots,
    sentMessages,
    apiReads,
    exposureLoggingSince: migration[0]?.finished_at ?? null,
    queries: {
      backtest_runs: "SELECT id, symbol, marketType, strategyName, startTime, endTimeExclusive FROM backtest_runs",
      paper_trading: "SELECT id, name, symbol, marketType, createdAt, lastProcessedOpenTime, updatedAt FROM paper_accounts",
      mira_snapshots: "SELECT id, symbol, markets, dataStart, dataEnd FROM mira_snapshots",
      sent_messages: "SELECT id, key, sentAt, symbols FROM sent_messages",
      api_read_log: "SELECT id, path, requestedAt, query, symbol FROM api_read_log WHERE status < 400",
    },
  };
}
