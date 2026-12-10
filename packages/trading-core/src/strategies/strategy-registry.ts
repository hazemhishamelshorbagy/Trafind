import type { Strategy } from "../backtesting/backtest.types.js";
import {
  emaTrendPullbackLongShortStrategy,
  emaTrendPullbackStrategy
} from "./ema-trend-pullback.strategy.js";
import { emaCrossStrategy } from "./trend-following.strategy.js";

const strategies: Record<string, Strategy> = {
  [emaTrendPullbackStrategy.name]: emaTrendPullbackStrategy,
  [emaTrendPullbackLongShortStrategy.name]: emaTrendPullbackLongShortStrategy,
  [emaCrossStrategy.name]: emaCrossStrategy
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
