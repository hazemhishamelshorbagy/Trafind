/**
 * What: The office staff, and what each one reports from live data.
 * Why: Every mood and sentence must come from stored facts, so the rules live
 * in pure functions that can be tested.
 */
import type {
  BacktestSummary,
  CarryReport,
  CandleSeriesStatus,
  DataStatus,
  Headline,
  LinaStatus,
  MarketEvent,
  MarketReport,
  News,
  TrustLevel,
  PaperAccount,
} from "./types";
import { formatMoney, formatPercent } from "./format";

export type TeamMemberId =
  | "data"
  | "news"
  | "markets"
  | "research"
  | "trading"
  | "futures"
  | "arbitrage"
  | "behaviour"
  | "risk"
  | "finance"
  | "systems";

export interface TeamMember {
  id: TeamMemberId;
  name: string;
  role: string;
  duty: string;
  color: string;
  /** Shown beside the name, where two people do the same job in different markets. */
  market?: "Spot" | "Futures";
}

export const TEAM: readonly TeamMember[] = [
  {
    id: "data",
    name: "Dex",
    role: "Data keeper",
    duty: "Collects every candle and looks for holes in the history.",
    color: "#2f7fb8",
  },
  {
    id: "news",
    name: "Nora",
    role: "News reader",
    duty: "Collects crypto headlines, checks who else reports them, and hands them to Mira.",
    color: "#c65a94",
  },
  {
    id: "markets",
    name: "Mira",
    role: "Market analyst",
    duty: "Describes what each coin is doing, next to Nora's headlines.",
    color: "#d9822b",
  },
  {
    id: "research",
    name: "Quinn",
    role: "Strategy tester",
    duty: "Replays strategies on past prices, with fees included, and keeps every generated idea he screens.",
    color: "#7a5bc7",
  },
  {
    id: "trading",
    name: "Theo",
    role: "Spot trader",
    duty: "Trades simulated Spot accounts: he buys, then sells. No real money is used.",
    color: "#1f8f74",
    market: "Spot",
  },
  {
    id: "futures",
    name: "Felix",
    role: "Futures trader",
    duty: "Trades simulated Futures accounts, betting on rises and falls, without leverage. No real money is used.",
    color: "#6a8e23",
    market: "Futures",
  },
  {
    id: "arbitrage",
    name: "Cara",
    role: "Arbitrage watcher",
    duty: "Watches the funding Futures traders pay each other and the gap between Spot and Futures prices. She only watches: she never trades.",
    color: "#4a5bd4",
  },
  {
    id: "behaviour",
    name: "Lina",
    role: "Behaviour researcher",
    duty: "Looks for market behaviours under fixed rules and confirms them only on days nobody has seen. She never trades, and a behaviour she confirms still needs a forward test.",
    color: "#2a9db0",
  },
  {
    id: "risk",
    name: "Rhea",
    role: "Risk officer",
    duty: "Stops accounts that lose too much.",
    color: "#c2453f",
  },
  {
    id: "finance",
    name: "Penny",
    role: "Accountant",
    duty: "Counts equity, profit, loss and fees.",
    color: "#b08a1e",
  },
  {
    id: "systems",
    name: "Otto",
    role: "Systems engineer",
    duty: "Keeps the services behind the office running.",
    color: "#51636f",
  },
];

export function getTeamMember(id: string): TeamMember | undefined {
  return TEAM.find((member) => member.id === id);
}

export type Mood = "good" | "busy" | "warning" | "alert" | "away";

export interface Briefing {
  mood: Mood;
  /** A few words for the sign above the desk. */
  headline: string;
  /** One sentence in the employee's own voice. */
  detail: string;
}

