"use client";

export default function ArbitragePage() {
  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">ARBITRAGE</span>
            <h1>Arbitrage</h1>
            <p>Opportunity evaluation and execution monitoring (Planned).</p>
          </div>
        </header>
        <section className="planned-notice">
          <p>This workspace is planned for future development.</p>
          <ul>
            <li>Cross-exchange opportunity scanning</li>
            <li>Execution latency monitoring</li>
            <li>Risk-adjusted opportunity scoring</li>
            <li>P&L attribution per strategy</li>
          </ul>
        </section>
      </main>
    </div>
  );
}