export const ISO_ANGLE = Math.PI / 6;
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;
export const WALL_HEIGHT = 40;

export function isoToScreen(x: number, y: number, z = 0): { x: number; y: number } {
  const screenX = (x - y) * Math.cos(ISO_ANGLE);
  const screenY = (x + y) * Math.sin(ISO_ANGLE) - z;
  return { x: screenX, y: screenY };
}

export function screenToIso(screenX: number, screenY: number): { x: number; y: number } {
  const x = (screenX / Math.cos(ISO_ANGLE) + screenY / Math.sin(ISO_ANGLE)) / 2;
  const y = (screenY / Math.sin(ISO_ANGLE) - screenX / Math.cos(ISO_ANGLE)) / 2;
  return { x, y };
}

export function tileToScreen(tx: number, ty: number, tz = 0): { x: number; y: number } {
  return isoToScreen(tx * TILE_WIDTH, ty * TILE_HEIGHT, tz * WALL_HEIGHT);
}

export function createPolygonPath(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ") + " Z";
}

export function createCubePaths(
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  height: number
): { top: { x: number; y: number }[]; left: { x: number; y: number }[]; right: { x: number; y: number }[] } {
  const coords = [
    { x, y, z },
    { x: x + width, y, z },
    { x: x + width, y: y + depth, z },
    { x, y: y + depth, z },
    { x, y, z: z + height },
    { x: x + width, y, z: z + height },
    { x: x + width, y: y + depth, z: z + height },
    { x, y: y + depth, z: z + height },
  ].map((p) => isoToScreen(p.x, p.y, p.z));

  return {
    top: [coords[4], coords[5], coords[6], coords[7]],
    left: [coords[0], coords[3], coords[7], coords[4]],
    right: [coords[1], coords[2], coords[6], coords[5]],
  };
}