/** undefined: still loading. null: the request failed. */
export interface OfficeFacts {
  apiOnline: boolean | undefined;
  data: DataStatus | null | undefined;
  accounts: PaperAccount[] | null | undefined;
  backtests: BacktestSummary[] | null | undefined;
  market: MarketReport | null | undefined;
  news: News | null | undefined;
  carry: CarryReport | null | undefined;
  lina: LinaStatus | null | undefined;
  /** Current time in milliseconds, to notice reports that are too old. */
  now: number;
}

const LOADING: Briefing = {
  mood: "busy",
  headline: "Checking…",
  detail: "Give me a second, I'm looking it up.",
};
const FAILED: Briefing = {
  mood: "away",
  headline: "No answer",
  detail: "I can't reach my records right now. Ask Otto about the systems.",
};

export const EXPECTED_SERIES: readonly {
  marketType: CandleSeriesStatus["marketType"];
  interval: CandleSeriesStatus["interval"];
}[] = [
  { marketType: "spot", interval: "1m" },
  ...(["spot", "usdm"] as const).flatMap((marketType) =>
    (["15m", "1h", "4h", "1d"] as const).map((interval) => ({ marketType, interval })),
  ),
];

/** The share of a risk limit that makes the risk officer speak up. */
export const NEAR_LIMIT = 0.7;

