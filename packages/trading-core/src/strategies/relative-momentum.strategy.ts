/**
 * What: Ranks coins by their recent return, and holds one coin while it is among the
 * best (long) or the worst (short).
 * Why: Strategy 3 of study 6. Each coin has its own account, so the shared engine does
 * the fills. It is not registered for accounts, which see only their own coin.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { calculateCandleATR } from "../indicators/atr.js";
import { HOLD } from "./entry-signals.js";

const ATR_PERIOD = 14;
const HISTORY = 200;

/** For every close time, the wanted side of each coin that is not left out. */
export type RankedSides = ReadonlyMap<number, ReadonlyMap<string, PositionSide>>;

/**
 * The best and the worst fifth by the return of the last `lookback` candles. A coin
 * without that history, or that no longer trades, is not ranked.
 */
export function rankByMomentum(coins: ReadonlyMap<string, Candle[]>, lookback: number): RankedSides {
  const returns = new Map<number, Array<{ coin: string; value: number }>>();
  for (const [coin, candles] of coins) {
    for (let index = lookback; index < candles.length; index++) {
      const time = candles[index].closeTime.getTime();
      const entries = returns.get(time) ?? [];
      entries.push({ coin, value: candles[index].close / candles[index - lookback].close - 1 });
      returns.set(time, entries);
    }
  }

  return new Map(
    [...returns].map(([time, entries]) => {
      const sorted = [...entries].sort(
        (left, right) => right.value - left.value || left.coin.localeCompare(right.coin),
      );
      const group = Math.floor(sorted.length / 5);
      return [
        time,
        new Map(
          sorted.map(({ coin }, place): [string, PositionSide] => [
            coin,
            place < group ? "LONG" : place >= sorted.length - group ? "SHORT" : "FLAT",
          ]),
        ),
      ];
    }),
  );
}

/**
 * The stop is a distant emergency exit, because the engine opens nothing without one.
 * `stoppedFrom` is when the portfolio's loss limit ended trading.
 */
export function createRelativeMomentumStrategy(
  coin: string,
  sides: RankedSides,
  stopAtr: number,
  stoppedFrom = Infinity,
): Strategy {
  return {
    name: "Relative momentum",
    minimumCandles: HISTORY,
    lookbackCandles: HISTORY,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < HISTORY) {
        return { action: "HOLD", reason: `Need at least ${HISTORY} candles` };
      }
      const { close, closeTime } = candles[candles.length - 1];
      const time = closeTime.getTime();
      const wanted = time >= stoppedFrom ? "FLAT" : (sides.get(time)?.get(coin) ?? "FLAT");
      if (wanted === position) {
        return HOLD;
      }
      if (position !== "FLAT") {
        return { action: position === "LONG" ? "SELL" : "BUY", reason: "Left its group" };
      }
      const side = wanted === "LONG" ? 1 : -1;
      const stopLoss = close - side * stopAtr * calculateCandleATR(candles, ATR_PERIOD).at(-1)!;
      return stopLoss > 0
        ? { action: side === 1 ? "BUY" : "SELL", reason: `Joined the ${side === 1 ? "best" : "worst"} fifth`, stopLoss }
        : HOLD;
    },
  };
}
