/**
 * What: Lina's frozen measurement blocks, and how one event is measured: a 1x isolated position
 * with liquidation, at double costs, with funding on Futures.
 * Why: Revision 5, section 5. A hypothesis names its block and the block is hashed into its id,
 * so the metric, costs and tests can never be chosen after a result. The 1x isolated model caps
 * a loss at the margin plus costs (x_t >= -1 - c), which the e-process of C1b relies on; a
 * block without it is refused.
 */
import { TAKER_FEE_RATES } from "../backtesting/backtest.config.js";
import { LINA_RULES } from "./lina-rules.js";
import type { ResearchMarket } from "./study-spec.js";

/** Slippage per market order, as the backtests use. */
const SLIPPAGE = 0.0005;
/** The engine's estimate of Binance's lowest maintenance margin rate. */
export const MAINTENANCE_MARGIN_RATE = 0.005;

/** Fee and slippage for opening and closing once, doubled, per market. */
export const DOUBLE_ROUND_TRIP: Readonly<Record<ResearchMarket, number>> = Object.freeze({
  SPOT: 2 * 2 * (TAKER_FEE_RATES.SPOT + SLIPPAGE),
  USD_M_FUTURES: 2 * 2 * (TAKER_FEE_RATES.USD_M_FUTURES + SLIPPAGE),
});

export type PrimaryMetric = "net" | "hitRate" | "sharpe";

export interface MeasurementBlock {
  /** For example "m-futures-net-v2". */
  id: string;
  rulesVersion: string;
  primary: PrimaryMetric;
  position: { model: "isolated"; leverage: 1; liquidation: true; maintenanceMarginRate: number };
  costs: { name: string; roundTrip: number };
  /** The same side and horizon from every candle of the universe on the same days. */
  baseline: "universe-same-side";
  /** Floor of 1 + y_t in the relative return z_t. */
  denominatorFloor: number;
  /** Leg 1 on z clipped to ±k, k = clipSpreads × the member's discovery spread of z. */
  leg1: { test: "e-process-clipped-v1"; betting: string; clipSpreads: number; seedWeight: number };
  leg2: { test: "block-bootstrap-v1"; blockDays: number; samples: number; seed: number };
  minEventDays: { discovery: number; slice: number };
}

function block(market: ResearchMarket, primary: PrimaryMetric): MeasurementBlock {
  const name = market === "SPOT" ? "spot" : "futures";
  return Object.freeze({
    id: `m-${name}-${primary === "hitRate" ? "hit-rate" : primary}-v2`,
    rulesVersion: LINA_RULES.version,
    primary,
    position: Object.freeze({ model: "isolated" as const, leverage: 1 as const, liquidation: true as const, maintenanceMarginRate: MAINTENANCE_MARGIN_RATE }),
    costs: Object.freeze({ name: `${name}-double-v1`, roundTrip: DOUBLE_ROUND_TRIP[market] }),
    baseline: "universe-same-side" as const,
    denominatorFloor: 0.05,
    leg1: Object.freeze({
      test: "e-process-clipped-v1" as const,
      betting: LINA_RULES.leg1.betting,
      clipSpreads: LINA_RULES.leg1.clipSpreads,
      seedWeight: LINA_RULES.leg1.seedWeight,
    }),
    leg2: Object.freeze({
      test: "block-bootstrap-v1" as const,
      blockDays: LINA_RULES.confirmation.bootstrapBlockDays,
      samples: LINA_RULES.confirmation.bootstrapSamples,
      seed: 20261211,
    }),
    minEventDays: Object.freeze({
      discovery: LINA_RULES.discovery.minEventDays,
      slice: LINA_RULES.confirmation.minEventDaysPerSlice,
    }),
  });
}

/**
 * The blocks of rules v2. A new block is a new version in a commit, never an edit. The v1 blocks
 * (unclipped Leg 1) were removed with rules v1: no hypothesis was ever registered with one.
 */
export const MEASUREMENT_BLOCKS_V2: readonly MeasurementBlock[] = Object.freeze(
  (["SPOT", "USD_M_FUTURES"] as const).flatMap((market) =>
    (["net", "hitRate", "sharpe"] as const).map((primary) => block(market, primary)),
  ),
);

