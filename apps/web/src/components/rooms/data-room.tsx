"use client";

import { useDataStatus } from "@/hooks/use-office";
import { formatDate, formatDateTime } from "@/lib/format";
import { coinName, EXPECTED_SERIES } from "@/lib/team";
import type { CandleSeriesStatus } from "@/lib/types";
import { Loaded, Panel, Table } from "./parts";

const FUTURES_COLUMNS = [
  { kind: "mark-price", label: "Mark price" },
  { kind: "premium-index", label: "Premium index" },
  { kind: "open-interest", label: "Open interest" },
] as const;

function SeriesCell({
  series,
}: {
  series: Omit<CandleSeriesStatus, "marketType" | "interval"> | undefined;
}) {
  if (!series) {
    return <span className="mood mood-away">None yet</span>;
  }
  const [mood, label] = !series.upToDate
    ? ["warning", "Behind"]
    : series.missingCandles > 0
      ? ["busy", `${series.missingCandles.toLocaleString("en-US")} missing`]
      : ["good", "Complete"];
  return (
    <>
      <span className={`mood mood-${mood}`}>{label}</span>
      <small className="muted">
        {series.candles.toLocaleString("en-US")} since {formatDate(series.firstOpenTime)}
      </small>
    </>
  );
}

export function DataRoom() {
  return (
    <Loaded query={useDataStatus()}>
      {(data) => (
        <>
          {(["spot", "usdm"] as const).map((marketType) => {
            const wanted = EXPECTED_SERIES.filter((series) => series.marketType === marketType);
            return (
              <Panel key={marketType} title={marketType === "spot" ? "Spot candles" : "Futures candles"}>
                <Table columns={["Coin", ...wanted.map(({ interval }) => interval)]}>
                  {data.symbols.map((symbol) => (
                    <tr key={symbol}>
                      <th scope="row">{coinName(symbol)}</th>
                      {wanted.map(({ interval }) => (
                        <td key={interval}>
                          <SeriesCell
                            series={data.series.find(
                              (series) =>
                                series.symbol === symbol &&
                                series.marketType === marketType &&
                                series.interval === interval,
                            )}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </Table>
              </Panel>
            );
          })}
          <Panel
            title="Other Futures data, hourly"
            note="For research only. Binance itself lost a few hours of open interest."
          >
            <Table columns={["Coin", ...FUTURES_COLUMNS.map(({ label }) => label)]}>
              {data.symbols.map((symbol) => (
                <tr key={symbol}>
                  <th scope="row">{coinName(symbol)}</th>
                  {FUTURES_COLUMNS.map(({ kind }) => (
                    <td key={kind}>
                      <SeriesCell
                        series={data.futuresSeries.find(
                          (series) => series.symbol === symbol && series.kind === kind,
                        )}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
          </Panel>
          <p>Checked {formatDateTime(data.checkedAt)}.</p>
        </>
      )}
    </Loaded>
  );
}
