"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDataStatus } from "@/hooks/use-office";
import { paperAccountsQueryKey, usePaperAccounts } from "@/hooks/use-paper-accounts";
import { describeGap, explainCheck } from "@/lib/account-check";
import { createPaperAccount, DashboardApiError, updatePaperAccountStatus } from "@/lib/client";
import { formatLocalTime, formatMoney, formatMoneyChange, formatPercent, formatPrice, formatQuantity } from "@/lib/format";
import { coinName } from "@/lib/team";
import type { PaperAccount } from "@/lib/types";
import { ForwardTestPanel } from "./forward-test-panel";
import { Choice, Figures, Loaded, Panel } from "./parts";
import { RecentTrades } from "./recent-trades";

const PULLBACK = { strategyName: "EMA Trend Pullback", interval: "1h" } as const;
/** The only strategy that passed docs/strategy-research.md, on these candles. */
const TREND = { strategyName: "EMA cross 20/100", interval: "4h" } as const;

function NewAccountForm({ symbols, market }: { symbols: string[]; market: "spot" | "usdm" }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState(symbols[0]);
  const marketType = market;
  const [futuresPlan, setFuturesPlan] = useState<"trend" | "pullback">("trend");
  const plan = marketType === "usdm" && futuresPlan === "trend" ? TREND : PULLBACK;
  const [capital, setCapital] = useState("1000");
  const create = useMutation({
    mutationFn: () =>
      createPaperAccount({
        name: name.trim(),
        symbol,
        marketType,
        ...plan,
        initialCapital: Number(capital),
      }),
    onSuccess: () => {
      setName("");
      return queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey });
    },
  });

  return (
    <form
      className="controls"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <label className="field">
        <span>Account name</span>
        <input
          required
          maxLength={60}
          pattern=".*\S.*"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Choice
        label="Coin"
        value={symbol}
        onChange={setSymbol}
        options={symbols.map((value) => ({ value, label: coinName(value) }))}
      />
      {marketType === "usdm" && (
        <Choice
          label="Strategy"
          value={futuresPlan}
          onChange={setFuturesPlan}
          options={[
            { value: "trend", label: "Trend following, rises and falls, 4h" },
            { value: "pullback", label: "Trend pullback, rises only, 1h" },
          ]}
        />
      )}
      <label className="field">
        <span>Practice money (USDT)</span>
        <input
          type="number"
          min="10"
          max="1000000"
          step="any"
          required
          value={capital}
          onChange={(event) => setCapital(event.target.value)}
        />
      </label>
      <button type="submit" className="button button-main" disabled={create.isPending}>
        {create.isPending ? "Opening…" : "Open account"}
      </button>
      {plan === TREND && (
        <p>It waits for a new trend, so the first trade can take days or weeks.</p>
      )}
      {create.isError && (
        <p role="alert">
          {create.error instanceof DashboardApiError && create.error.status === 409
            ? "An account with this name already exists. Choose another name."
            : create.error.message}
        </p>
      )}
    </form>
  );
}

function LastCheck({ account, now }: { account: PaperAccount; now: number }) {
  const { lastCheck } = account;
  const explanation = explainCheck(account, now);
  if (!lastCheck || account.status !== "active") {
    return null;
  }
  return (
    <>
      <Figures
        items={[
          {
            label: `Last ${account.interval} candle checked`,
            value: formatLocalTime(lastCheck.closedAt),
            note: "When it closed, your time",
          },
          ...(lastCheck.averages
            ? [
                {
                  label: "EMA 20 against EMA 100",
                  value: describeGap(lastCheck.averages),
                  note: `${formatPrice(lastCheck.averages.fast)} and ${formatPrice(lastCheck.averages.slow)}`,
                },
              ]
            : []),
          { label: "Next check", value: formatLocalTime(lastCheck.nextAt), note: "Your time" },
        ]}
      />
      {explanation && <p>{explanation}</p>}
    </>
  );
}

function Account({ account, now }: { account: PaperAccount; now: number }) {
  const queryClient = useQueryClient();
  const { position } = account;
  const coin = coinName(account.symbol);
  const active = account.status === "active";
  const change = useMutation({
    mutationFn: () => updatePaperAccountStatus(account.id, active ? "paused" : "active"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey }),
  });

  return (
    <Panel
      title={account.name}
      note={`${coin} ${account.marketType === "spot" ? "Spot" : "Futures"}, ${account.strategyName}, ${account.interval} candles`}
    >
      <Figures
        items={[
          {
            label: "Worth now",
            value: formatMoney(account.equity),
            note: `${formatPercent((account.equity / account.initialCapital - 1) * 100, 2)} since it opened`,
          },
          position.hasOpenPosition
            ? {
                label: position.direction === "short" ? "Betting on a fall" : "Holding",
                value: `${formatQuantity(position.quantity)} ${coin}`,
                note: [
                  position.entryPrice !== null && `${position.direction === "short" ? "Sold" : "Bought"} at ${formatPrice(position.entryPrice)}`,
                  position.unrealizedPnl !== null && `${formatMoneyChange(position.unrealizedPnl)} so far`,
                ]
                  .filter(Boolean)
                  .join(", "),
              }
            : { label: "Holding", value: "Nothing" },
          ...(account.stopLossPrice === null
            ? []
            : [
                {
                  label: position.direction === "short" ? "Closes if the price rises to" : "Sells if the price falls to",
                  value: formatPrice(account.stopLossPrice),
                },
              ]),
        ]}
      />
      <LastCheck account={account} now={now} />
      <p className="panel-actions">
        <span className={`mood mood-${active ? "good" : "away"}`}>{active ? "Trading" : "Paused"}</span>
        <button type="button" className="button" disabled={change.isPending} onClick={() => change.mutate()}>
          {active ? "Pause" : "Resume"}
        </button>
        {account.risk.maxDrawdownLocked && <span>Rhea locked it after a large loss.</span>}
        {change.isError && <span role="alert">{change.error.message}</span>}
      </p>
    </Panel>
  );
}

/** Theo's and Felix's rooms differ only in which market they show. */
function TradingRoom({ market }: { market: "spot" | "usdm" }) {
  const status = useDataStatus();
  const accounts = usePaperAccounts();
  const label = market === "spot" ? "Spot" : "Futures";

  return (
    <>
      {market === "usdm" && <ForwardTestPanel />}
      <Loaded query={accounts}>
        {(data) => {
          const mine = data.filter((account) => account.marketType === market);
          return mine.length === 0 ? (
            <p className="muted">No {label} practice accounts yet.</p>
          ) : (
            mine.map((account) => <Account key={account.id} account={account} now={accounts.dataUpdatedAt} />)
          );
        }}
      </Loaded>
      <Panel
        title={`Open a ${label} practice account`}
        note={market === "spot" ? "It trades by itself with simulated money." : "It trades by itself with simulated money, 1x, no leverage."}
      >
        <Loaded query={status}>{({ symbols }) => <NewAccountForm symbols={symbols} market={market} />}</Loaded>
      </Panel>
      <RecentTrades market={market} />
    </>
  );
}

export const SpotRoom = () => <TradingRoom market="spot" />;
export const FuturesRoom = () => <TradingRoom market="usdm" />;
