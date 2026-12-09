"use client";

import { usePaperAccounts } from "@/hooks/use-paper-accounts";

export default function RiskManagementPage() {
  const { data: accounts, isPending, isError } = usePaperAccounts();

  const lockedAccounts = accounts?.filter((a) => a.risk.maxDrawdownLocked) ?? [];

  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">RISK MANAGEMENT</span>
            <h1>Risk Overview</h1>
            <p>Account risk metrics, drawdown, limits, and persistent locks.</p>
          </div>
        </header>
        {isPending && <p>Loading risk data...</p>}
        {isError && <p>Risk data could not be loaded.</p>}
        {accounts && accounts.length === 0 && <p>No risk data available.</p>}
        {accounts && accounts.length > 0 && (
          <>
            {lockedAccounts.length > 0 && (
              <section className="risk-alert-panel">
                <h2 className="section-header">Persistent Risk Locks</h2>
                {lockedAccounts.map((a) => (
                  <div key={a.id} className="risk-alert-row">
                    <strong>{a.name}</strong>
                    <span>{a.risk.riskLockReason ?? "Lock reason unavailable"}</span>
                    <span>Risk locked</span>
                  </div>
                ))}
              </section>
            )}
            <section className="risk-section">
              <h2 className="section-header">Account Risk Metrics</h2>
              {accounts.map((a) => (
                <div key={a.id} className="account-card">
                  <span>{a.name} ({a.symbol})</span>
                  <span>Daily Loss: {a.risk.dailyLossPercent?.toLocaleString() ?? "—"}%</span>
                  <span>Drawdown: {a.risk.currentDrawdownPercent?.toLocaleString() ?? "—"}%</span>
                  <span>{a.risk.maxDrawdownLocked ? "LOCKED" : "OK"}</span>
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}