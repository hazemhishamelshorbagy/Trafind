/**
 * What: The pre-registration of a research study as data: hypothesis, family, kind, data,
 * periods, candidates, costs, minimum sample, and pass rules a program can check.
 * Why: Rules written only as prose can't be checked by code and could be reworded unnoticed.
 * A spec is committed before the first run, and the study runner refuses a changed one.
 */

export type StrategyFamily = "TREND" | "MOMENTUM" | "MEAN_REVERSION" | "ARBITRAGE" | "CARRY";
/** Exploratory work finds leads only; only confirmatory work can be accepted. */
export type StudyKind = "EXPLORATORY" | "CONFIRMATORY";
export type ResearchMarket = "SPOT" | "USD_M_FUTURES";
export type StudyDecision = "ACCEPT" | "REJECT" | "INCONCLUSIVE";

export interface StudyPeriod {
  /** Inclusive, UTC, "YYYY-MM-DD". */
  start: string;
  /** Exclusive, UTC, "YYYY-MM-DD". */
  end: string;
}

export interface PassRules {
  /** Least net result at double costs for the account run, in the account's currency. */
  minNetDouble: number;
  /** The signal-only run must also beat minNetDouble at double costs. */
  requireSignalOnlyProfit: boolean;
  /** Least deflated Sharpe ratio over all registered candidates; null to skip. */
  minDeflatedSharpe: number | null;
  /** Largest Holm-adjusted p-value of the candidate's daily returns; null to skip. */
  maxHolmP: number | null;
  /** Largest share of block-bootstrap resamples without a profit; null to skip. */
  maxNoProfitShare: number | null;
  /** Every neighbour must share the candidate's sign at double costs. */
  neighboursSameSign: boolean;
  /** Still profitable without its five best trades. */
  profitWithoutBestFive: boolean;
}

export interface StudySpec {
  id: string;
  title: string;
  family: StrategyFamily;
  kind: StudyKind;
  /** The behaviour, where it appears, and what it predicts. */
  hypothesis: string;
  /** Why it could exist. */
  mechanism: string;
  /** The result that would reject it. */
  disproof: string;
  /** A study or measurement this one confirms. */
  parent?: string;
  market: ResearchMarket;
  /** How the coins are chosen; point-in-time and with delisted contracts where possible. */
  universe: string;
  /** Data the study needs, e.g. "1h candles", "funding". */
  data: string[];
  periods: { development: StudyPeriod; hidden?: StudyPeriod };
  /** Candidates judged; each must be in the candidate register before the first run. */
  candidates: string[];
  /** Run only to show stability; never chosen. */
  neighbours: string[];
  /** Least number of trades (or events) per period to judge. */
  sampleMin: number;
  rules: PassRules;
  /** Path of the script that re-derives the result without the runner. */
  checkScript?: string;
}

export const DEFAULT_PASS_RULES: Readonly<PassRules> = {
  minNetDouble: 0,
  requireSignalOnlyProfit: true,
  minDeflatedSharpe: 0.95,
  maxHolmP: 0.05,
  maxNoProfitShare: 0.2,
  neighboursSameSign: true,
  profitWithoutBestFive: true,
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Problems with a spec; empty when it may be registered. */
export function validateStudySpec(spec: StudySpec): string[] {
  const problems: string[] = [];
  const need = (value: string | undefined, name: string) => {
    if (!value || !value.trim()) problems.push(`${name} is required`);
  };
  need(spec.id, "id");
  if (spec.id && !/^[a-z0-9-]+$/.test(spec.id)) problems.push("id may hold only a-z, 0-9 and -");
  need(spec.title, "title");
  need(spec.hypothesis, "hypothesis");
  need(spec.mechanism, "mechanism");
  need(spec.disproof, "disproof");
  need(spec.universe, "universe");
  const period = (value: StudyPeriod | undefined, name: string) => {
    if (!value) return;
    if (!DATE.test(value.start) || !DATE.test(value.end) || Number.isNaN(Date.parse(value.start)) || Number.isNaN(Date.parse(value.end))) {
      problems.push(`${name} dates must be YYYY-MM-DD`);
    } else if (value.start >= value.end) {
      problems.push(`${name} must end after it starts`);
    }
  };
  period(spec.periods.development, "development");
  period(spec.periods.hidden, "hidden");
  if (spec.periods.hidden && spec.periods.hidden.start < spec.periods.development.end) {
    problems.push("the hidden period must start after the development period ends");
  }
  if (!spec.candidates.length) problems.push("at least one candidate is required");
  const names = [...spec.candidates, ...spec.neighbours];
  if (new Set(names).size !== names.length) problems.push("candidate and neighbour names must be unique");
  if (!Number.isInteger(spec.sampleMin) || spec.sampleMin < 1) problems.push("sampleMin must be a positive integer");
  const { rules } = spec;
  for (const [name, value] of [["minDeflatedSharpe", rules.minDeflatedSharpe], ["maxHolmP", rules.maxHolmP], ["maxNoProfitShare", rules.maxNoProfitShare]] as const) {
    if (value !== null && !(value > 0 && value <= 1)) problems.push(`${name} must be in (0, 1] or null`);
  }
  if (!Number.isFinite(rules.minNetDouble)) problems.push("minNetDouble must be a number");
  if (spec.kind === "CONFIRMATORY" && !spec.parent) problems.push("a confirmatory study names the work it confirms (parent)");
  if (spec.family === "CARRY" && spec.market === "SPOT") problems.push("carry needs Futures funding");
  return problems;
}

/** Months (UTC "YYYY-MM") a period touches. */
export function monthsOf(period: StudyPeriod): string[] {
  const months: string[] = [];
  const end = new Date(`${period.end}T00:00:00Z`).getTime();
  for (let date = new Date(`${period.start.slice(0, 7)}-01T00:00:00Z`); date.getTime() < end; date.setUTCMonth(date.getUTCMonth() + 1)) {
    months.push(date.toISOString().slice(0, 7));
  }
  return months;
}
