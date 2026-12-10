"use client";

import { useRecentPaperTrades } from "@/hooks/use-recent-paper-trades";
import { formatDateTime, formatMoney, formatMoneyChange, formatPrice, formatQuantity } from "@/lib/format";
import { coinName } from "@/lib/team";
import { Loaded, Panel, Table } from "./parts";

export function RecentTrades({ market }: { market?: "spot" | "usdm" } = {}) {
  return (
    <Panel title="Trade book" note="The last 10 entries.">
      <Loaded query={useRecentPaperTrades()}>
        {(all) => {
          const trades = (market ? all.filter((trade) => trade.marketType === market) : all).slice(0, 10);
          return trades.length === 0 ? (
            <p className="muted">Nothing has been traded yet.</p>
          ) : (
            <Table columns={["Time", "Account", "Action", "Amount", "Price", "Fee", "Profit"]}>
              {trades.map((trade) => (
                <tr key={trade.id}>
                  <th scope="row">{formatDateTime(trade.candleOpenTime)}</th>
                  <td>{trade.accountName}</td>
                  <td>{trade.action}</td>
                  <td>
                    {formatQuantity(trade.quantity)} {coinName(trade.symbol)}
                  </td>
                  <td>{formatPrice(trade.executionPrice)}</td>
                  <td>{formatMoney(trade.fee)}</td>
                  <td>{formatMoneyChange(trade.realizedPnl)}</td>
                </tr>
              ))}
            </Table>
          );
        }}
      </Loaded>
    </Panel>
  );
}
