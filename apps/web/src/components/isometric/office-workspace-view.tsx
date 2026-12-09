"use client";

import { useRouter } from "next/navigation";
import { OfficeDirectoryEntry } from "@/data/layout";

interface OfficeWorkspaceViewProps {
  office: OfficeDirectoryEntry;
  onBackToHQ: () => void;
}

function PrototypeNotice({ title, description, features }: { title: string; description: string; features: string[] }) {
  return (
    <div className="prototype-notice">
      <div className="prototype-badge">
        <span className="badge-dot" />
        <span>PROTOTYPE WORKSPACE</span>
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      <ul>
        {features.map((feature, i) => (
          <li key={i}>{feature}</li>
        ))}
      </ul>
    </div>
  );
}

function OfficeHeader({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  return (
    <header className="office-workspace-header">
      <button className="back-button" onClick={onBack} aria-label="Back to Headquarters">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <span>Headquarters</span>
      </button>
      <div className="office-header-info">
        <span className="eyebrow">{office.group.toUpperCase()} / OFFICE {office.code}</span>
        <h1>{office.name}</h1>
        <span className={`office-state office-state-${office.status}`}>{office.status}</span>
      </div>
      <div className="office-header-reference">
        <span className="eyebrow">TRAFIND HQ</span>
        <strong>{office.code}</strong>
        <span>Department Workspace</span>
      </div>
    </header>
  );
}

function TradingFloorWorkspace({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  return (
    <div className="office-workspace-view">
      <OfficeHeader office={office} onBack={onBack} />
      
      <PrototypeNotice
        title="Trading Floor Workspace"
        description="This is a prototype workspace view. The actual trading floor would display live paper accounts, positions, execution activity, and market data screens."
        features={[
          "Paper account overview with real API data",
          "Live position monitoring and P&L",
          "Execution activity feed",
          "Multi-monitor trading desk layout",
          "Risk limit indicators per account",
        ]}
      />

      <section className="workspace-section">
        <h2>Trading Desks Overview</h2>
        <div className="desk-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <article key={i} className="desk-card">
              <div className="desk-header">
                <span className="desk-number">DESK {String(i + 1).padStart(2, "0")}</span>
                <span className="desk-status active">ACTIVE</span>
              </div>
              <div className="desk-monitors">
                <div className="monitor">Market Data</div>
                <div className="monitor">Order Entry</div>
                <div className="monitor">Positions</div>
              </div>
              <div className="desk-metrics">
                <div className="metric"><span>Open Positions</span><strong>3</strong></div>
                <div className="metric"><span>Daily P&L</span><strong className="positive">+$1,247</strong></div>
                <div className="metric"><span>Risk Utilization</span><strong>34%</strong></div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="workspace-section">
        <h2>Market Display Wall</h2>
        <div className="display-wall">
          <div className="display-panel">
            <span className="panel-label">BTC/USDT</span>
            <div className="panel-value">$67,432.10</div>
            <div className="panel-change positive">+2.34%</div>
          </div>
          <div className="display-panel">
            <span className="panel-label">ETH/USDT</span>
            <div className="panel-value">$3,421.56</div>
            <div className="panel-change positive">+1.87%</div>
          </div>
          <div className="display-panel">
            <span className="panel-label">SOL/USDT</span>
            <div className="panel-value">$142.89</div>
            <div className="panel-change negative">-0.92%</div>
          </div>
          <div className="display-panel">
            <span className="panel-label">PORTFOLIO</span>
            <div className="panel-value">$2.4M</div>
            <div className="panel-change positive">+0.89%</div>
          </div>
        </div>
      </section>
    </div>
  );
}

function RiskManagementWorkspace({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  return (
    <div className="office-workspace-view">
      <OfficeHeader office={office} onBack={onBack} />
      
      <PrototypeNotice
        title="Risk Management Workspace"
        description="This is a prototype workspace view. The actual risk office would display real-time account risk metrics, drawdown monitoring, limit enforcement, and persistent lock management."
        features={[
          "Real-time drawdown monitoring per account",
          "Risk limit configuration and enforcement",
          "Persistent lock state management",
          "Alert dashboard for risk breaches",
          "Historical risk analytics",
        ]}
      />

      <section className="workspace-section">
        <h2>Risk Monitoring Stations</h2>
        <div className="station-grid">
          {["Account Risk", "Portfolio Limits", "Drawdown Locks", "Exposure Limits"].map((station, i) => (
            <article key={station} className="station-card">
              <div className="station-header">
                <span className="station-name">{station}</span>
                <span className={`station-status ${i === 2 ? "alert" : "normal"}`}>
                  {i === 2 ? "⚠ 1 ALERT" : "✓ NORMAL"}
                </span>
              </div>
              <div className="station-metrics">
                {Array.from({ length: 3 }).map((_, j) => (
                  <div key={j} className="station-metric">
                    <span>Account {String(j + 1).padStart(2, "0")}</span>
                    <strong className={i === 2 && j === 1 ? "alert" : ""}>
                      {i === 2 && j === 1 ? "87% DD" : `${20 + j * 15}%`}
                    </strong>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="workspace-section">
        <h2>Lock Management</h2>
        <div className="lock-table">
          <table>
            <thead>
              <tr>
                <th>ACCOUNT</th>
                <th>LOCK TYPE</th>
                <th>REASON</th>
                <th>STATUS</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>PA-001</td>
                <td>MAX_DRAWDOWN</td>
                <td>Limit breached</td>
                <td><span className="status-badge locked">LOCKED</span></td>
                <td><button className="action-btn" disabled>Re-arm</button></td>
              </tr>
              <tr>
                <td>PA-003</td>
                <td>MAX_DRAWDOWN</td>
                <td>Approaching limit</td>
                <td><span className="status-badge warning">MONITORING</span></td>
                <td><button className="action-btn">Review</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function MarketAnalysisWorkspace({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  return (
    <div className="office-workspace-view">
      <OfficeHeader office={office} onBack={onBack} />
      
      <PrototypeNotice
        title="Market Analysis Workspace (Limited)"
        description="This office has limited functionality. Only stored historical candles are available via the current API. Live quotes, charts, and indicators are not yet implemented."
        features={[
          "Historical 1-hour candle data (SOLUSDT Spot)",
          "Basic candle table display",
          "Candlestick charts — planned",
          "Technical indicators — planned",
          "Opportunity analysis — planned",
        ]}
      />

      <section className="workspace-section">
        <h2>Available Data</h2>
        <div className="data-panels">
          <div className="data-panel">
            <h3>Stored Candles</h3>
            <p className="panel-desc">24 hours of 1-hour Spot candles for SOLUSDT</p>
            <div className="panel-meta">Source: Candle API endpoint</div>
          </div>
          <div className="data-panel">
            <h3>Market Research</h3>
            <p className="panel-desc">Manual analysis workspace</p>
            <div className="panel-meta">No automated signals yet</div>
          </div>
        </div>
      </section>
    </div>
  );
}

function FinanceWorkspace({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  return (
    <div className="office-workspace-view">
      <OfficeHeader office={office} onBack={onBack} />
      
      <PrototypeNotice
        title="Finance Workspace"
        description="This is a prototype workspace view. The actual finance office would display account equity, balances, P&L, and performance analytics from the paper trading accounts."
        features={[
          "Account equity and balance overview",
          "Realized and unrealized P&L",
          "Performance attribution",
          "Fee and funding cost tracking",
          "Equity curve visualization",
        ]}
      />

      <section className="workspace-section">
        <h2>Portfolio Summary</h2>
        <div className="finance-grid">
          <div className="finance-card">
            <span className="finance-label">Total Equity</span>
            <strong className="finance-value">$2,431,847</strong>
            <span className="finance-change positive">+0.89% (24h)</span>
          </div>
          <div className="finance-card">
            <span className="finance-label">Available Balance</span>
            <strong className="finance-value">$847,231</strong>
            <span className="finance-change">34.8% of equity</span>
          </div>
          <div className="finance-card">
            <span className="finance-label">Unrealized P&L</span>
            <strong className="finance-value positive">+$12,431</strong>
            <span className="finance-change">Open positions</span>
          </div>
          <div className="finance-card">
            <span className="finance-label">Realized P&L (30d)</span>
            <strong className="finance-value positive">+$47,892</strong>
            <span className="finance-change">Win rate: 62%</span>
          </div>
        </div>
      </section>
    </div>
  );
}

function PlannedWorkspace({ office, onBack }: { office: OfficeDirectoryEntry; onBack: () => void }) {
  const descriptions: Record<string, { desc: string; features: string[] }> = {
    "research-ai": {
      desc: "This office is planned for future development. It will serve as the analytical research and strategy evaluation center.",
      features: [
        "Strategy research and backtest analysis",
        "ML model training and evaluation",
        "Factor research workspace",
        "Collaborative research documents",
        "AI-assisted signal generation (advisory only)",
      ],
    },
    "arbitrage": {
      desc: "This office is planned for future development. It will monitor and execute arbitrage opportunities across venues.",
      features: [
        "Cross-exchange opportunity scanning",
        "Execution latency monitoring",
        "Risk-adjusted opportunity scoring",
        "Automated execution pipelines",
        "P&L attribution per strategy",
      ],
    },
    "swing-trading": {
      desc: "This office is planned for future development. It will manage swing trading strategies, signals, and positions.",
      features: [
        "Multi-timeframe signal generation",
        "Position sizing and management",
        "Strategy performance tracking",
        "Risk-adjusted returns analysis",
        "Portfolio-level correlation monitoring",
      ],
    },
    "backtesting": {
      desc: "This office is planned for future development. It will provide historical experiment and strategy comparison capabilities.",
      features: [
        "Historical simulation engine",
        "Walk-forward optimization",
        "Strategy comparison framework",
        "Out-of-sample validation",
        "Parameter sensitivity analysis",
      ],
    },
    "meeting-rooms": {
      desc: "These meeting rooms are planned for future review workflows. No meetings or reports are currently recorded here.",
      features: [
        "Daily Performance Review room",
        "Risk Review room",
        "Strategy Review room",
        "Research Review room",
        "Meeting recording and transcripts",
      ],
    },
  };

  const config = descriptions[office.slug] || { desc: "This department is planned for future development.", features: [] };

  return (
    <div className="office-workspace-view">
      <OfficeHeader office={office} onBack={onBack} />
      
      <PrototypeNotice
        title={`${office.name} Workspace (Planned)`}
        description={config.desc}
        features={config.features}
      />

      <section className="workspace-section planned-section">
        <h2>Planned Capabilities</h2>
        <div className="planned-grid">
          {config.features.map((feature, i) => (
            <div key={i} className="planned-item">
              <span className="planned-number">{String(i + 1).padStart(2, "0")}</span>
              <span>{feature}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function OfficeWorkspaceView({ office, onBackToHQ }: OfficeWorkspaceViewProps) {
  const router = useRouter();

  const handleBack = () => {
    onBackToHQ();
    router.push("/");
  };

  if (office.status === "planned") {
    return <PlannedWorkspace office={office} onBack={handleBack} />;
  }

  switch (office.slug) {
    case "trading-floor":
      return <TradingFloorWorkspace office={office} onBack={handleBack} />;
    case "risk-management":
      return <RiskManagementWorkspace office={office} onBack={handleBack} />;
    case "finance":
      return <FinanceWorkspace office={office} onBack={handleBack} />;
    case "market-analysis":
      return <MarketAnalysisWorkspace office={office} onBack={handleBack} />;
    default:
      return <PlannedWorkspace office={office} onBack={handleBack} />;
  }
}