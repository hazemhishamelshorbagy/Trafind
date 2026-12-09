"use client";

import { useRecentPaperTrades } from "@/hooks/use-recent-paper-trades";

export default function TradeHistoryPage() {
  const { data: trades, isPending, isError } = useRecentPaperTrades();

  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">TRADE HISTORY</span>
            <h1>Trade History</h1>
            <p>Execution records from the Paper Trading API.</p>
          </div>
        </header>
        {isPending && <p>Loading trade history...</p>}
        {isError && !trades && <p>Trade history could not be loaded.</p>}
        {trades && trades.length === 0 && <p>No recorded trades available.</p>}
        {trades && trades.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Market</th>
                <th>Account</th>
                <th>Event</th>
                <th>Price</th>
                <th>Quantity</th>
                <th>Realized P&L</th>
                <th>Recorded At</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id}>
                  <td>{t.symbol}</td>
                  <td>{t.accountName}</td>
                  <td>{t.action}</td>
                  <td>{t.executionPrice.toLocaleString()} USDT</td>
                  <td>{t.quantity.toLocaleString()}</td>
                  <td>{t.realizedPnl >= 0 ? "+" : ""}{t.realizedPnl.toLocaleString()} USDT</td>
                  <td>{new Date(t.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}