import type { Strategy } from "../backtesting/backtest.types.js";
import { emaTrendPullbackStrategy } from "./ema-trend-pullback.strategy.js";

const strategies: Record<string, Strategy> = {
  "EMA Trend Pullback": emaTrendPullbackStrategy
};

export function getStrategy(strategyName: string): Strategy {
  const strategy = strategies[strategyName];

  if (!strategy) {
    throw new Error(`Unknown trading strategy: ${strategyName}`);
  }

  return strategy;
}

export function getAvailableStrategies(): string[] {
  return Object.keys(strategies);
}