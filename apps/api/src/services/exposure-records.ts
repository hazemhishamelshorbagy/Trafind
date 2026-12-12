/**
 * What: Stores what the office was shown: Mira's descriptions, and which market data was read.
 * Why: Lina's holdout days count as exposed only when a stored record shows it (Revision 5,
 * decision 5). Recording must never break or slow a response, so failures are only logged.
 */
import type { RequestHandler } from "express";

/** Version of the code that writes Mira's descriptions; raise it when describeMarket changes. */
export const MIRA_GENERATOR = "describeMarket-v1";

export interface MiraSnapshotRecord {
  symbol: string;
  dataStart: Date;
  dataEnd: Date;
  /** Whether funding, open interest or the premium index went into the description. */
  usedFutures: boolean;
  content: object;
}

export type MiraSnapshotRecorder = (record: MiraSnapshotRecord) => Promise<void>;

export const recordMiraSnapshot: MiraSnapshotRecorder = async (record) => {
  try {
    const { saveMiraSnapshot } = await import("@trafind/database");
    await saveMiraSnapshot({
      symbol: record.symbol,
      dataStart: record.dataStart,
      dataEnd: record.dataEnd,
      markets: record.usedFutures ? ["SPOT", "USD_M_FUTURES"] : ["SPOT"],
      generator: MIRA_GENERATOR,
      content: JSON.parse(JSON.stringify(record.content))
    });
  } catch (error) {
    console.warn("Mira snapshot not recorded", error instanceof Error ? error.name : "unknown");
  }
};

/** Query fields that say which market data a read showed; anything else is not kept. */
const READ_FIELDS = [
  "symbol",
  "marketType",
  "market",
  "interval",
  "start",
  "end",
  "from",
  "to",
  "startTime",
  "endTime",
  "limit"
] as const;

export interface ApiReadRecord {
  path: string;
  query: Record<string, string>;
  symbol: string | null;
  status: number;
}

export function describeRead(path: string, query: Record<string, unknown>, status: number): ApiReadRecord {
  const kept: Record<string, string> = {};
  for (const field of READ_FIELDS) {
    const value = query[field];
    if (typeof value === "string" && value.length <= 100) {
      kept[field] = value;
    }
  }
  return {
    path: path.slice(0, 200),
    query: kept,
    symbol: kept.symbol ? kept.symbol.toUpperCase().slice(0, 20) : null,
    status
  };
}

const saveRead = async (record: ApiReadRecord) => {
  const { saveApiRead } = await import("@trafind/database");
  await saveApiRead(record);
};

/**
 * Logs each successful GET once its response is sent. Only the path, the market fields of the
 * query and the status are kept: no address, header or token.
 */
export function readLog(save: (record: ApiReadRecord) => Promise<void> = saveRead): RequestHandler {
  return (req, res, next) => {
    if (req.method === "GET") {
      res.on("finish", () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          save(describeRead(req.baseUrl + req.path, req.query as Record<string, unknown>, res.statusCode)).catch((error) => {
            console.warn("API read not recorded", error instanceof Error ? error.name : "unknown");
          });
        }
      });
    }
    next();
  };
}
