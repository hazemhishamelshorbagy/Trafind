"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDataStatus } from "@/hooks/use-office";
import { getMarketCandles } from "@/lib/client";
import { formatDateTime, formatPrice } from "@/lib/format";
import { coinName, EXPECTED_SERIES } from "@/lib/team";
import type { CandleInterval } from "@/lib/types";
import { CandleChart } from "../charts/candle-chart";
import { Choice, Loaded, Panel, Table } from "./parts";

const CANDLES = 120;

function MarketChart({ symbols }: { symbols: string[] }) {
  const [symbol, setSymbol] = useState(symbols[0]);
  const [marketType, setMarketType] = useState<"spot" | "usdm">("spot");
  const [wanted, setWanted] = useState<CandleInterval>("1h");
  const intervals = EXPECTED_SERIES.filter((series) => series.marketType === marketType).map(
    (series) => series.interval,
  );
  // Futures has no 1m candles.
  const interval = intervals.includes(wanted) ? wanted : "1h";
  const candles = useQuery({
    queryKey: ["candles", symbol, marketType, interval],
    queryFn: () => getMarketCandles({ symbol, marketType, interval, limit: CANDLES }),
    refetchInterval: 60_000,
  });
  const title = `${coinName(symbol)} ${marketType === "spot" ? "Spot" : "Futures"}, ${interval} candles`;

  return (
    <>
      <div className="controls">
        <Choice
          label="Coin"
          value={symbol}
          onChange={setSymbol}
          options={symbols.map((value) => ({ value, label: coinName(value) }))}
        />
        <Choice
          label="Market"
          value={marketType}
          onChange={setMarketType}
          options={[
            { value: "spot", label: "Spot" },
            { value: "usdm", label: "Futures" },
          ]}
        />
        <Choice
          label="Candle length"
          value={interval}
          onChange={setWanted}
          options={intervals.map((value) => ({ value, label: value }))}
        />
      </div>
      <Panel title={title} note="Prices in USDT. Hollow candles rose, filled candles fell.">
        <Loaded query={candles}>
          {(data) =>
            data.length === 0 ? (
              <p className="muted">No candles are stored for this chart yet. Dex collects them.</p>
            ) : (
              <>
                <CandleChart candles={data} label={title} daily={interval === "1d"} />
                <details>
                  <summary>Show the last 20 candles as a table</summary>
                  <Table columns={["Opened", "Open", "High", "Low", "Close"]}>
                    {data
                      .slice(-20)
                      .reverse()
                      .map((candle) => (
                        <tr key={candle.openTime}>
                          <th scope="row">{formatDateTime(candle.openTime)}</th>
                          <td>{formatPrice(candle.open)}</td>
                          <td>{formatPrice(candle.high)}</td>
                          <td>{formatPrice(candle.low)}</td>
                          <td>{formatPrice(candle.close)}</td>
                        </tr>
                      ))}
                  </Table>
                </details>
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

export function MarketRoom() {
  return <Loaded query={useDataStatus()}>{({ symbols }) => <MarketChart symbols={symbols} />}</Loaded>;
}