export function findMeasurementBlock(id: string): MeasurementBlock | undefined {
  return MEASUREMENT_BLOCKS_V2.find((item) => item.id === id);
}

/**
 * Problems with a block for `market`; empty when it may be used. It must equal one of the
 * frozen v2 blocks of that market exactly, so the isolated cap, costs and tests cannot drift.
 */
export function validateMeasurementBlock(candidate: unknown, market: ResearchMarket): string[] {
  if (typeof candidate !== "object" || candidate === null) {
    return ["measurement: must be a measurement block"];
  }
  const given = candidate as Partial<MeasurementBlock>;
  const problems: string[] = [];
  const position = given.position as Partial<MeasurementBlock["position"]> | undefined;
  if (!position || position.model !== "isolated" || position.leverage !== 1 || position.liquidation !== true) {
    problems.push("measurement.position: must be a 1x isolated position with liquidation, which caps a loss");
  }
  const known = typeof given.id === "string" ? findMeasurementBlock(given.id) : undefined;
  if (!known) {
    problems.push(`measurement.id: "${String(given.id)}" is not a v2 measurement block`);
  } else if (!known.id.startsWith(market === "SPOT" ? "m-spot-" : "m-futures-")) {
    problems.push(`measurement.id: "${known.id}" belongs to the other market`);
  } else if (JSON.stringify(sortKeys(given)) !== JSON.stringify(sortKeys(known))) {
    problems.push(`measurement: differs from the frozen block "${known.id}"`);
  }
  return problems;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/**
 * The loss bound b of the relative return: z_t >= -b. A day that loses its whole margin has
 * 1 + x_t = -c, and dividing by the floor of 1 + y_t gives z_t = -1 - c / floor; the design's
 * "-1 - c" holds only while 1 + x_t >= 0. Leg 1 bets at most 1 / (2b) with this b.
 */
export function relativeLossBound(measurement: Pick<MeasurementBlock, "costs" | "denominatorFloor">): number {
  return 1 + measurement.costs.roundTrip / measurement.denominatorFloor;
}

/** Where a 1x isolated position is liquidated, as the paper engine estimates it. */
export function isolatedLiquidationPrice(entry: number, side: 1 | -1, maintenanceMarginRate = MAINTENANCE_MARGIN_RATE): number {
  return side > 0
    ? (entry * maintenanceMarginRate) / (1 - maintenanceMarginRate)
    : (2 * entry) / (1 + maintenanceMarginRate);
}

export interface PathCandle {
  open: number;
  high: number;
  low: number;
}

export interface MeasuredReturn {
  /** Return of the position before costs and funding; -1 when liquidated. */
  gross: number;
  /** Funding paid (positive) or received (negative), as a share of the position. */
  funding: number;
  /** After costs and funding, never below -1 - costs. */
  net: number;
  liquidated: boolean;
}

/**
 * One position: entry at `held[0].open`, exit at `exitOpen`. On Futures, a price on the way
 * that reaches the liquidation price ends it with the whole margin lost. Spot holds no leverage,
 * so it cannot be liquidated and cannot lose more than the position.
 */
export function measureIsolated(
  held: readonly PathCandle[],
  exitOpen: number,
  side: 1 | -1,
  fundingSum: number,
  market: ResearchMarket,
  measurement: Pick<MeasurementBlock, "position" | "costs">,
): MeasuredReturn {
  const cost = measurement.costs.roundTrip;
  const entry = held[0].open;
  if (market === "USD_M_FUTURES") {
    const liquidation = isolatedLiquidationPrice(entry, side, measurement.position.maintenanceMarginRate);
    if (held.some(({ high, low }) => (side > 0 ? low <= liquidation : high >= liquidation))) {
      return { gross: -1, funding: 0, net: -1 - cost, liquidated: true };
    }
  }
  const gross = side * (exitOpen / entry - 1);
  const funding = side * fundingSum;
  return { gross, funding, net: Math.max(gross - funding - cost, -1 - cost), liquidated: false };
}
