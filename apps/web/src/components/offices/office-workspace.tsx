"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getMarketCandles,
  rearmPaperAccountRiskLock,
} from "@/lib/client";
import type { Candle } from "@/lib/types";
import type { OfficeDirectoryEntry } from "@/data/layout";
import { usePaperAccounts, paperAccountsQueryKey } from "@/hooks/use-paper-accounts";
import RecentTrades from "@/components/dashboard/recent-trades";
import {
  AccountEmptyState,
  AccountQueryFeedback,
  PaperAccountCard,
} from "@/components/dashboard/account-presentation";

function OfficeHeading({ office }: { office: OfficeDirectoryEntry }) {
  return (
    <section className="office-intro">
      <div>
        <span className="eyebrow">
          {office.group.toUpperCase()} / OFFICE {office.code}
        </span>
        <div className="office-title-row">
          <h2>{office.name}</h2>
          <span className={`office-state office-state-${office.status}`}>
            {office.status}
          </span>
        </div>
        <p>{office.responsibility}.</p>
      </div>
      <div className="office-reference">
        <span className="eyebrow">TRAFIND HQ</span>
        <strong>{office.code}</strong>
        <span>Department workspace</span>
      </div>
    </section>
  );
}

function AccountOffice({
  office,
  focus,
}: {
  office: OfficeDirectoryEntry;
  focus: "trading" | "risk" | "finance";
}) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const {
    data: accounts,
    isPending,
    isError,
    isFetching,
    refetch,
  } = usePaperAccounts();

  const rearmMutation = useMutation({
    mutationFn: rearmPaperAccountRiskLock,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: paperAccountsQueryKey });
    },
  });

  async function rearmAccount(accountId: string, accountName: string) {
    const confirmed = window.confirm(
      `Re-arm the max-drawdown lock for ${accountName}? The API will validate the account state and reset its persisted risk baselines.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setActionSuccess(null);
    try {
      await rearmMutation.mutateAsync(accountId);
      setActionSuccess(`Re-arm request completed for ${accountName}.`);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The risk re-arm request could not be completed.",
      );
    }
  }

  return (
    <div className="office-workspace">
      <OfficeHeading office={office} />

      {focus === "trading" && (
        <div className="office-notice">
          <span className="notice-mark">PAPER</span>
          <p>
            This floor currently presents paper accounts only. Real trading,
            exchange connections, and open-order monitoring are not available.
          </p>
        </div>
      )}
      {focus === "risk" && (
        <div className="office-notice">
          <span className="notice-mark">SOURCE</span>
          <p>
            Risk figures and lock state are supplied by the account API. Values
            reflect persisted processing state; no client-side risk thresholds
            are calculated.
          </p>
        </div>
      )}
      {focus === "finance" && (
        <div className="office-notice">
          <span className="notice-mark">DATA SCOPE</span>
          <p>
            Account-level balances and PnL are available. Equity history is not
            exposed through the current dashboard API.
          </p>
        </div>
      )}

      <AccountQueryFeedback
        pending={isPending}
        error={isError}
        hasData={accounts !== undefined}
        onRetry={() => void refetch()}
      />
      {isFetching && !isPending && !isError && (
        <p className="refresh-indicator" role="status">
          Refreshing account records...
        </p>
      )}
      {actionError && (
        <p className="action-feedback action-feedback-error" role="alert">
          {actionError}
        </p>
      )}
      {actionSuccess && (
        <p className="action-feedback" role="status">
          {actionSuccess}
        </p>
      )}

      {accounts?.length === 0 ? (
        <AccountEmptyState />
      ) : (
        <div className="account-card-list">
          {accounts?.map((account) => (
            <PaperAccountCard
              key={account.id}
              account={account}
              focus={focus}
            >
              {focus === "risk" && account.risk.maxDrawdownLocked && (
                <div className="risk-action">
                  <div>
                    <strong>
                      {account.risk.riskLockReason === "MAX_DRAWDOWN_LIMIT"
                        ? "Maximum drawdown lock"
                        : "Persistent risk lock"}
                    </strong>
                    <span>
                      {account.position.hasOpenPosition
                        ? "The account must be flat before the API can re-arm it."
                        : "Re-arming is an explicit action and will be validated by the API."}
                    </span>
                  </div>
                  <button
                    className="action-button"
                    type="button"
                    disabled={
                      account.position.hasOpenPosition || rearmMutation.isPending
                    }
                    onClick={() =>
                      void rearmAccount(account.id, account.name)
                    }
                  >
                    {rearmMutation.isPending ? "Submitting..." : "Re-arm lock"}
                  </button>
                </div>
              )}
            </PaperAccountCard>
          ))}
        </div>
      )}

      {focus === "trading" && <RecentTrades />}
      {focus === "finance" && <RecentTrades />}
    </div>
  );
}

function formatCandleTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : `${date.toISOString().replace("T", " ").replace("Z", " UTC")}`;
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(value);
}

function MarketAnalysisOffice({ office }: { office: OfficeDirectoryEntry }) {
  const {
    data: candles,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["market-candles", "SOLUSDT", "spot", "1h", 24],
    queryFn: () =>
      getMarketCandles({
        symbol: "SOLUSDT",
        marketType: "spot",
        interval: "1h",
        limit: 24,
      }),
  });

  const orderedCandles = candles
    ? [...candles].sort((left, right) =>
        left.openTime.localeCompare(right.openTime),
      )
    : [];
  const latestCandle = orderedCandles.at(-1);
  const displayedCandles = orderedCandles.slice(-8).reverse();

  return (
    <div className="office-workspace">
      <OfficeHeading office={office} />
      <div className="office-notice">
        <span className="notice-mark">LIMITED</span>
        <p>
          This office reads stored 1-hour Spot candles. Candle prices are
          historical records, not live quotes. Feed health and worker status
          are not exposed by the current API.
        </p>
      </div>

      {isPending ? (
        <div className="state-panel" role="status">
          <h3>Loading stored candles</h3>
          <p>Requesting market records from the existing candle endpoint.</p>
        </div>
      ) : isError && !candles ? (
        <div className="state-panel state-panel-error" role="alert">
          <h3>Market records unavailable</h3>
          <p>The candle request could not be completed.</p>
          <button
            className="text-button"
            type="button"
            onClick={() => void refetch()}
          >
            Retry request
          </button>
        </div>
      ) : candles?.length === 0 ? (
        <div className="state-panel">
          <h3>No stored candles</h3>
          <p>The market API returned no candle records for this request.</p>
        </div>
      ) : (
        <>
          {isError && (
            <p className="stale-data-notice" role="status">
              Refresh failed. The candle records below may be cached.
            </p>
          )}
          {isFetching && !isError && (
            <p className="refresh-indicator" role="status">
              Refreshing stored candles...
            </p>
          )}
          {latestCandle && (
            <section className="market-record-panel">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">LATEST RETURNED RECORD</span>
                  <h3>SOLUSDT / Spot / 1h</h3>
                </div>
                <span className="record-time">
                  Candle close {formatCandleTime(latestCandle.closeTime)}
                </span>
              </div>
              <div className="candle-values">
                <div><span>Open</span><strong>{formatPrice(latestCandle.open)}</strong></div>
                <div><span>High</span><strong>{formatPrice(latestCandle.high)}</strong></div>
                <div><span>Low</span><strong>{formatPrice(latestCandle.low)}</strong></div>
                <div><span>Close</span><strong>{formatPrice(latestCandle.close)}</strong></div>
              </div>
            </section>
          )}
          <section className="market-record-panel">
            <div className="section-heading">
              <div>
                <span className="eyebrow">HISTORICAL RECORDS</span>
                <h3>Recent stored candles</h3>
              </div>
              <span className="panel-meta">{candles?.length ?? 0} returned</span>
            </div>
            <div className="activity-table-wrap">
              <table className="activity-table">
                <thead>
                  <tr><th>OPEN TIME (UTC)</th><th>OPEN</th><th>HIGH</th><th>LOW</th><th>CLOSE</th></tr>
                </thead>
                <tbody>
                  {displayedCandles.map((candle: Candle) => (
                    <tr key={candle.openTime}>
                      <td>{formatCandleTime(candle.openTime)}</td>
                      <td>{formatPrice(candle.open)}</td>
                      <td>{formatPrice(candle.high)}</td>
                      <td>{formatPrice(candle.low)}</td>
                      <td>{formatPrice(candle.close)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      <div className="planned-capabilities">
        <span className="eyebrow">NOT YET AVAILABLE</span>
        <p>Candlestick charts, technical indicators, and opportunity analysis.</p>
      </div>
    </div>
  );
}

function PlannedOffice({ office }: { office: OfficeDirectoryEntry }) {
  return (
    <div className="office-workspace">
      <OfficeHeading office={office} />
      <section className="planned-office-panel">
        <span className="planned-icon">{office.code}</span>
        <div>
          <span className="eyebrow">DEPARTMENT NOT OPERATIONAL</span>
          <h3>This office is planned</h3>
          <p>{office.responsibility}.</p>
          <p>
            No operational dashboard integration is available here yet. This
            space does not contain simulated activity or reports.
          </p>
          {office.slug === "research-ai" && (
            <p>
              Future AI capabilities are intended for analysis and research,
              not autonomous trading authority.
            </p>
          )}
          {office.slug === "backtesting" && (
            <p>
              Backtesting dashboard results are not connected through the
              current web BFF.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export default function OfficeWorkspace({
  office,
}: {
  office: OfficeDirectoryEntry;
}) {
  if (office.status === "planned") {
    return <PlannedOffice office={office} />;
  }

  if (office.slug === "market-analysis") {
    return <MarketAnalysisOffice office={office} />;
  }

  if (office.slug === "trading-floor") {
    return <AccountOffice office={office} focus="trading" />;
  }

  if (office.slug === "risk-management") {
    return <AccountOffice office={office} focus="risk" />;
  }

  return <AccountOffice office={office} focus="finance" />;
}
