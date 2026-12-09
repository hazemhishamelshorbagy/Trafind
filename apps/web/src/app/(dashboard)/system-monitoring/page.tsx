"use client";

import { useQuery } from "@tanstack/react-query";
import { getHealth } from "@/lib/client";

export default function SystemMonitoringPage() {
  const { data: health, isPending, isError } = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
    staleTime: 60_000,
  });

  return (
    <div className="trafind-dashboard">
      <nav className="dashboard-nav">
        <div className="nav-brand">TRAFIND</div>
      </nav>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="header-info">
            <span className="eyebrow">SYSTEM MONITORING</span>
            <h1>System Health</h1>
            <p>API health and service availability status.</p>
          </div>
        </header>
        {isPending && <p>Checking system health...</p>}
        {isError && <p>System health check could not be completed.</p>}
        {health && (
          <section className="system-health">
            <h2 className="section-header">API Status</h2>
            <div className="status-card">
              <span className={`status-dot ${health.success ? "online" : "offline"}`} />
              <span>{health.success ? "API reachable" : "API unavailable"}</span>
            </div>
            <p>API health only. Worker and exchange-feed health are not exposed.</p>
          </section>
        )}
      </main>
    </div>
  );
}