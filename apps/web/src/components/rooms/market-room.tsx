"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMarketReport, useNews } from "@/hooks/use-office";
import { getMarketCandles } from "@/lib/client";
import { formatDateTime, formatPercent, formatPrice } from "@/lib/format";
import { coinName, EVENT_TEXT, EXPECTED_SERIES, newsForCoin, TRUST_TEXT } from "@/lib/team";
import type { CandleInterval, CoinReport, Headline, MarketReport } from "@/lib/types";
import { CandleChart } from "../charts/candle-chart";
import { HeadlineList } from "./headline-list";
import { Choice, Loaded, Panel, Table } from "./parts";

const CANDLES = 120;
const HEADLINES = 8;

const DIRECTIONS: Record<CoinReport["direction"], string> = {
  rising: "↗ Rising",
  falling: "↘ Falling",
  unclear: "→ No clear direction",
};
const MOVEMENTS: Record<CoinReport["movement"], string> = {
  calm: "Calm",
  normal: "Normal",
  volatile: "Volatile",
};

function percent(value: number | null, digits: number): string {
  return value === null ? "No data" : formatPercent(value, digits);
}

function Overview({ coins }: MarketReport) {
  const unusual = coins.flatMap(({ symbol, report }) =>
    (report?.events ?? []).map((event) => ({ symbol, event })),
  );
  const newest = coins.flatMap(({ report }) => (report ? Date.parse(report.asOf) : []));
  return (
    <>
      <Panel title="Unusual right now">
        {unusual.length === 0 ? (
          <p className="muted">Nothing unusual on the coins I can describe.</p>
        ) : (
          <ul>
            {unusual.map(({ symbol, event }) => (
              <li key={symbol + event}>
                <strong>{coinName(symbol)}</strong> {EVENT_TEXT[event]}.
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        title="Every coin"
        note={`This describes the market. It doesn't predict it, and no trade uses it.${
          newest.length > 0 ? ` Prices as of ${formatDateTime(Math.min(...newest))}.` : ""
        }`}
      >
        <Table
          columns={["Coin", "Price", "24 hours", "Direction", "Movement", "Open interest, 24 hours", "Funding", "Futures vs Spot"]}
        >
          {coins.map(({ symbol, report }) => (
            <tr key={symbol}>
              <th scope="row">{coinName(symbol)}</th>
              {report ? (
                <>
                  <td>{formatPrice(report.price)}</td>
                  <td>{formatPercent(report.changePercent)}</td>
                  <td>{DIRECTIONS[report.direction]}</td>
                  <td>{MOVEMENTS[report.movement]}</td>
                  <td>{percent(report.openInterestChangePercent, 1)}</td>
                  <td>{percent(report.fundingPercent, 4)}</td>
                  <td>{percent(report.premiumPercent, 3)}</td>
                </>
              ) : (
                <td colSpan={7} className="muted">
                  Needs 31 days of candles without a gap
                </td>
              )}
            </tr>
          ))}
        </Table>
        <details>
          <summary>What these mean</summary>
          <dl className="terms">
            <dt>Direction</dt>
            <dd>Rising when the price is above its 50-hour average, and that is above the 200-hour one. Falling is the opposite.</dd>
            <dt>Movement</dt>
            <dd>How much the price moved each hour in the last day, compared with the 30 days before.</dd>
            <dt>Open interest</dt>
            <dd>The number of open Futures contracts. It grows when new positions open.</dd>
            <dt>Funding</dt>
            <dd>The latest regular payment between Futures traders. Above zero, buyers pay sellers.</dd>
            <dt>Futures vs Spot</dt>
            <dd>The premium index. Above zero, Futures cost more than Spot.</dd>
          </dl>
        </details>
      </Panel>
    </>
  );
}

function EvidenceGroup({
  title,
  headlines,
  symbol,
  empty,
}: {
  title: string;
  headlines: readonly Headline[];
  symbol: string;
  empty: string;
}) {
  const own = headlines.filter(({ symbols }) => symbols.includes(symbol));
  const market = headlines.filter(({ symbols }) => symbols.length === 0);
  const shown = [...own.slice(0, HEADLINES), ...market.slice(0, HEADLINES / 2)];
  return (
    <>
      <h3 className="evidence-title">{title}</h3>
      {shown.length === 0 ? <p className="muted">{empty}</p> : <HeadlineList headlines={shown} />}
    </>
  );
}

function CoinNews({ symbol }: { symbol: string }) {
  const news = useNews();
  return (
    <Panel
      title={`Nora's headlines for ${coinName(symbol)}`}
      note="News about this coin, then news about the whole market. A headline near a price move didn't necessarily cause it."
    >
      <Loaded query={news}>
        {({ headlines }) => {
          const { strong, unconfirmed, leftOut } = newsForCoin(headlines, symbol);
          return (
            <>
              <EvidenceGroup
                title="Strong evidence"
                headlines={strong}
                symbol={symbol}
                empty="Nothing official, and nothing that several publishers report."
              />
              <EvidenceGroup
                title="Not confirmed"
                headlines={unconfirmed}
                symbol={symbol}
                empty="No other headlines."
              />
              {leftOut > 0 && (
                <p className="muted">
                  I left out {leftOut} marked &quot;{TRUST_TEXT.careful.label}&quot;.{" "}
                  <Link href="/team/news">See them in Nora&apos;s room</Link>
                </p>
              )}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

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
      <CoinNews symbol={symbol} />
    </>
  );
}

export function MarketRoom() {
  return (
    <Loaded query={useMarketReport()}>
      {(report) => (
        <>
          <Overview {...report} />
          <MarketChart symbols={report.coins.map(({ symbol }) => symbol)} />
        </>
      )}
    </Loaded>
  );
}
