export type OfficeStatus = "operational" | "limited" | "planned";

export interface OfficeDirectoryEntry {
  slug: string;
  code: string;
  name: string;
  group: string;
  responsibility: string;
  status: OfficeStatus;
}

export const offices: OfficeDirectoryEntry[] = [
  {
    slug: "trading-floor",
    code: "01",
    name: "Trading Floor",
    group: "Trading",
    responsibility: "Paper accounts, positions, and execution activity",
    status: "operational",
  },
  {
    slug: "market-analysis",
    code: "02",
    name: "Market Analysis",
    group: "Trading",
    responsibility: "Stored market candles and market research",
    status: "limited",
  },
  {
    slug: "arbitrage",
    code: "03",
    name: "Arbitrage",
    group: "Trading",
    responsibility: "Opportunity evaluation and execution monitoring",
    status: "planned",
  },
  {
    slug: "swing-trading",
    code: "04",
    name: "Swing Trading",
    group: "Trading",
    responsibility: "Strategy signals, positions, and performance",
    status: "planned",
  },
  {
    slug: "risk-management",
    code: "05",
    name: "Risk Management",
    group: "Control",
    responsibility: "Account risk metrics, limits, and persistent locks",
    status: "operational",
  },
  {
    slug: "finance",
    code: "06",
    name: "Finance",
    group: "Control",
    responsibility: "Account equity, balances, and PnL",
    status: "operational",
  },
  {
    slug: "research-ai",
    code: "07",
    name: "Research & AI",
    group: "Research",
    responsibility: "Analytical research and strategy evaluation",
    status: "planned",
  },
  {
    slug: "backtesting",
    code: "08",
    name: "Backtesting Room",
    group: "Research",
    responsibility: "Historical experiments and strategy comparisons",
    status: "planned",
  },
];

export const officeGroups = ["Trading", "Control", "Research"].map((group) => ({
  name: group,
  offices: offices.filter((office) => office.group === group),
}));

export const meetingRooms = [
  {
    name: "Daily Performance Review",
    purpose: "Review verified account and performance information.",
  },
  {
    name: "Risk Review",
    purpose: "Review account limits, drawdown, and persistent locks.",
  },
  {
    name: "Strategy Review",
    purpose: "Evaluate strategy signals and available backtest results.",
  },
  {
    name: "Research Review",
    purpose: "Discuss research findings and analytical experiments.",
  },
];

export function getOffice(slug: string) {
  return offices.find((office) => office.slug === slug);
}
