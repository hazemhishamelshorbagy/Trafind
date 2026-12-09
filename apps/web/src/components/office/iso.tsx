/**
 * What: Isometric drawing helpers: projection, boxes, and wall or floor panels.
 * Why: Everything in the office shares one projection and one light direction.
 */

/** Screen pixels per floor unit. */
export const UNIT = 38;

export type Point = readonly [x: number, y: number, z: number];

/** x runs to the lower right, y to the lower left, z up. */
export function project([x, y, z]: Point): [number, number] {
  return [(x - y) * UNIT, ((x + y) * UNIT) / 2 - z * UNIT];
}

export function toPath(points: readonly Point[]): string {
  return `${points
    .map((point, index) => {
      const [sx, sy] = project(point);
      return `${index === 0 ? "M" : "L"}${sx.toFixed(1)} ${sy.toFixed(1)}`;
    })
    .join("")}Z`;
}

/** Mixes a hex color toward black (negative) or white (positive). */
export function shade(hex: string, amount: number): string {
  const target = amount < 0 ? 0 : 255;
  const strength = Math.abs(amount);
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16);
    return Math.round(value + (target - value) * strength);
  });
  return `rgb(${channels.join(" ")})`;
}

export function Box({
  at: [x, y, z],
  size: [w, d, h],
  color,
}: {
  at: Point;
  size: Point;
  color: string;
}) {
  const top = z + h;
  return (
    <g strokeLinejoin="round" strokeWidth="0.6">
      <path
        d={toPath([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, top], [x, y + d, top]])}
        fill={shade(color, -0.1)}
        stroke={shade(color, -0.1)}
      />
      <path
        d={toPath([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, top], [x + w, y, top]])}
        fill={shade(color, -0.26)}
        stroke={shade(color, -0.26)}
      />
      <path
        d={toPath([[x, y, top], [x + w, y, top], [x + w, y + d, top], [x, y + d, top]])}
        fill={color}
        stroke={color}
      />
    </g>
  );
}

/** A flat panel: on the left wall, on the right wall, or on the floor. */
export function Panel({
  plane,
  from: [a0, b0],
  to: [a1, b1],
  offset = 0,
  ...shape
}: {
  plane: "left" | "right" | "floor";
  from: readonly [number, number];
  to: readonly [number, number];
  offset?: number;
} & Omit<React.SVGProps<SVGPathElement>, "from" | "to" | "offset" | "d">) {
  const place = (a: number, b: number): Point =>
    plane === "left" ? [offset, a, b] : plane === "right" ? [a, offset, b] : [a, b, offset];
  return (
    <path d={toPath([place(a0, b0), place(a1, b0), place(a1, b1), place(a0, b1)])} {...shape} />
  );
}
