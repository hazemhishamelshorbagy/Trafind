"use client";

import { usePaperAccounts } from "@/hooks/use-paper-accounts";
import { formatMoney, formatMoneyChange, formatPercent } from "@/lib/format";
import { sumAccounts } from "@/lib/team";
import { Figures, Loaded, Panel, Table } from "./parts";
import { RecentTrades } from "./recent-trades";

export function FinanceRoom() {
  return (
    <>
      <Loaded query={usePaperAccounts()}>
        {(accounts) => {
          const total = sumAccounts(accounts);
          return (
            <Panel
              title="All practice accounts"
              note="Simulated money. Fees, slippage and Futures funding are included."
            >
              <Figures
                items={[
                  { label: "Worth now", value: formatMoney(total.equity) },
                  {
                    label: "Profit or loss",
                    value: formatMoneyChange(total.profit),
                    note: formatPercent(total.profitPercent, 2),
                  },
                  { label: "Put in", value: formatMoney(total.initial) },
                ]}
              />
              {accounts.length > 0 && (
                <Table columns={["Account", "Put in", "Worth now", "From closed trades", "From the open trade"]}>
                  {accounts.map((account) => (
                    <tr key={account.id}>
                      <th scope="row">{account.name}</th>
                      <td>{formatMoney(account.initialCapital)}</td>
                      <td>{formatMoney(account.equity)}</td>
                      <td>{formatMoneyChange(account.realizedPnl)}</td>
                      <td>
                        {account.position.hasOpenPosition && account.unrealizedPnl !== null
                          ? formatMoneyChange(account.unrealizedPnl)
                          : "None open"}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Panel>
          );
        }}
      </Loaded>
      <RecentTrades />
    </>
  );
}
