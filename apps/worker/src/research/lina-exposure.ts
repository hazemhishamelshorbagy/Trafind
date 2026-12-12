/**
 * What: The holdout exposure audit: turns every stored record (backtests, paper accounts, study
 * reads, Mira snapshots, sent messages, office reads) into exposed units and writes a holdout's
 * evidence file for the user to approve.
 *   pnpm research:lina-exposure <H1|H2|H3> [--through YYYY-MM-DD]
 * Why: Revision 5, section 9: only stored records make a unit EXPOSED, and the user approves the
 * evidence before any unit is ELIGIBLE. Where a record does not say which days it showed, the
 * audit takes a stated, generous window rather than guess fewer days.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addDays,
  buildEvidence,
  findHoldout,
  type ExposureRecord,
  type HoldoutEvidence,
  type LinaMarket,
} from "@trafind/trading-core";
import type { ExposureSourceRows } from "@trafind/database";
import type { DataRead } from "./lina-reconstruction.js";
import { RESULTS_ROOT } from "./paths.js";

/** Days before a delivered message that it may describe (reports cover the last day; check-ins hours). */
export const MESSAGE_LOOKBACK_DAYS = 7;
/** Days before an office read that it may show when its query names no range. */
export const READ_LOOKBACK_DAYS = 30;

const day = (date: Date) => date.toISOString().slice(0, 10);
const marketOf = (market: string): LinaMarket | undefined =>
  market === "SPOT" ? "SPOT" : market === "USD_M_FUTURES" || market === "FUTURES" ? "FUTURES" : undefined;
const BOTH: LinaMarket[] = ["SPOT", "FUTURES"];

export function backtestExposures(rows: ExposureSourceRows["backtests"]): ExposureRecord[] {
  return rows.map((row) => ({
    source: "backtest_runs",
    market: marketOf(row.marketType)!,
    symbol: row.symbol,
    start: day(row.startTime),
    end: day(new Date(row.endTimeExclusive.getTime() - 1)),
    reason: `backtest of ${row.strategyName}`,
    ref: `backtest_runs/${row.id}`,
  }));
}

export function paperExposures(rows: ExposureSourceRows["paperAccounts"], through: string): ExposureRecord[] {
  return rows.map((row) => {
    const last = row.lastProcessedOpenTime ?? row.updatedAt;
    return {
      source: "paper_trading",
      market: marketOf(row.marketType)!,
      symbol: row.symbol,
      start: day(row.createdAt),
      end: day(last) > through ? through : day(last),
      reason: `paper account ${row.name} traded it`,
      ref: `paper_accounts/${row.id}`,
    };
  });
}

/** Study reads name markets, not coins: every symbol of the market is exposed. */
export function researchExposures(reads: readonly DataRead[]): ExposureRecord[] {
  return reads.map((read) => ({
    source: "research",
    market: marketOf(read.market)!,
    symbol: "*",
    start: read.start,
    end: addDays(read.end, -1),
    reason: `study ${read.study} ${read.use}`,
    ref: read.source,
  }));
}

export function miraExposures(rows: ExposureSourceRows["miraSnapshots"]): ExposureRecord[] {
  return rows.flatMap((row) =>
    row.markets.map((market) => ({
      source: "mira_snapshots" as const,
      market: marketOf(market)!,
      symbol: row.symbol,
      start: day(row.dataStart),
      end: day(row.dataEnd),
      reason: "Mira described it",
      ref: `mira_snapshots/${row.id}`,
    })),
  );
}

/** A message names symbols, not markets: both markets, over the days it may describe. */
export function messageExposures(rows: ExposureSourceRows["sentMessages"]): ExposureRecord[] {
  return rows.flatMap((row) =>
    row.symbols.flatMap((symbol) =>
      BOTH.map((market) => ({
        source: "sent_messages" as const,
        market,
        symbol,
        start: addDays(day(row.sentAt), -MESSAGE_LOOKBACK_DAYS),
        end: day(row.sentAt),
        reason: `message ${row.key} named it`,
        ref: `sent_messages/${row.id}`,
      })),
    ),
  );
}

function queryDay(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const time = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : undefined;
}

/** An office read: the range its query names, else the days before it was made. */
export function apiReadExposures(rows: ExposureSourceRows["apiReads"]): ExposureRecord[] {
  return rows.flatMap((row) => {
    const query = (row.query ?? {}) as Record<string, string>;
    const named = marketOf(String(query.marketType ?? query.market ?? "").toUpperCase());
    const markets = named ? [named] : BOTH;
    const requested = day(row.requestedAt);
    const start = queryDay(query.startTime ?? query.start ?? query.from) ?? addDays(requested, -READ_LOOKBACK_DAYS);
    let end = queryDay(query.endTime ?? query.end ?? query.to) ?? requested;
    if (end > requested) end = requested;
    if (start > end) return [];
    return markets.map((market) => ({
      source: "api_read_log" as const,
      market,
      symbol: row.symbol ?? "*",
      start,
      end,
      reason: `the office read ${row.path}`,
      ref: `api_read_log/${row.id}`,
    }));
  });
}

