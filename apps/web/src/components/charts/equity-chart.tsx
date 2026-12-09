"use client";

import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { thinCurve } from "@/lib/thin-curve";
import { TimeChart } from "./time-chart";

export function EquityChart({
  curve,
  initialCapital,
}: {
  curve: { time: string; equity: number }[];
  initialCapital: number;
}) {
  const points = thinCurve(curve);
  const values = points.map(({ equity }) => equity);

  return (
    <TimeChart
      label="Account value during the test"
      count={points.length}
      min={Math.min(initialCapital, ...values)}
      max={Math.max(initialCapital, ...values)}
      formatValue={(value) => value.toLocaleString("en-US", { maximumFractionDigits: 2 })}
      formatTime={(index) => formatDate(points[index].time)}
      markValue={(index) => points[index].equity}
      readout={(index) => (
        <>
          <strong>{formatMoney(points[index].equity)}</strong>{" "}
          {formatPercent((points[index].equity / initialCapital - 1) * 100, 2)}
          <span className="muted"> {formatDate(points[index].time)}</span>
        </>
      )}
    >
      {({ x, y }) => (
        <>
          <line className="chart-baseline" x1={x(0)} x2={x(points.length - 1)} y1={y(initialCapital)} y2={y(initialCapital)} />
          <text className="chart-text" x={x(0) + 4} y={y(initialCapital) - 6}>
            Starting money
          </text>
          <path
            className="chart-line"
            d={points.map(({ equity }, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(equity).toFixed(1)}`).join("")}
          />
        </>
      )}
    </TimeChart>
  );
}
