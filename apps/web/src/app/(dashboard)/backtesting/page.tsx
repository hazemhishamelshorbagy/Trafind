"use client";

export default function BacktestingPage() {
  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">BACKTESTING</span>
            <h1>Backtesting</h1>
            <p>Historical experiments and strategy comparisons (Planned).</p>
          </div>
        </header>
        <section className="planned-notice">
          <p>This workspace is planned for future development.</p>
          <ul>
            <li>Historical simulation engine</li>
            <li>Walk-forward optimization</li>
            <li>Strategy comparison framework</li>
            <li>Out-of-sample validation</li>
          </ul>
        </section>
      </main>
    </div>
  );
}