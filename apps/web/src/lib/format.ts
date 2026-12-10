/**
 * What: Formats money, prices, percentages, and UTC times for the office.
 * Why: The same number must read the same in every room.
 */
const MINUS = "−";

function signed(value: number, text: string): string {
  return value < 0 ? `${MINUS}${text}` : value > 0 ? `+${text}` : text;
}

export function formatPercent(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  return signed(rounded, `${Math.abs(rounded).toFixed(digits)}%`);
}

export function formatMoney(value: number): string {
  const text = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? MINUS : ""}${text} USDT`;
}

export function formatMoneyChange(value: number): string {
  const rounded = Number(value.toFixed(2));
  return signed(rounded, formatMoney(Math.abs(rounded)));
}

/** Keeps about five significant digits, so XRP and BTC both stay readable. */
export function formatPrice(value: number): string {
  const digits = value >= 1000 ? 1 : value >= 10 ? 2 : 4;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatQuantity(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function formatDate(value: string | number): string {
  return DATE.format(new Date(value));
}

/** For "when do I look again": the reader's own clock. Use it only in the browser. */
export function formatLocalTime(value: string | number): string {
  return new Date(value).toLocaleString("en-GB", { weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

/** Candles are stored in UTC, so times are shown in UTC too. */
export function formatDateTime(value: string | number): string {
  return `${DATE_TIME.format(new Date(value))} UTC`;
}
