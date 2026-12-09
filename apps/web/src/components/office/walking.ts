/**
 * What: Where the desks are, and how a robot walks from one to another.
 * Why: Robots keep to the aisles, so they never walk through furniture. The
 * walks are decoration and say nothing about the trading system.
 */
import type { TeamMemberId } from "@/lib/team";

export type Spot = readonly [x: number, y: number];

/** Desk centers. The middle of the room is the meeting table. */
export const DESKS: Record<TeamMemberId, { x: number; y: number; turned: boolean }> = {
  systems: { x: 2.7, y: 2.7, turned: false },
  markets: { x: 6.6, y: 2.3, turned: false },
  research: { x: 10.6, y: 2.3, turned: false },
  data: { x: 2.3, y: 6.6, turned: true },
  finance: { x: 2.3, y: 10.6, turned: true },
  trading: { x: 10.6, y: 6.6, turned: false },
  risk: { x: 6.6, y: 10.6, turned: true },
  news: { x: 10.6, y: 10.6, turned: false },
};

/** Two aisles run each way, around the meeting table. */
export const AISLES = [4.6, 8.65] as const;

/** Units per second. */
const SPEED = 1.5;
const VISIT_SECONDS = 4;

/** Who has a reason to talk to whom. */
const COLLEAGUES: Record<TeamMemberId, readonly TeamMemberId[]> = {
  data: ["markets", "systems"],
  news: ["markets", "risk"],
  markets: ["news", "research"],
  research: ["markets", "trading"],
  trading: ["risk", "research"],
  risk: ["trading", "finance"],
  finance: ["risk", "data"],
  systems: ["data", "trading"],
};

const COFFEE: Spot = [1.35, AISLES[1]];
const TABLE_SIDES: readonly Spot[] = [
  [AISLES[0], 6.2],
  [AISLES[1], 6.9],
];

export interface Walk {
  id: TeamMemberId;
  /** From the chair to the place to visit. The way back is the same. */
  route: readonly Spot[];
  seconds: number;
}

export interface WalkerPosition {
  id: TeamMemberId;
  at: Spot;
  /** Units walked so far, which move the legs. */
  walked: number;
  /** Beside the own desk, between the chair and the desk. */
  atDesk: boolean;
  visiting: boolean;
}

function distance([ax, ay]: Spot, [bx, by]: Spot): number {
  return Math.hypot(ax - bx, ay - by);
}

function routeLength(route: readonly Spot[]): number {
  return route.slice(1).reduce((sum, spot, index) => sum + distance(route[index], spot), 0);
}

/** Robots leave their chair sideways, so the desk is never in the way. */
export function chairOf(id: TeamMemberId): Spot {
  const { x, y, turned } = DESKS[id];
  return turned ? [x - 0.4, y] : [x, y - 0.4];
}

/** Where the way from a chair meets each aisle it can reach without crossing a desk. */
function desksAisleSpots(id: TeamMemberId): Spot[] {
  const [x, y] = chairOf(id);
  const own = DESKS[id].turned ? y : x;
  const near = AISLES.filter((aisle) => Math.abs(aisle - own) < 2.6);
  return near.map((aisle): Spot => (DESKS[id].turned ? [x, aisle] : [aisle, y]));
}

/** The shortest way between two places on the aisles. */
function aisleRoute(from: Spot, to: Spot): Spot[] {
  const straight = AISLES.some(
    (aisle) => (from[0] === aisle && to[0] === aisle) || (from[1] === aisle && to[1] === aisle),
  );
  if (straight) {
    return [from, to];
  }
  const crossings = AISLES.flatMap((x) => AISLES.map((y): Spot => [x, y]));
  const onOneAisle = (a: Spot, b: Spot) =>
    AISLES.some((aisle) => (a[0] === aisle && b[0] === aisle) || (a[1] === aisle && b[1] === aisle));
  const routes = crossings.flatMap((first) =>
    crossings.flatMap((second) =>
      crossings.map((third) => [from, first, second, third, to] as const),
    ),
  );
  return [
    ...routes
      .filter((route) => route.slice(1).every((spot, index) => onOneAisle(route[index], spot)))
      .sort((a, b) => routeLength(a) - routeLength(b))[0],
  ];
}

function walkTo(id: TeamMemberId, goals: readonly Spot[]): Walk {
  const route = desksAisleSpots(id)
    .flatMap((exit) => goals.map((goal) => [chairOf(id), ...aisleRoute(exit, goal)]))
    .sort((a, b) => routeLength(a) - routeLength(b))[0];
  return { id, route, seconds: (2 * routeLength(route)) / SPEED + VISIT_SECONDS };
}

/** Every walk a robot can make: to a colleague, to the coffee, or to the table. */
export function possibleWalks(id: TeamMemberId): Walk[] {
  return [
    ...COLLEAGUES[id].map((colleague) => walkTo(id, desksAisleSpots(colleague))),
    walkTo(id, [COFFEE]),
    walkTo(id, TABLE_SIDES),
  ];
}

export function positionAt({ id, route, seconds }: Walk, elapsed: number): WalkerPosition {
  const length = routeLength(route);
  const there = length / SPEED;
  const visiting = elapsed >= there && elapsed <= there + VISIT_SECONDS;
  const walked =
    elapsed <= there ? elapsed * SPEED : visiting ? length : length + (elapsed - there - VISIT_SECONDS) * SPEED;
  let left = elapsed <= seconds / 2 ? Math.min(walked, length) : Math.max(0, 2 * length - walked);

  for (let index = 1; index < route.length; index++) {
    const [from, to] = [route[index - 1], route[index]];
    const step = distance(from, to);
    if (left <= step && step > 0) {
      const share = left / step;
      return {
        id,
        at: [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share],
        walked,
        atDesk: index === 1 && !visiting,
        visiting,
      };
    }
    left -= step;
  }
  return { id, at: route[route.length - 1], walked, atDesk: false, visiting };
}
