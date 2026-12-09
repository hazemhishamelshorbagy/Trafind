"use client";

import { useDataStatus } from "@/hooks/use-office";
import { formatDate, formatDateTime } from "@/lib/format";
import { coinName, EXPECTED_SERIES } from "@/lib/team";
import type { CandleSeriesStatus } from "@/lib/types";
import { Loaded, Panel, Table } from "./parts";

function SeriesCell({ series }: { series: CandleSeriesStatus | undefined }) {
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
          <p>Checked {formatDateTime(data.checkedAt)}.</p>
        </>
      )}
    </Loaded>
  );
}
