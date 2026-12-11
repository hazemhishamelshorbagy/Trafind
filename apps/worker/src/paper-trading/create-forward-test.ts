/**
 * What: Creates Felix's two forward-test portfolios, idea A (weekly long-short) and idea B
 * (selling new contracts), starting on the first Monday 00:00 UTC from now.
 * Why: The test starts only when its live portfolio runs (docs/strategy-research.md). Running it
 * again changes nothing: an existing portfolio keeps its start date.
 * Run: pnpm forward-test
 */
import { createPortfolio, prisma, PortfolioIdea } from "@trafind/database";
import { FORWARD_TEST, getForwardTestEnd, getForwardTestStart } from "@trafind/trading-core";

const startsAt = getForwardTestStart(new Date());
for (const [name, idea] of [
  ["Felix A", PortfolioIdea.WEEKLY_LONG_SHORT],
  ["Felix B", PortfolioIdea.NEW_LISTING_SHORT],
] as const) {
  const portfolio = await createPortfolio({ name, idea, capitalPerCoin: FORWARD_TEST.capitalPerCoin, startsAt });
  const start = portfolio.startsAt!;
  console.log(`${name} (${idea}) starts ${start.toISOString()} and is judged until ${getForwardTestEnd(start).toISOString()}`);
}
await prisma.$disconnect();
