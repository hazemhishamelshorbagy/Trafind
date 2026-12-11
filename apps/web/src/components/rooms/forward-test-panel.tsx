/**
 * What: Felix's forward test 1: each portfolio's week, profit, and the coins it buys and sells.
 * Why: The test runs many accounts at once; one summary per idea is clearer than a card per coin.
 * It only shows stored progress, which never decides (docs/strategy-research.md, forward test 1).
 */
"use client";

import { useForwardTest } from "@/hooks/use-forward-test";
import { formatDate, formatLocalTime, formatMoneyChange, formatPercent } from "@/lib/format";
import { coinName } from "@/lib/team";
import type { ForwardTestPortfolio } from "@/lib/types";
import { Figures, Loaded, Panel } from "./parts";

const IDEAS = {
  WEEKLY_LONG_SHORT: {
    title: "Idea A: buy the strongest, sell the weakest",
    plan: "Each Sunday it ranks 20 coins by their last 3 weeks. Monday it buys the 4 strongest and sells the 4 weakest, 1,000 USDT each, no leverage.",
  },
  NEW_LISTING_SHORT: {
    title: "Idea B: sell new contracts",
    plan: "It sells every new coin contract two days after it lists, 1,000 USDT each, for 90 days. At most 20 at once.",
  },
} as const;

const coins = (symbols: string[]) => symbols.map(coinName).join(", ");

function Portfolio({ portfolio }: { portfolio: ForwardTestPortfolio }) {
  const idea = IDEAS[portfolio.idea];
  const started = portfolio.week > 0;
  const traded = started && portfolio.capital > 0;
  return (
    <section className="forward-test" aria-label={idea.title}>
      <h3>{idea.title}</h3>
      <p className="muted">{idea.plan}</p>
      <Figures
        items={[
          started
            ? { label: portfolio.ended ? "Finished" : "Week", value: portfolio.ended ? "26 of 26" : `${portfolio.week} of 26`, note: `Ends ${formatDate(portfolio.endsAt)}` }
            : { label: "Starts", value: formatDate(portfolio.startsAt), note: `${formatLocalTime(portfolio.startsAt)}, your time` },
          {
            label: "Profit so far",
            value: formatMoneyChange(portfolio.profit),
            note: traded ? `${formatPercent((portfolio.profit / portfolio.capital) * 100, 1)} of ${portfolio.capital.toLocaleString("en-US")} USDT, normal costs` : "Nothing traded yet",
          },
          { label: "Positions now", value: `${portfolio.long.length} bought, ${portfolio.short.length} sold`, note: `${portfolio.accounts} coin accounts` },
        ]}
      />
      {portfolio.long.length > 0 && <p>Bought: {coins(portfolio.long)}</p>}
      {portfolio.short.length > 0 && <p>Sold: {coins(portfolio.short)}</p>}
      {portfolio.waiting.length > 0 && <p>Fills at the next hour&apos;s open: {coins(portfolio.waiting)}</p>}
      {portfolio.skipped.length > 0 && <p>Skipped while 20 were open: {coins(portfolio.skipped)}</p>}
      {portfolio.processedThrough && (
        <p className="muted">Every account has handled the hour that started {formatLocalTime(portfolio.processedThrough)}.</p>
      )}
      {portfolio.status !== "active" && <p role="status">This portfolio is {portfolio.status}: it only manages open positions.</p>}
    </section>
  );
}

export function ForwardTestPanel() {
  const portfolios = useForwardTest();
  return (
    <Panel
      title="Forward test 1"
      note="26 weeks on simulated money that nobody has seen yet. These figures are progress only: the decision uses Binance's archive replayed at double costs when the test ends."
    >
      <Loaded query={portfolios}>
        {(data) =>
          data.length === 0 ? (
            <p className="muted">No forward test has been created.</p>
          ) : (
            data.map((portfolio) => <Portfolio key={portfolio.name} portfolio={portfolio} />)
          )
        }
      </Loaded>
    </Panel>
  );
}
