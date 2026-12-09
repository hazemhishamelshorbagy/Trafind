"use client";

import { useRecentPaperTrades } from "@/hooks/use-recent-paper-trades";

const amountFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatAmount(value: number) {
  return `${amountFormatter.format(value)} USDT`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : `${date.toISOString().replace("T", " ").replace("Z", " UTC")}`;
}

export default function RecentTrades() {
  const {
    data: trades,
    isPending,
    isError,
    isFetching,
  } = useRecentPaperTrades();

  return (
    <section className="activity-panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">RECORDED ACTIVITY</span>
          <h2>Recent paper trades</h2>
          <p>Execution records returned by the Paper Trading API.</p>
        </div>
        {isFetching && !isPending && (
          <span className="refresh-indicator" role="status">Refreshing</span>
        )}
      </div>

      {isPending ? (
        <div className="state-panel" role="status">
          <h3>Loading activity</h3>
          <p>Requesting recent recorded trades.</p>
        </div>
      ) : isError && !trades ? (
        <div className="state-panel state-panel-error" role="alert">
          <h3>Activity unavailable</h3>
          <p>Recent trade records could not be loaded.</p>
        </div>
      ) : trades.length === 0 ? (
        <div className="state-panel">
          <h3>No recorded trades</h3>
          <p>The API has not returned any recent paper-trade records.</p>
        </div>
      ) : (
        <>
          {isError && (
            <p className="stale-data-notice" role="status">
              Refresh failed. These trade records may be cached.
            </p>
          )}
          <div className="activity-table-wrap">
            <table className="activity-table">
              <thead>
                <tr>
                  <th>MARKET</th>
                  <th>ACCOUNT</th>
                  <th>EVENT</th>
                  <th>EXECUTION</th>
                  <th>QUANTITY</th>
                  <th>REALIZED PNL</th>
                  <th>RECORDED AT (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((trade) => (
                  <tr key={trade.id}>
                    <td>{trade.symbol}</td>
                    <td>{trade.accountName}</td>
                    <td>
                      <span className={`trade-event event-${trade.action}`}>
                        {trade.action}
                      </span>
                    </td>
                    <td>{formatAmount(trade.executionPrice)}</td>
                    <td>{amountFormatter.format(trade.quantity)}</td>
                    <td>
                      <span
                        className={
                          trade.realizedPnl > 0
                            ? "value-positive"
                            : trade.realizedPnl < 0
                              ? "value-negative"
                              : undefined
                        }
                      >
                        {formatAmount(trade.realizedPnl)}
                      </span>
                    </td>
                    <td>{formatDate(trade.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