export function coinName(symbol: string): string {
  return symbol.replace(/USDT$/, "");
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function briefData(data: DataStatus): Briefing {
  const wanted = data.symbols.length * EXPECTED_SERIES.length;
  const found = data.symbols.flatMap((symbol) =>
    EXPECTED_SERIES.flatMap(
      ({ marketType, interval }) =>
        data.series.find(
          (series) =>
            series.symbol === symbol &&
            series.marketType === marketType &&
            series.interval === interval,
        ) ?? [],
    ),
  );
  const absent = wanted - found.length;
  const missing = found.reduce((sum, series) => sum + series.missingCandles, 0);
  const behind = found.filter((series) => !series.upToDate).length;

  if (found.length === 0) {
    return {
      mood: "warning",
      headline: "No candles yet",
      detail: "The shelves are empty. Start the worker and I'll begin collecting.",
    };
  }
  if (behind > 0 && !isWorkerRunning(data)) {
    return {
      mood: "warning",
      headline: "Data is behind",
      detail: "No new candles are arriving. The worker may be off.",
    };
  }
  if (behind > 0) {
    return {
      mood: "busy",
      headline: "Catching up",
      detail: `${plural(behind, "chart")} ${behind === 1 ? "isn't" : "aren't"} up to date yet. I'm downloading the rest.`,
    };
  }
  if (absent > 0 || missing > 0) {
    return {
      mood: "busy",
      headline: "Filling gaps",
      detail:
        missing > 0
          ? `${missing.toLocaleString("en-US")} candles are missing across the charts. I keep retrying them.`
          : `${plural(absent, "chart")} still to download.`,
    };
  }
  return {
    mood: "good",
    headline: "Data complete",
    detail: `All ${wanted} charts for ${plural(data.symbols.length, "coin")} are complete and up to date.`,
  };
}

const HOUR = 3_600_000;
/** Crypto headlines normally arrive several times an hour. */
const NEWS_SILENCE = 3 * HOUR;
/** A 1h candle is at most an hour old when the next one closes. */
const OLD_REPORT = 2 * HOUR;

export function recentHeadlines(news: News, now: number): Headline[] {
  return news.headlines.filter(({ publishedAt }) => now - Date.parse(publishedAt) <= 24 * HOUR);
}

function briefNews(news: News, now: number): Briefing {
  if (news.lastArrivedAt === null) {
    return {
      mood: "busy",
      headline: "No news yet",
      detail: "Nothing has arrived yet. The worker brings me the headlines.",
    };
  }
  if (now - Date.parse(news.lastArrivedAt) > NEWS_SILENCE) {
    return {
      mood: "warning",
      headline: "News stopped",
      detail: "No headline has arrived for over three hours. The worker may be off.",
    };
  }
  const recent = recentHeadlines(news, now);
  const official = recent.find(({ source }) => OFFICIAL_SOURCES.includes(source));
  return {
    mood: "good",
    headline: plural(recent.length, "headline"),
    detail: official
      ? `${plural(recent.length, "headline")} in the last 24 hours. From the ${official.source}: "${official.title}".`
      : `${plural(recent.length, "headline")} in the last 24 hours, none from a US authority.`,
  };
}

export const OFFICIAL_SOURCES: readonly string[] = ["Federal Reserve", "SEC", "CFTC"];

/** None says "true" or "fake": titles can't prove that. */
export const TRUST_TEXT: Record<TrustLevel, { label: string; meaning: string }> = {
  official: {
    label: "Official",
    meaning: "The Federal Reserve, the SEC or the CFTC published it.",
  },
  several: {
    label: "Several publishers",
    meaning: "At least three publishers report it in their own words. They can still share one wrong source.",
  },
  unconfirmed: {
    label: "Not confirmed",
    meaning: "I matched fewer than three. It may still be true: the story can be new, or worded differently elsewhere.",
  },
  careful: {
    label: "Be careful",
    meaning: "A rumour, a forecast, an advert, a press release, or a story another headline disputes.",
  },
};

const hasStrongEvidence = ({ trust }: Headline) =>
  trust.level === "official" || trust.level === "several";

/** What the analyst shows for a coin. Each part lists the coin's own news before the market's. */
export function newsForCoin(headlines: readonly Headline[], symbol: string) {
  const about = [
    ...headlines.filter(({ symbols }) => symbols.includes(symbol)),
    ...headlines.filter(({ symbols }) => symbols.length === 0),
  ];
  return {
    strong: about.filter(hasStrongEvidence),
    unconfirmed: about.filter(({ trust }) => trust.level === "unconfirmed"),
    leftOut: about.filter(({ trust }) => trust.level === "careful").length,
  };
}

/** Each sentence follows the coin's name. None says why, or what comes next. */
export const EVENT_TEXT: Record<MarketEvent, string> = {
  "big-rise": "rose at least 8% in 24 hours",
  "big-fall": "fell at least 8% in 24 hours",
  "new-positions-while-rising": "is rising while many new Futures positions open",
  "new-positions-while-falling": "is falling while many new Futures positions open",
  "positions-closing": "has many Futures positions closing",
  "crowded-buyers": "has Futures buyers paying unusually high funding",
  "crowded-sellers": "has Futures sellers paying unusually high funding",
  volatile: "is moving much more than usual",
};

function briefMarket(market: MarketReport, news: OfficeFacts["news"], now: number): Briefing {
  const coins = market.coins.flatMap(({ symbol, report }) =>
    report ? { ...report, name: coinName(symbol), symbol } : [],
  );
  if (coins.length === 0) {
    return {
      mood: "busy",
      headline: "Waiting for data",
      detail: "I need 31 days of candles without a gap before I can describe a coin.",
    };
  }
  if (coins.some(({ asOf }) => now - Date.parse(asOf) > OLD_REPORT)) {
    return {
      mood: "warning",
      headline: "Prices are old",
      detail: "My newest prices are over two hours old. The worker may be off.",
    };
  }
  const unusual = coins.filter(({ events }) => events.length > 0);
  const count = (direction: string) => coins.filter((coin) => coin.direction === direction).length;
  if (unusual.length > 0) {
    const [first] = unusual;
    const headlines = news
      ? recentHeadlines(news, now).filter(
          ({ symbols, trust }) => symbols.includes(first.symbol) && trust.level !== "careful",
        )
      : [];
    const strong = headlines.filter(hasStrongEvidence).length;
    return {
      mood: "warning",
      headline: `${plural(unusual.length, "coin")} unusual`,
      detail: `${first.name} ${EVENT_TEXT[first.events[0]]}${
        headlines.length > 0
          ? `. Nora has ${plural(headlines.length, "headline")} about it, ${strong || "none"} with strong evidence`
          : ""
      }.${unusual.length > 1 ? ` Also look at ${unusual.slice(1).map(({ name }) => name).join(", ")}.` : ""}`,
    };
  }
  if (count("unclear") === coins.length) {
    return {
      mood: "good",
      headline: "No clear direction",
      detail: `Nothing unusual, and none of the ${plural(coins.length, "coin")} has a clear direction.`,
    };
  }
  return {
    mood: "good",
    headline: `${count("rising")} rising, ${count("falling")} falling`,
    detail: `Nothing unusual. Of ${plural(coins.length, "coin")}, ${count("rising")} rising, ${count("falling")} falling, ${count("unclear")} without a clear direction.`,
  };
}

function briefResearch(backtests: BacktestSummary[]): Briefing {
  const [latest] = backtests;
  if (!latest) {
    return {
      mood: "good",
      headline: "Ready to test",
      detail: "No strategy has been tested yet. Pick a coin and I'll replay it.",
    };
  }
  const result = formatPercent(latest.performance.totalReturn);
  return {
    mood: "good",
    headline: `Last test ${result}`,
    detail: `My last test was ${coinName(latest.symbol)} ${latest.marketType === "usdm" ? "Futures" : "Spot"} on ${latest.interval} candles: ${result} after costs. One test proves nothing on its own.`,
  };
}

function briefTrading(accounts: PaperAccount[], market: PaperAccount["marketType"]): Briefing {
  accounts = accounts.filter((account) => account.marketType === market);
  if (accounts.length === 0) {
    return {
      mood: "good",
      headline: "No accounts",
      detail: `Open a ${market === "spot" ? "Spot" : "Futures"} practice account and I'll start trading it.`,
    };
  }
  const open = accounts.filter((account) => account.position.hasOpenPosition).length;
  const active = accounts.filter((account) => account.status === "active").length;
  if (open > 0) {
    return {
      mood: "busy",
      headline: plural(open, "open trade"),
      detail: `I'm holding ${plural(open, "position")} across ${plural(accounts.length, "account")}.`,
    };
  }
  return active > 0
    ? {
        mood: "good",
        headline: "Waiting for a signal",
        detail: `${plural(active, "account")} active, nothing open. I only trade when the strategy says so.`,
      }
    : {
        mood: "away",
        headline: "All paused",
        detail: "Every account is paused, so I'm not trading.",
      };
}

/** Funding is paid at most every 8 hours, so an older event means collection stopped. */
/** Why an order was not placed, in words. Unknown codes are shown as they are. */
const SKIP_REASONS: Record<string, string> = {
  PAUSED: "The account or its portfolio was paused",
  NO_STRATEGY: "Its strategy could not be loaded",
  RISK_LOCK: "Locked after a large loss",
  NO_STOP: "The signal had no stop-loss",
  STOP_PASSED: "The price opened past the stop-loss",
  DRAWDOWN_LIMIT: "Too far below its highest value",
  DAILY_LOSS_LIMIT: "Today's loss limit was reached",
  BELOW_MIN_QUANTITY: "Smaller than Binance's smallest amount",
  BELOW_MIN_NOTIONAL: "Smaller than Binance's smallest order value",
  NO_SIZE: "No money left to size it",
};

export function describeSkip(code: string): string {
  return SKIP_REASONS[code] ?? code;
}

const OLD_FUNDING = 9 * HOUR;

/** The coin whose last 30 days would have left the most after costs, among full histories. */
export function bestCarry(carry: CarryReport) {
  return carry.coins
    .flatMap(({ symbol, periods }) => {
      const month = periods.find(({ days }) => days === 30);
      return month?.complete ? { symbol, month } : [];
    })
    .sort((a, b) => b.month.afterCosts - a.month.afterCosts)[0];
}

function briefCarry(carry: CarryReport, now: number): Briefing {
  const withFunding = carry.coins.filter(({ lastFunding }) => lastFunding !== null);
  if (withFunding.length === 0) {
    return {
      mood: "busy",
      headline: "No funding yet",
      detail: "No funding payment is stored yet. The worker collects them from Binance.",
    };
  }
  if (withFunding.some(({ lastFunding }) => now - Date.parse(lastFunding!.time) > OLD_FUNDING)) {
    return {
      mood: "warning",
      headline: "Funding is old",
      detail: "My newest funding payment is over nine hours old. The worker may be off.",
    };
  }
  const best = bestCarry(carry);
  if (!best) {
    return {
      mood: "busy",
      headline: "Collecting history",
      detail: "I need 30 days of funding payments before I can count a month.",
    };
  }
  const name = coinName(best.symbol);
  if (best.month.afterCosts <= 0) {
    return {
      mood: "good",
      headline: "Costs win",
      detail: `In the last 30 days no coin's funding paid for opening and closing both sides. The best was ${name}, ${formatPercent(best.month.afterCosts * 100, 2)} after costs.`,
    };
  }
  return {
    mood: "good",
    headline: `${name} ${formatPercent(best.month.afterCosts * 100, 2)} in 30 days`,
    detail: `Holding ${name} in Spot and selling the same amount in Futures would have collected ${formatPercent(best.month.funding * 100, 2)} of funding in the last 30 days, ${formatPercent(best.month.afterCosts * 100, 2)} on all the money after costs. That is the past, not a promise.`,
  };
}

function briefLina(lina: LinaStatus): Briefing {
  if (lina.exposure === null) {
    return {
      mood: "warning",
      headline: "Records not set up",
      detail: "The tables that record what you were shown are not in the database yet. Back it up, then apply the new migration.",
    };
  }
  const h1 = lina.h1.clean ? `H1 runs ${lina.h1.start} to ${lina.h1.end}, and no study has read it` : "H1 is not clean";
  if (lina.campaigns.length === 0) {
    return {
      mood: "good",
      headline: "No campaign yet",
      detail: `My rules are fixed and ${h1}. I count ${lina.trials.counted} trials so far. My first campaign starts only after you approve its file.`,
    };
  }
  const overdrawn = lina.campaigns.find(({ budget }) => budget.overdrawn);
  if (overdrawn) {
    return {
      mood: "warning",
      headline: "Over budget",
      detail: `${overdrawn.id} ran past its limits, so it starts nothing new until you decide. Rhea's room shows its budget.`,
    };
  }
  const leads = lina.campaigns.reduce((sum, { leads: list }) => sum + list.length, 0);
  const ideas = lina.campaigns.reduce((sum, { budget }) => sum + budget.trials.used, 0);
  const waiting = lina.rounds.filter(({ state }) => state === "WAITING_FOR_SLICE");
  const rounds = waiting.length
    ? ` ${waiting.map(({ id, holdout, slice }) => `Round ${id} waits for ${holdout} slice ${slice}`).join("; ")}, and only it can confirm anything.`
    : " No round is waiting.";
  return {
    mood: waiting.length ? "busy" : "good",
    headline: waiting.length ? "A round waits for its days" : `${leads} lead${leads === 1 ? "" : "s"}, not evidence`,
    detail: `I have tried ${ideas} ideas; ${leads} passed the screen as leads, which are candidates, not evidence.${rounds} I count ${lina.trials.counted + ideas} trials so far, and ${h1}.`,
  };
}

/** How much of its tightest limit an account has used, from 0 to 1 and beyond. */
export function riskUsage(account: PaperAccount): number {
  const { risk } = account;
  return Math.max(
    (risk.dailyLossPercent ?? 0) / risk.dailyLossLimitPercent,
    (risk.currentDrawdownPercent ?? 0) / risk.maxDrawdownLimitPercent,
  );
}

function briefRisk(accounts: PaperAccount[]): Briefing {
  const locked = accounts.filter((account) => account.risk.maxDrawdownLocked).length;
  if (locked > 0) {
    return {
      mood: "alert",
      headline: `${plural(locked, "account")} locked`,
      detail: `I stopped ${plural(locked, "account")} for losing too much. Review before you unlock.`,
    };
  }
  const near = accounts.filter((account) => riskUsage(account) >= NEAR_LIMIT);
  if (near.length > 0) {
    return {
      mood: "warning",
      headline: "Close to a limit",
      detail: `${near[0].name} has used ${Math.round(riskUsage(near[0]) * 100)}% of a loss limit.`,
    };
  }
  return {
    mood: "good",
    headline: accounts.length > 0 ? "Within limits" : "Nothing at risk",
    detail:
      accounts.length > 0
        ? "Every account is inside its loss limits."
        : "There are no accounts to watch yet.",
  };
}

export function sumAccounts(accounts: PaperAccount[]) {
  const initial = accounts.reduce((sum, account) => sum + account.initialCapital, 0);
  const equity = accounts.reduce((sum, account) => sum + account.equity, 0);
  return {
    initial,
    equity,
    profit: equity - initial,
    profitPercent: initial > 0 ? ((equity - initial) / initial) * 100 : 0,
  };
}

function briefFinance(accounts: PaperAccount[]): Briefing {
  if (accounts.length === 0) {
    return {
      mood: "good",
      headline: "Empty books",
      detail: "There are no accounts to count yet.",
    };
  }
  const total = sumAccounts(accounts);
  return {
    mood: "good",
    headline: `${formatPercent(total.profitPercent)} overall`,
    detail: `The practice accounts hold ${formatMoney(total.equity)}, ${formatPercent(total.profitPercent)} since they opened.`,
  };
}

/** The worker stores a Spot 1m candle every minute, so a late one means it stopped. */
export function isWorkerRunning(data: DataStatus): boolean {
  return data.series.some((series) => series.interval === "1m" && series.upToDate);
}

function briefSystems(facts: OfficeFacts): Briefing {
  if (facts.apiOnline === undefined) {
    return LOADING;
  }
  if (!facts.apiOnline) {
    return {
      mood: "alert",
      headline: "API is down",
      detail: "The API isn't answering, so nobody can read their records. Start it again.",
    };
  }
  if (facts.data && !isWorkerRunning(facts.data)) {
    return {
      mood: "warning",
      headline: "Worker stopped",
      detail: "The API works, but no new candles are arriving. Check the worker.",
    };
  }
  return facts.data
    ? {
        mood: "good",
        headline: "All running",
        detail: "The API answers and the worker is bringing in new candles.",
      }
    : {
        mood: "busy",
        headline: "API is up",
        detail: "The API answers. I'm still checking on the worker.",
      };
}

function when<T>(value: T | null | undefined, brief: (value: T) => Briefing): Briefing {
  if (value === undefined) {
    return LOADING;
  }
  return value === null ? FAILED : brief(value);
}

export function briefTeam(facts: OfficeFacts): Record<TeamMemberId, Briefing> {
  return {
    data: when(facts.data, briefData),
    news: when(facts.news, (news) => briefNews(news, facts.now)),
    markets: when(facts.market, (market) => briefMarket(market, facts.news, facts.now)),
    research: when(facts.backtests, briefResearch),
    trading: when(facts.accounts, (accounts) => briefTrading(accounts, "spot")),
    futures: when(facts.accounts, (accounts) => briefTrading(accounts, "usdm")),
    arbitrage: when(facts.carry, (carry) => briefCarry(carry, facts.now)),
    behaviour: when(facts.lina, briefLina),
    risk: when(facts.accounts, briefRisk),
    finance: when(facts.accounts, briefFinance),
    systems: briefSystems(facts),
  };
}

export const MOOD_LABELS: Record<Mood, string> = {
  good: "All good",
  busy: "Working",
  warning: "Needs a look",
  alert: "Needs you",
  away: "Away",
};
