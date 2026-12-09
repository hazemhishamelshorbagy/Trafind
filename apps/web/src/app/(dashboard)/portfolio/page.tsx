"use client";

import { usePaperAccounts } from "@/hooks/use-paper-accounts";

export default function PortfolioPage() {
  const { data: accounts, isPending, isError } = usePaperAccounts();

  const totalEquity = accounts?.reduce((sum, a) => sum + a.equity, 0) ?? 0;
  const totalRealizedPnl = accounts?.reduce((sum, a) => sum + a.realizedPnl, 0) ?? 0;
  const totalUnrealizedPnl = accounts?.reduce((sum, a) => sum + (a.unrealizedPnl ?? 0), 0) ?? 0;

  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">PORTFOLIO</span>
            <h1>Portfolio Overview</h1>
            <p>Account equity, balances, and P&L from paper trading accounts.</p>
          </div>
        </header>
        {isPending && <p>Loading portfolio data...</p>}
        {isError && <p>Portfolio data could not be loaded.</p>}
        {accounts && accounts.length === 0 && <p>No portfolio data available.</p>}
        {accounts && accounts.length > 0 && (
          <div>
            <section className="metrics-row">
            <div className="metric-card">
              <div className="metric-label">Total Equity</div>
              <div className="metric-value">{totalEquity.toLocaleString()} USDT</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Realized P&L</div>
              <div className="metric-value">{totalRealizedPnl >= 0 ? "+" : ""}{totalRealizedPnl.toLocaleString()} USDT</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Unrealized P&L</div>
              <div className="metric-value">{totalUnrealizedPnl >= 0 ? "+" : ""}{totalUnrealizedPnl.toLocaleString()} USDT</div>
            </div>
          </section>
          <section className="accounts-section">
            <h2 className="section-header">Accounts</h2>
            {accounts.map((account) => (
              <div key={account.id} className="account-card">
                <span>{account.name} ({account.symbol})</span>
                <span>Equity: {account.equity.toLocaleString()} USDT</span>
                <span>Status: {account.status}</span>
              </div>
            ))}
          </section>
          </div>
        )}
      </main>
    </div>
  );
}