const SUPPORTED_SYMBOL = "SOLUSDT";

export function getTradingSymbol(value = process.env.SYMBOL): string {
  const symbol = value === undefined ? SUPPORTED_SYMBOL : value;

  if (symbol.trim().length === 0 || symbol !== SUPPORTED_SYMBOL) {
    throw new Error(
      `Unsupported trading symbol "${symbol}". Only ${SUPPORTED_SYMBOL} is supported.`,
    );
  }

  return symbol;
}
