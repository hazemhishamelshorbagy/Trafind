"use client";

import { useMemo } from "react";
import { useRouter, usePathname } from "next/navigation";
import { usePaperAccounts } from "@/hooks/use-paper-accounts";
import { useRecentPaperTrades } from "@/hooks/use-recent-paper-trades";
import { getHealth } from "@/lib/client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

const NAV_ITEMS = [
  { key: "overview", label: "Overview", href: "/" },
  { key: "markets", label: "Markets", href: "/markets" },
  { key: "swing-trading", label: "Swing Trading", href: "/swing-trading" },
  { key: "arbitrage", label: "Arbitrage", href: "/arbitrage" },
  { key: "backtesting", label: "Backtesting", href: "/backtesting" },
  { key: "portfolio", label: "Portfolio", href: "/portfolio" },
  { key: "trade-history", label: "Trade History", href: "/trade-history" },
  { key: "ai-researcher", label: "AI Researcher", href: "/ai-researcher" },
  { key: "risk-management", label: "Risk Management", href: "/risk-management" },
  { key: "system-monitoring", label: "System Monitoring", href: "/system-monitoring" },
];

function NavItem({ key, label, href }: { key: string; label: string; href: string }) {
  const pathname = usePathname();
  const isActive = pathname === href || (href === "/" && pathname === "/");
  return (
    <Link className={`nav-item${isActive ? " is-active" : ""}`} href={href}>
      {label}
    </Link>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const pathname = usePathname();

  const navClass = (href: string) => (pathname === href || (href === "/" && pathname === "/") ? " is-active" : "");

  const { data: accounts = [], isPending: isLoadingAccounts, isError: errorAccounts } = usePaperAccounts();
  const { data: trades = [], isPending: isLoadingTrades, isError: errorTrades } = useRecentPaperTrades();
  const { data: health, isPending: isLoadingHealth, isError: errorHealth } = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
    staleTime: 60_000,
  });

  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
        <ul className="nav-list">
          {NAV_ITEMS.map((item) => (
            <li key={item.key} className={navClass(item.href)}>
              <Link className="nav-link" href={item.href}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </nav>

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">TRAFIND DASHBOARD</span>
            <h1>Fintech Trading Platform</h1>
            <p>Real-time portfolio intelligence and trading operations</p>
          </div>
          <div className="header-status">
            {health && (
              <span className={`status-dot ${health.success ? "online" : "offline"}`} role="status" aria-label={health.success ? "API reachable" : "API unavailable"}>
                {health.success ? "API reachable" : "API unavailable"}
              </span>
            )}
          </div>
        </header>

        <section className="metrics-row">
          <div className="metric-card">
            <div className="metric-label">Total Equity</div>
            <div className="metric-value">
              {accounts?.reduce((sum, a) => sum + (a.equity ?? 0), 0) >= 0
                ? `${(accounts?.reduce((sum, a) => sum + (a.equity ?? 0), 0) || 0).toLocaleString()} USDT`
                : "—"}
            </div>
          </div>
          <div className="metric-card">
            <div className="metric-label">Realized P&L</div>
            <div className="metric-value">
              {accounts?.reduce((sum, a) => sum + (a.realizedPnl ?? 0), 0) >= 0
                ? `+${(accounts?.reduce((sum, a) => sum + (a.realizedPnl ?? 0), 0) || 0).toLocaleString()} USDT`
                : `${(accounts?.reduce((sum, a) => sum + (a.realizedPnl ?? 0), 0) || 0).toLocaleString()} USDT`}
            </div>
          </div>
          <div className="metric-card">
            <div className="metric-label">Unrealized P&L</div>
            <div className="metric-value">
              {accounts?.reduce((sum, a) => sum + (a.unrealizedPnl ?? 0), 0) !== 0
                ? `${(accounts?.reduce((sum, a) => sum + (a.unrealizedPnl ?? 0), 0) || 0).toLocaleString()} USDT`
                : "—"}
            </div>
          </div>
          <div className="metric-card">
            <div className="metric-label">Active Accounts</div>
            <div className="metric-value">
              {(accounts?.length ?? 0) > 0 ? `${accounts?.length ?? 0}` : "—"}
            </div>
          </div>
        </section>

        <section className="accounts-section" aria-label="Account overview">
          <h2 className="section-header">Paper Accounts</h2>
          <p className="section-subtitle">Per-account values from the last persisted processing cycle</p>
          {isLoadingAccounts && <p>Loading account data...</p>}
          {errorAccounts && <p>Account information could not be loaded.</p>}
          {accounts && accounts.length === 0 ? (
            <p>No paper accounts are available.</p>
          ) : (
            <ul>
              {accounts?.map((account) => (
                <li key={account.id} style={{ marginBottom: "12px", paddingBottom: "12px", borderBottom: "1px solid var(--border)" }}>
                  <span>{account.name} ({account.symbol})</span>
                  <span>Equity: {(account.equity ?? 0).toLocaleString()} USDT</span>
                  <span>Status: {account.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="trades-section" aria-label="Recent trading activity">
          <h2 className="section-header">Recent Trades</h2>
          <p className="section-subtitle">Execution records returned by the Paper Trading API</p>
          {isLoadingTrades && <p>Refreshing trade records...</p>}
          {errorTrades && !trades && <p>Recent trade records could not be loaded.</p>}
          {trades && trades.length > 0 ? (
            <ul>
              {trades.map((trade) => (
                <li key={trade.id} style={{ marginBottom: "8px", paddingBottom: "8px", borderBottom: "1px solid var(--border)" }}>
                  <span>{trade.symbol} — {trade.action}</span>
                  <span>PnL: {trade.realizedPnl?.toLocaleString() || "—"} USDT</span>
                  <span>Time: {new Date(trade.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No recorded trades available.</p>
          )}
        </section>
      </main>
    </div>
  );
}