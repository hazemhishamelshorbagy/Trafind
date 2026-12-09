"use client";

import { formatDate, formatDateTime, formatPercent, formatPrice } from "@/lib/format";
import type { Candle } from "@/lib/types";
import { TimeChart } from "./time-chart";

/** Rising candles are hollow and falling ones filled, so color is never alone. */
export function CandleChart({ candles, label, daily }: { candles: Candle[]; label: string; daily: boolean }) {
  const time = (index: number) =>
    daily ? formatDate(candles[index].openTime) : formatDateTime(candles[index].openTime);

  return (
    <TimeChart
      label={label}
      count={candles.length}
      min={Math.min(...candles.map(({ low }) => low))}
      max={Math.max(...candles.map(({ high }) => high))}
      formatValue={formatPrice}
      formatTime={(index) => time(index).replace(" UTC", "")}
      markValue={(index) => candles[index].close}
      readout={(index) => {
        const { open, high, low, close } = candles[index];
        return (
          <>
            <strong>{formatPrice(close)}</strong> {formatPercent((close / open - 1) * 100, 2)}
            <span className="muted">
              {" "}
              {time(index)} · open {formatPrice(open)} · high {formatPrice(high)} · low {formatPrice(low)}
            </span>
          </>
        );
      }}
    >
      {({ x, y, step }) => {
        const width = Math.max(1, Math.min(12, step - 2));
        return candles.map(({ openTime, open, high, low, close }, index) => {
          const top = y(Math.max(open, close));
          const bottom = y(Math.min(open, close));
          const middle = x(index);
          return (
            <g key={openTime} className={close >= open ? "candle-up" : "candle-down"}>
              <path d={`M${middle} ${y(high)}V${top}M${middle} ${bottom}V${y(low)}`} />
              <rect x={middle - width / 2} y={top} width={width} height={Math.max(1, bottom - top)} />
            </g>
          );
        });
      }}
    </TimeChart>
  );
}
