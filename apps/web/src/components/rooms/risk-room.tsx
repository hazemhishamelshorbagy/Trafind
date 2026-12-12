"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForwardTest } from "@/hooks/use-forward-test";
import { useLina } from "@/hooks/use-office";
import { paperAccountsQueryKey, usePaperAccounts } from "@/hooks/use-paper-accounts";
import { useSkippedOrders } from "@/hooks/use-skipped-orders";
import { pauseAllPaperTrading, rearmPaperAccountRiskLock, updatePortfolioStatus } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import { coinName, describeSkip, NEAR_LIMIT } from "@/lib/team";
import type { ForwardTestPortfolio, PaperAccount } from "@/lib/types";
import { CampaignBudget } from "./lina-room";
import { Loaded, Panel, Table } from "./parts";

function Limit({ label, used, limit }: { label: string; used: number | null; limit: number }) {
  // The API reports a gain as a negative loss.
  const loss = Math.max(0, used ?? 0);
  const share = Math.min(1, loss / limit);
  return (
    <div className="limit">
      <span>{label}</span>
      <strong>{used === null ? "Not known yet" : `${loss.toFixed(2)}% of the ${limit}% limit`}</strong>
      <div className="limit-track" aria-hidden="true">
        <div
          className={share >= 1 ? "limit-full" : share >= NEAR_LIMIT ? "limit-near" : undefined}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}

function AccountRisk({ account }: { account: PaperAccount }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const { risk } = account;
  const unlock = useMutation({
    mutationFn: () => rearmPaperAccountRiskLock(account.id),
    onSuccess: () => {
      setAsking(false);
      return queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey });
    },
  });

  return (
    <Panel title={account.name}>
      <Limit label="Lost today" used={risk.dailyLossPercent} limit={risk.dailyLossLimitPercent} />
      <Limit
        label="Below its highest value"
        used={risk.currentDrawdownPercent}
        limit={risk.maxDrawdownLimitPercent}
      />
      <p className="panel-actions">
        <span className={`mood mood-${risk.maxDrawdownLocked ? "alert" : "good"}`}>
          {risk.maxDrawdownLocked ? "Locked after a large loss" : "Not locked"}
        </span>
        {risk.maxDrawdownLocked && !asking && (
          <button type="button" className="button" onClick={() => setAsking(true)}>
            Unlock…
          </button>
        )}
        {asking && (
          <>
            <span>The account will be allowed to buy again.</span>
            <button
              type="button"
              className="button button-danger"
              disabled={unlock.isPending}
              onClick={() => unlock.mutate()}
            >
              Unlock account
            </button>
            <button type="button" className="button" onClick={() => setAsking(false)}>
              Keep locked
            </button>
          </>
        )}
        {unlock.isError && <span role="alert">{unlock.error.message}</span>}
      </p>
    </Panel>
  );
}

function PauseEverything() {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const pause = useMutation({
    mutationFn: pauseAllPaperTrading,
    onSuccess: () => {
      setAsking(false);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["forward-test"] }),
      ]);
    },
  });

  return (
    <Panel
      title="Stop all trading"
      note="Pauses every practice account and the forward test. Open positions keep their stop-losses."
    >
      <p className="panel-actions">
        {!asking && (
          <button type="button" className="button button-danger" onClick={() => setAsking(true)}>
            Pause everything…
          </button>
        )}
        {asking && (
          <>
            <span>No strategy will open or close a position until you resume it.</span>
            <button
              type="button"
              className="button button-danger"
              disabled={pause.isPending}
              onClick={() => pause.mutate()}
            >
              Pause everything
            </button>
            <button type="button" className="button" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </>
        )}
        {pause.isSuccess && !asking && (
          <span role="status">
            Paused {pause.data.accounts} {pause.data.accounts === 1 ? "account" : "accounts"} and{" "}
            {pause.data.portfolios} {pause.data.portfolios === 1 ? "portfolio" : "portfolios"}.
          </span>
        )}
        {pause.isError && <span role="alert">{pause.error.message}</span>}
      </p>
    </Panel>
  );
}

function PortfolioSwitch({ portfolio }: { portfolio: ForwardTestPortfolio }) {
  const queryClient = useQueryClient();
  const paused = portfolio.status === "paused";
  const change = useMutation({
    mutationFn: () => updatePortfolioStatus(portfolio.id, paused ? "active" : "paused"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["forward-test"] }),
  });
  return (
    <p className="panel-actions">
      <span className={`mood mood-${paused ? "alert" : "good"}`}>
        {portfolio.name}: {paused ? "paused" : "running"}
      </span>
      <button type="button" className="button" disabled={change.isPending} onClick={() => change.mutate()}>
        {paused ? "Resume" : "Pause"}
      </button>
      {change.isError && <span role="alert">{change.error.message}</span>}
    </p>
  );
}

function Portfolios() {
  const query = useForwardTest();
  if (!query.data || query.data.length === 0) {
    return null;
  }
  return (
    <Panel title="Forward test" note="A pause stops new orders; the test's result comes from the archive replay.">
      {query.data.map((portfolio) => (
        <PortfolioSwitch key={portfolio.id} portfolio={portfolio} />
      ))}
    </Panel>
  );
}

function SkippedOrders() {
  return (
    <Panel title="Orders not placed" note="Signals that came due but were not traded, and why.">
      <Loaded query={useSkippedOrders()}>
        {(orders) =>
          orders.length === 0 ? (
            <p className="muted">Every due order has been placed.</p>
          ) : (
            <Table columns={["Time", "Account", "Order", "Why not", "Signal"]}>
              {orders.map((order) => (
                <tr key={order.id}>
                  <th scope="row">{formatDateTime(order.candleOpenTime)}</th>
                  <td>{order.accountName}</td>
                  <td>
                    {order.action === "buy" ? "Buy" : "Sell"} {coinName(order.symbol)}
                  </td>
                  <td>{describeSkip(order.code)}</td>
                  <td>{order.signalReason ?? "—"}</td>
                </tr>
              ))}
            </Table>
          )
        }
      </Loaded>
    </Panel>
  );
}

function AccountLimits() {
  return (
    <Loaded query={usePaperAccounts()}>
      {(accounts) =>
        accounts.length === 0 ? (
          <Panel title="Nothing to watch">
            <p className="muted">Theo (Spot) or Felix (Futures) can open a practice account.</p>
          </Panel>
        ) : (
          accounts.map((account) => <AccountRisk key={account.id} account={account} />)
        )
      }
    </Loaded>
  );
}

/** Lina's research budgets: Rhea watches them, and only the user raises them. */
function ResearchBudgets() {
  return (
    <Loaded query={useLina()}>
      {(lina) => (
        <>
          {lina.campaigns.map((campaign) => (
            <CampaignBudget key={campaign.id} campaign={campaign} />
          ))}
        </>
      )}
    </Loaded>
  );
}

export function RiskRoom() {
  return (
    <>
      <PauseEverything />
      <Portfolios />
      <SkippedOrders />
      <AccountLimits />
      <ResearchBudgets />
    </>
  );
}
