"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBacktests, useDataStatus } from "@/hooks/use-office";
import {
  availablePeriods,
  BACKTEST_INTERVALS,
  backtestRange,
  type BacktestInterval,
} from "@/lib/backtest-range";
import { DashboardApiError, getBacktest, runBacktest } from "@/lib/client";
import { formatDate, formatDateTime, formatMoneyChange, formatPercent, formatPrice } from "@/lib/format";
import { coinName } from "@/lib/team";
import type { BacktestRun } from "@/lib/types";
import { EquityChart } from "../charts/equity-chart";
import { Choice, Figures, Loaded, Panel, Table } from "./parts";

const SHOWN_TRADES = 50;

function explain(error: Error): string {
  return error instanceof DashboardApiError && error.status === 422
    ? "Some candles are missing in that period. Try a shorter one, or ask Dex what is missing."
    : error.message;
}

function TestForm({ symbols, onFinished }: { symbols: string[]; onFinished: (id: string) => void }) {
  const queryClient = useQueryClient();
  const [symbol, setSymbol] = useState(symbols[0]);
  const [interval, setCandleLength] = useState<BacktestInterval>("1h");
  const [wantedDays, setWantedDays] = useState("365");
  const [capital, setCapital] = useState("1000");
  const periods = availablePeriods(interval).map(({ days, label }) => ({ value: String(days), label }));
  const days = periods.some(({ value }) => value === wantedDays)
    ? wantedDays
    : periods[periods.length - 1].value;
  const test = useMutation({
    mutationFn: () =>
      runBacktest({
        symbol,
        interval,
        initialCapital: Number(capital),
        ...backtestRange(Number(days), Date.now()),
      }),
    onSuccess: (run) => {
      queryClient.setQueryData(["backtest", run.id], run);
      void queryClient.invalidateQueries({ queryKey: ["backtests"] });
      onFinished(run.id);
    },
  });

  return (
    <form
      className="controls"
      onSubmit={(event) => {
        event.preventDefault();
        test.mutate();
      }}
    >
      <Choice
        label="Coin"
        value={symbol}
        onChange={setSymbol}
        options={symbols.map((value) => ({ value, label: coinName(value) }))}
      />
      <Choice
        label="Candle length"
        value={interval}
        onChange={setCandleLength}
        options={BACKTEST_INTERVALS.map((value) => ({ value, label: value }))}
      />
      <Choice label="Period" value={days} onChange={setWantedDays} options={periods} />
      <label className="field">
        <span>Starting money (USDT)</span>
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
      <button type="submit" className="button button-main" disabled={test.isPending}>
        {test.isPending ? "Testing…" : "Run test"}
      </button>
      {test.isError && <p role="alert">{explain(test.error)}</p>}
    </form>
  );
}

function TestResult({ run }: { run: BacktestRun }) {
  const { performance, result } = run;
  const lead = performance.totalReturn - result.buyAndHold.totalReturn;
  // From here the risk lock stays on, so the rest of the test is cash.
  const lockedAt =
    result.riskLockedAt ??
    result.trades.find(({ exitReason }) => exitReason === "MAX_DRAWDOWN_LIMIT")?.exitTime;

  return (
    <Panel
      title={`${coinName(run.symbol)} on ${run.interval} candles`}
      note={`${run.strategyName}, Spot, ${formatDate(run.startTime)} to ${formatDate(run.endTimeExclusive)}. Fees and slippage are included.`}
    >
      <Figures
        items={[
          { label: "Strategy", value: formatPercent(performance.totalReturn, 2) },
          {
            label: "Just buying and holding",
            value: formatPercent(result.buyAndHold.totalReturn, 2),
            note: `Strategy did ${Math.abs(lead).toFixed(2)} points ${lead >= 0 ? "better" : "worse"}`,
          },
          { label: "Deepest fall", value: `${performance.maxDrawdown.toFixed(2)}%`, note: "From its highest value" },
          {
            label: "Trades",
            value: String(performance.totalTrades),
            note: performance.totalTrades > 0 ? `${performance.winRate.toFixed(0)}% made money` : undefined,
          },
        ]}
      />
      {lockedAt && (
        <p>
          <span className="mood mood-warning">Stopped early</span> It hit the loss limit on{" "}
          {formatDate(lockedAt)} and held only cash after that. The comparison with holding covers the
          whole period, so don&apos;t read it as the strategy winning.
        </p>
      )}
      <EquityChart curve={result.equityCurve} initialCapital={run.initialCapital} />
      {result.trades.length > 0 && (
        <details>
          <summary>
            {result.trades.length > SHOWN_TRADES
              ? `Show the last ${SHOWN_TRADES} of ${result.trades.length} trades`
              : "Show every trade"}
          </summary>
          <Table columns={["Bought", "Sold", "Buy price", "Sell price", "Profit", "Why it sold"]}>
            {result.trades
              .slice(-SHOWN_TRADES)
              .reverse()
              .map((trade) => (
                <tr key={trade.entryTime}>
                  <th scope="row">{formatDateTime(trade.entryTime)}</th>
                  <td>{formatDateTime(trade.exitTime)}</td>
                  <td>{formatPrice(trade.entryPrice)}</td>
                  <td>{formatPrice(trade.exitPrice)}</td>
                  <td>{formatMoneyChange(trade.pnl)}</td>
                  <td>{trade.exitReason.toLowerCase().replaceAll("_", " ")}</td>
                </tr>
              ))}
          </Table>
        </details>
      )}
    </Panel>
  );
}

function SavedResult({ id }: { id: string }) {
  const run = useQuery({
    queryKey: ["backtest", id],
    queryFn: () => getBacktest(id),
    staleTime: Infinity,
  });
  return <Loaded query={run}>{(data) => <TestResult run={data} />}</Loaded>;
}

export function ResearchRoom() {
  const status = useDataStatus();
  const history = useBacktests();
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = chosen ?? history.data?.[0]?.id;

  return (
    <>
      <Loaded query={status}>{({ symbols }) => <TestForm symbols={symbols} onFinished={setChosen} />}</Loaded>
      {shown && <SavedResult key={shown} id={shown} />}
      <Panel title="Latest tests">
        <Loaded query={history}>
          {(runs) =>
            runs.length === 0 ? (
              <p className="muted">No tests yet.</p>
            ) : (
              <Table columns={["Test", "Period", "Result", "Deepest fall", "Trades"]}>
                {runs.map((run) => (
                  <tr key={run.id} aria-current={run.id === shown ? "true" : undefined}>
                    <th scope="row">
                      <button type="button" className="link-button" onClick={() => setChosen(run.id)}>
                        {coinName(run.symbol)} {run.interval}
                      </button>
                    </th>
                    <td>
                      {formatDate(run.startTime)} to {formatDate(run.endTimeExclusive)}
                    </td>
                    <td>{formatPercent(run.performance.totalReturn, 2)}</td>
                    <td>{run.performance.maxDrawdown.toFixed(2)}%</td>
                    <td>{run.tradeCount}</td>
                  </tr>
                ))}
              </Table>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}
