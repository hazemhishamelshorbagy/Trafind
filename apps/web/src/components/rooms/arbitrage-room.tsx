/**
 * What: Cara's room: each coin's funding, what holding Spot against a Futures sale would have
 * kept after costs, and the gap between the two prices.
 * Why: It shows stored facts about the past. It is not a signal, and nothing here trades.
 */
"use client";

import { useCarryReport } from "@/hooks/use-office";
import { formatDateTime, formatPercent } from "@/lib/format";
import { bestCarry, coinName } from "@/lib/team";
import type { CoinCarry } from "@/lib/types";
import { Figures, Loaded, Panel, Table } from "./parts";

const percent = (share: number, digits: number) => formatPercent(share * 100, digits);

function CoinRow({ coin }: { coin: CoinCarry }) {
  const week = coin.periods.find(({ days }) => days === 7);
  const month = coin.periods.find(({ days }) => days === 30);
  return (
    <tr>
      <th scope="row">{coinName(coin.symbol)}</th>
      <td>
        {coin.lastFunding ? (
          <>
            {percent(coin.lastFunding.rate, 4)}
            <span className="muted"> {formatDateTime(coin.lastFunding.time)}</span>
          </>
        ) : (
          "None stored"
        )}
      </td>
      <td>{coin.intervalHours === null ? "Unknown" : `${coin.intervalHours} h`}</td>
      <td>{week ? percent(week.funding, 2) : "None"}</td>
      <td>
        {month ? percent(month.funding, 2) : "None"}
        {month && month.events > 0 && (
          <span className="muted"> {Math.round(month.positiveShare * 100)}% of payments went to sellers</span>
        )}
      </td>
      <td>{month?.complete ? percent(month.afterCosts, 2) : "Under 30 days"}</td>
      <td>{coin.basis ? percent(coin.basis.gap, 3) : "No prices"}</td>
    </tr>
  );
}

export function ArbitrageRoom() {
  return (
    <>
      <Loaded query={useCarryReport()}>
        {(carry) => {
          const best = bestCarry(carry);
          return (
            <Panel
              title="Spot against Futures"
              note="From stored funding payments and hourly prices. It shows what happened, not what will. Nothing here trades."
            >
              <Figures
                items={[
                  {
                    label: "Best last 30 days",
                    value: best ? percent(best.month.afterCosts, 2) : "Not yet",
                    note: best ? `${coinName(best.symbol)}, on all the money, after costs` : "Needs 30 days of funding",
                  },
                  {
                    label: "Cost to open and close",
                    value: "0.50%",
                    note: "of the position: four market orders",
                  },
                ]}
              />
              <Table
                columns={[
                  "Coin",
                  "Last funding payment",
                  "Every",
                  "Funding, 7 days",
                  "Funding, 30 days",
                  "30 days after costs",
                  "Futures above Spot",
                ]}
              >
                {carry.coins.map((coin) => (
                  <CoinRow key={coin.symbol} coin={coin} />
                ))}
              </Table>
            </Panel>
          );
        }}
      </Loaded>
      <Panel title="How the carry works">
        <p>
          Buy a coin in Spot and sell the same amount in Futures. When the price rises or falls, one
          side gains what the other loses, so the price no longer matters.
        </p>
        <p>
          While funding is positive, Futures buyers pay sellers at every funding payment, and the
          Futures side collects it. When funding turns negative, the seller pays instead. Binance sets
          how often it is paid for each coin, and changes it.
        </p>
        <p>
          Opening and closing both sides takes four market orders: Binance&apos;s taker fee (0.10% in
          Spot, 0.05% in Futures) and 0.05% slippage on each, about 0.50% of the position. Practice
          Futures accounts are 1x, so the Futures side needs as much money as the Spot side; &ldquo;after
          costs&rdquo; is on all the money in both markets.
        </p>
        <p className="muted">
          Not counted: the gap between the two prices changing while the trade is open, funding on a
          position whose value moved, and an exchange failing. No study has tested this yet, so nothing
          here is a reason to trade. It would be study 11, with its rules fixed before its first run.
        </p>
      </Panel>
    </>
  );
}
