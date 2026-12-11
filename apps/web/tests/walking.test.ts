/**
 * What: Tests the ways robots walk through the office.
 * Why: They must go around the furniture and return to their own chair.
 */
import { describe, expect, test } from "vitest";
import { AISLES, chairOf, DESKS, positionAt, possibleWalks, type Spot } from "../src/components/office/walking";
import { TEAM } from "../src/lib/team";

/** The furniture itself, without the rugs around it. */
const OBSTACLES = [
  ...TEAM.map(({ id }) => {
    const { x, y, turned } = DESKS[id];
    return turned
      ? { id, x0: x + 0.1, x1: x + 1.15, y0: y - 1.25, y1: y + 1.2 }
      : { id, x0: x - 1.25, x1: x + 1.2, y0: y + 0.1, y1: y + 1.15 };
  }),
  { id: "coffee", x0: 0, x1: 0.85, y0: 8.1, y1: 9.2 },
];

describe.each(TEAM.map(({ id }) => id))("%s", (id) => {
  const walks = possibleWalks(id);

  test("walks around the furniture, inside the room", () => {
    for (const walk of walks) {
      for (let elapsed = 0; elapsed <= walk.seconds; elapsed += 0.05) {
        const [x, y] = positionAt(walk, elapsed).at;
        expect(Math.min(x, y)).toBeGreaterThan(0.8);
        expect(x).toBeLessThan(16.5);
        expect(y).toBeLessThan(12.5);
        expect(
          OBSTACLES.filter(({ x0, x1, y0, y1 }) => x > x0 && x < x1 && y > y0 && y < y1),
        ).toEqual([]);
      }
    }
  });

  test("moves smoothly, visits, and comes back to the chair", () => {
    for (const walk of walks) {
      let previous: Spot = chairOf(id);
      let visited = false;
      for (let elapsed = 0; elapsed <= walk.seconds; elapsed += 0.05) {
        const { at, visiting, atDesk } = positionAt(walk, elapsed);
        expect(Math.hypot(at[0] - previous[0], at[1] - previous[1])).toBeLessThan(0.1);
        // Away from the desk, robots keep to the aisles.
        if (!atDesk) {
          expect(
            AISLES.x.some((aisle) => Math.abs(at[0] - aisle) < 1e-9) ||
              AISLES.y.some((aisle) => Math.abs(at[1] - aisle) < 1e-9),
          ).toBe(true);
        }
        visited ||= visiting;
        previous = at;
      }
      expect(visited).toBe(true);
      const end = positionAt(walk, walk.seconds).at;
      expect(Math.hypot(end[0] - chairOf(id)[0], end[1] - chairOf(id)[1])).toBeLessThan(1e-6);
    }
  });
});
