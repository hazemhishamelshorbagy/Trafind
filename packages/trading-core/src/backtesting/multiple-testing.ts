/**
 * What: How likely a strategy's Sharpe ratio is to be real after many candidates were tried:
 * the expected best Sharpe of luck alone, and the deflated Sharpe ratio (Bailey and López de
 * Prado, 2014).
 * Why: About 56 candidates have been tried here. The best of that many would look good by
 * chance, so a pass must clear a bar that rises with every candidate tried.
 */

const EULER_GAMMA = 0.5772156649015329;

/** The standard normal distribution function. */
export function normalCdf(x: number): number {
  // Abramowitz and Stegun 7.1.26 on erf, accurate to about 1.5e-7.
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** The inverse of normalCdf (Acklam's rational approximation, relative error below 1.2e-9). */
export function inverseNormalCdf(p: number): number {
  if (!(p > 0 && p < 1)) {
    throw new Error("Probability must be between 0 and 1");
  }
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  let x: number;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p > 1 - low) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  return x;
}

/**
 * The Sharpe ratio the best of `trials` unrelated candidates would reach by luck, when their
 * Sharpe ratios spread with this standard deviation around zero.
 */
export function expectedMaxSharpe(trials: number, sharpeStd: number): number {
  if (!Number.isInteger(trials) || trials < 1 || !(sharpeStd >= 0)) {
    throw new Error("Invalid trials or spread");
  }
  if (trials === 1) {
    return 0;
  }
  return sharpeStd * (
    (1 - EULER_GAMMA) * inverseNormalCdf(1 - 1 / trials) +
    EULER_GAMMA * inverseNormalCdf(1 - 1 / (trials * Math.E))
  );
}

export interface SharpeSample {
  /** Mean over standard deviation of the period returns (not annualized). */
  sharpe: number;
  /** Number of period returns. */
  observations: number;
  skewness: number;
  /** Plain kurtosis: 3 for a normal distribution. */
  kurtosis: number;
}

/** Sharpe ratio, skewness and kurtosis of period returns, for deflatedSharpe. */
export function describeReturns(returns: readonly number[]): SharpeSample {
  const n = returns.length;
  if (n < 3 || !returns.every(Number.isFinite)) {
    throw new Error("At least three finite returns are required");
  }
  const mean = returns.reduce((sum, value) => sum + value, 0) / n;
  const moment = (power: number) => returns.reduce((sum, value) => sum + (value - mean) ** power, 0) / n;
  const variance = moment(2);
  if (variance === 0) {
    throw new Error("Returns do not vary");
  }
  const std = Math.sqrt(variance);
  return {
    sharpe: mean / std,
    observations: n,
    skewness: moment(3) / std ** 3,
    kurtosis: moment(4) / variance ** 2,
  };
}

/**
 * Probability that the true Sharpe ratio is above the best that `trials` candidates would
 * reach by luck. `sharpeStd` is the spread of the candidates' Sharpe ratios, in the same
 * (per-period) units as the sample.
 */
export function deflatedSharpe(sample: SharpeSample, trials: number, sharpeStd: number): number {
  const { sharpe, observations, skewness, kurtosis } = sample;
  if (observations < 2) {
    throw new Error("At least two observations are required");
  }
  const benchmark = expectedMaxSharpe(trials, sharpeStd);
  const spread = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe * sharpe;
  if (!(spread > 0)) {
    throw new Error("The returns' shape gives no valid spread");
  }
  return normalCdf(((sharpe - benchmark) * Math.sqrt(observations - 1)) / Math.sqrt(spread));
}

/**
 * Upper bound on the expected best of `trials` standardised test statistics, sqrt(2 ln N).
 * It holds whatever their correlations, negative ones included, so trials measured on
 * different candles and periods can be counted together. Lina's DSR* filter uses it.
 */
export function maxStatisticBound(trials: number): number {
  if (!Number.isInteger(trials) || trials < 1) {
    throw new Error("Invalid trials");
  }
  return Math.sqrt(2 * Math.log(trials));
}

/**
 * The spread of Sharpe ratios that luck alone gives over `observations` returns: about
 * 1/sqrt(observations). A study with one candidate (or near-identical ones) has no spread of its
 * own, which would make the deflated Sharpe ratio no stricter than a plain test, so the spread
 * used is at least this.
 */
export function nullSharpeSpread(observations: number): number {
  if (!(observations >= 2)) {
    throw new Error("At least two observations are required");
  }
  return 1 / Math.sqrt(observations);
}
