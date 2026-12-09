/**
 * What: Applies an exchange's order rules (price step, quantity step, minimums).
 * Why: A simulated entry should be one the exchange would accept. Exits are
 * never restricted, so a stop or risk limit always closes the position.
 */

/** Market-order rules for one symbol on one market. */
export interface SymbolRules {
  tickSize: number;
  stepSize: number;
  minQuantity: number;
  maxQuantity: number;
  /** Minimum order value in the quote currency. */
  minNotional: number;
}

export function validateSymbolRules(rules: SymbolRules): void {
  const { tickSize, stepSize, minQuantity, maxQuantity, minNotional } = rules;
  const valid =
    [tickSize, stepSize, minQuantity, maxQuantity, minNotional].every(Number.isFinite) &&
    tickSize > 0 &&
    stepSize > 0 &&
    minQuantity >= 0 &&
    maxQuantity > 0 &&
    maxQuantity >= minQuantity &&
    minNotional >= 0;

  if (!valid) {
    throw new Error("Invalid symbol rules");
  }
}

function countDecimals(step: number): number {
  const [mantissa, exponent = "0"] = String(step).toLowerCase().split("e");
  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent));
}

/**
 * Largest multiple of `step` that does not exceed `value`. Plain division is
 * not enough: 0.3 / 0.1 is 2.9999999999999996, which would floor to 0.2.
 */
export function floorToStep(value: number, step: number): number {
  const decimals = countDecimals(step);
  const multiple = (count: number) => Number((count * step).toFixed(decimals));
  const nearest = Math.round(value / step);

  return multiple(nearest) <= value ? multiple(nearest) : multiple(nearest - 1);
}

/** Smallest multiple of `step` that is not below `value`. */
export function ceilToStep(value: number, step: number): number {
  const floored = floorToStep(value, step);
  return floored === value
    ? floored
    : Number((floored + step).toFixed(countDecimals(step)));
}

export type EntryRejection = "BELOW_MIN_QUANTITY" | "BELOW_MIN_NOTIONAL";

/**
 * Rounds an entry down to a valid quantity, or says why it cannot be placed.
 * `lowestPrice` is the lowest price at which the order value must still meet
 * the minimum.
 */
export function fitEntryQuantity(
  quantity: number,
  lowestPrice: number,
  rules: SymbolRules,
): { quantity: number; rejection: EntryRejection | null } {
  const fitted = floorToStep(Math.min(quantity, rules.maxQuantity), rules.stepSize);

  if (fitted <= 0 || fitted < rules.minQuantity) {
    return { quantity: 0, rejection: "BELOW_MIN_QUANTITY" };
  }
  if (fitted * lowestPrice < rules.minNotional) {
    return { quantity: 0, rejection: "BELOW_MIN_NOTIONAL" };
  }
  return { quantity: fitted, rejection: null };
}