export const AUDIT_LIMITS = [
  "Only stored records count (decision 5). Office views before the read log, Telegram before sent_messages, exchange apps, news, social media, the user's own trading and memory are not seen.",
  `A delivered message is taken to describe the ${MESSAGE_LOOKBACK_DAYS} days before it, in both markets.`,
  `An office read without a range is taken to show the ${READ_LOOKBACK_DAYS} days before it; one without a market, both markets; one without a symbol, every symbol.`,
  "Study reads name markets, not coins, so every symbol of the market is exposed.",
  "Warm-up candles a backtest or paper account read before its stored start are not in its row; study warm-ups are listed in lina-c0-report.ts.",
];

export function exposureEvidence(holdoutId: string, rows: ExposureSourceRows, reads: readonly DataRead[], through: string, generatedAt: string): HoldoutEvidence {
  const holdout = findHoldout(holdoutId);
  const records = [
    ...backtestExposures(rows.backtests),
    ...paperExposures(rows.paperAccounts, through),
    ...researchExposures(reads),
    ...miraExposures(rows.miraSnapshots),
    ...messageExposures(rows.sentMessages),
    ...apiReadExposures(rows.apiReads),
  ];
  // Logging covers a day only from the day after it started: that day itself was partly unlogged.
  const unloggedBefore = rows.exposureLoggingSince ? addDays(day(rows.exposureLoggingSince), 1) : addDays(through, 1);
  return buildEvidence({
    holdout,
    generatedAt,
    through,
    unloggedBefore,
    limits: AUDIT_LIMITS,
    records,
    sources: [
      { source: "backtest_runs", query: rows.queries.backtest_runs, rows: rows.backtests.length },
      { source: "paper_trading", query: rows.queries.paper_trading, rows: rows.paperAccounts.length },
      { source: "research", query: "apps/worker/src/research/data-ledger.ts and WARM_UP_READS", rows: reads.length },
      { source: "mira_snapshots", query: rows.queries.mira_snapshots, rows: rows.miraSnapshots.length },
      { source: "sent_messages", query: rows.queries.sent_messages, rows: rows.sentMessages.length },
      { source: "api_read_log", query: rows.queries.api_read_log, rows: rows.apiReads.length },
    ],
  });
}

export function evidenceMarkdown(evidence: HoldoutEvidence): string {
  const bySource = new Map<string, number>();
  for (const e of evidence.exposures) bySource.set(e.source, (bySource.get(e.source) ?? 0) + 1);
  return [
    `# ${evidence.holdout} exposure evidence through ${evidence.through}`,
    "",
    `Market ${evidence.market}. Generated ${evidence.generatedAt}. SHA-256 ${evidence.hash}.`,
    "",
    "| Source | Rows read | Records touching the holdout | Query |",
    "| --- | --- | --- | --- |",
    ...evidence.sources.map((s) => `| ${s.source} | ${s.rows} | ${bySource.get(s.source) ?? 0} | \`${s.query}\` |`),
    "",
    `Units on days before ${evidence.unloggedBefore} are UNLOGGED: they stay ELIGIBLE when no record exposes them, and every confirmation report shows their share.`,
    "",
    "## Exposed",
    "",
    ...(evidence.exposures.length
      ? evidence.exposures.map((e) => `- ${e.start} to ${e.end}, ${e.symbol === "*" ? "every symbol" : e.symbol}: ${e.reason} (${e.source}, ${e.ref})`)
      : ["No stored record touches this holdout."]),
    "",
    "## What this audit cannot see",
    "",
    ...evidence.limits.map((limit) => `- ${limit}`),
    "",
    "## Approval",
    "",
    `No unit is ELIGIBLE until the user commits \`${evidence.holdout}-approval.json\` beside this file:`,
    "",
    "```json",
    JSON.stringify({ holdout: evidence.holdout, evidenceHash: evidence.hash, by: "USER", commit: "<full hash of the commit that added this evidence file>", approvedOn: "<YYYY-MM-DD>" }, null, 2),
    "```",
    "",
  ].join("\n");
}

if (process.argv[1]?.endsWith("lina-exposure.ts")) {
  const holdoutId = process.argv[2];
  if (!holdoutId) {
    console.error("usage: pnpm research:lina-exposure <H1|H2|H3> [--through YYYY-MM-DD]");
    process.exit(2);
  }
  const flag = process.argv.indexOf("--through");
  const through = flag > 0 ? process.argv[flag + 1] : day(new Date(Date.now() - 86_400_000));
  const [{ readExposureSources, prisma }, { studyDataReads }] = await Promise.all([import("@trafind/database"), import("./lina-c0-report.js")]);
  try {
    const evidence = exposureEvidence(holdoutId, await readExposureSources(), studyDataReads(), through, new Date().toISOString());
    const folder = join(RESULTS_ROOT, "lina-holdouts");
    mkdirSync(folder, { recursive: true });
    const name = `${evidence.holdout}-evidence-${evidence.through}`;
    writeFileSync(join(folder, `${name}.json`), `${JSON.stringify(evidence, null, 1)}\n`);
    writeFileSync(join(folder, `${name}.md`), evidenceMarkdown(evidence));
    console.log(`${name}: ${evidence.exposures.length} exposed records, UNLOGGED before ${evidence.unloggedBefore}, sha256 ${evidence.hash}`);
  } finally {
    await prisma.$disconnect();
  }
}
