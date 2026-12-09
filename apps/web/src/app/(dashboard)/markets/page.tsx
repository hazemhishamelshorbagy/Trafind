"use client";

import { useQuery } from "@tanstack/react-query";
import { getMarketCandles } from "@/lib/client";
import type { CandleQuery } from "@/lib/types";

export default function MarketsPage() {
  const query: CandleQuery = { symbol: "SOLUSDT", interval: "1h", limit: 50 };
  const { data: candles, isPending, isError } = useQuery({
    queryKey: ["market-candles", query.symbol, query.interval],
    queryFn: () => getMarketCandles(query),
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
            <span className="eyebrow">MARKETS</span>
            <h1>Market Data</h1>
            <p>Stored market candles and market research data.</p>
          </div>
        </header>
        {isPending && <p>Loading market data...</p>}
        {isError && <p>Market data could not be loaded.</p>}
        {candles && candles.length === 0 && <p>No market data available.</p>}
        {candles && candles.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Open Time</th>
                <th>Open</th>
                <th>High</th>
                <th>Low</th>
                <th>Close</th>
                <th>Volume</th>
              </tr>
            </thead>
            <tbody>
              {candles.map((c) => (
                <tr key={c.openTime}>
                  <td>{new Date(c.openTime).toLocaleString()}</td>
                  <td>{c.open.toLocaleString()}</td>
                  <td>{c.high.toLocaleString()}</td>
                  <td>{c.low.toLocaleString()}</td>
                  <td>{c.close.toLocaleString()}</td>
                  <td>{c.volume.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}