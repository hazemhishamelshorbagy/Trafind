"use client";

export default function AIResearcherPage() {
  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">AI RESEARCHER</span>
            <h1>AI Researcher</h1>
            <p>Analytical research and strategy evaluation (Planned).</p>
          </div>
        </header>
        <section className="planned-notice">
          <p>This workspace is planned for future development.</p>
          <ul>
            <li>Strategy research and backtest analysis</li>
            <li>ML model training and evaluation</li>
            <li>Factor research workspace</li>
            <li>AI-assisted signal generation (advisory only)</li>
          </ul>
        </section>
      </main>
    </div>
  );
}