/**
 * What: The frame both charts share: axes, grid, crosshair, and readout.
 * Why: Prices and equity are read the same way, with mouse, touch, or arrow keys.
 */
"use client";

import { useCallback, useState } from "react";

const HEIGHT = 340;
const PAD = { top: 12, right: 74, bottom: 26, left: 6 };

export interface ChartScale {
  x: (index: number) => number;
  y: (value: number) => number;
  step: number;
}

/** Measures an element, so charts draw at real pixels and text never stretches. */
function useWidth() {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** About five round values covering the range. */
export function niceTicks(min: number, max: number): number[] {
  const span = max - min;
  if (!(span > 0)) {
    return [min];
  }
  const power = 10 ** Math.floor(Math.log10(span / 5));
  const step = ([1, 2, 5].find((factor) => span / (factor * power) <= 5) ?? 10) * power;
  const ticks: number[] = [];
  for (let index = Math.ceil(min / step); index * step <= max; index++) {
    ticks.push(index * step);
  }
  return ticks;
}

export function TimeChart({
  label,
  count,
  min,
  max,
  formatValue,
  formatTime,
  readout,
  markValue,
  children,
}: {
  label: string;
  count: number;
  min: number;
  max: number;
  formatValue: (value: number) => string;
  formatTime: (index: number) => string;
  readout: (index: number) => React.ReactNode;
  /** The value the crosshair dot sits on. */
  markValue: (index: number) => number;
  children: (scale: ChartScale) => React.ReactNode;
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const margin = (max - min) * 0.05 || Math.abs(max) * 0.01 || 1;
  const low = min - margin;
  const high = max + margin;
  const plotWidth = Math.max(0, width - PAD.left - PAD.right);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const step = plotWidth / count;
  const scale: ChartScale = {
    step,
    x: (index) => PAD.left + (index + 0.5) * step,
    y: (value) => PAD.top + ((high - value) / (high - low)) * plotHeight,
  };
  const clamp = (index: number) => Math.max(0, Math.min(count - 1, index));
  const shown = clamp(active ?? count - 1);
  const timeLabels = Math.max(2, Math.min(6, Math.floor(plotWidth / 130)));

  return (
    <div className="chart">
      <p className="chart-readout">{readout(shown)}</p>
      <div ref={ref}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={label}
            tabIndex={0}
            onPointerMove={(event) => {
              const left = event.currentTarget.getBoundingClientRect().left;
              setActive(clamp(Math.floor((event.clientX - left - PAD.left) / step)));
            }}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                setActive(clamp(shown + (event.key === "ArrowLeft" ? -1 : 1)));
              }
            }}
          >
            {niceTicks(low, high).map((tick) => (
              <g key={tick}>
                <line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={scale.y(tick)} y2={scale.y(tick)} />
                <text className="chart-text" x={width - PAD.right + 8} y={scale.y(tick) + 4}>
                  {formatValue(tick)}
                </text>
              </g>
            ))}
            {Array.from({ length: timeLabels }, (_, slot) => {
              const index = Math.floor(((slot + 0.5) / timeLabels) * count);
              return (
                <text key={slot} className="chart-text" x={scale.x(index)} y={HEIGHT - 6} textAnchor="middle">
                  {formatTime(index)}
                </text>
              );
            })}
            {children(scale)}
            {active !== null && (
              <g pointerEvents="none">
                <line className="chart-crosshair" x1={scale.x(shown)} x2={scale.x(shown)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
                <circle className="chart-dot" cx={scale.x(shown)} cy={scale.y(markValue(shown))} r="4.5" />
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
