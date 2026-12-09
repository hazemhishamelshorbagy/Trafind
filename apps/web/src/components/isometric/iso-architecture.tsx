"use client";

import { createPolygonPath, createCubePaths, TILE_WIDTH, TILE_HEIGHT, WALL_HEIGHT } from "./iso-math";

interface FloorTileProps {
  x: number;
  y: number;
  variant?: "default" | "carpet" | "wood" | "tile" | "raised";
  className?: string;
}

const FLOOR_STYLES: Record<string, { fill: string; pattern?: string }> = {
  default: { fill: "#0f1e2a" },
  carpet: { fill: "#142533" },
  wood: { fill: "#1a2f3a" },
  tile: { fill: "#112230" },
  raised: { fill: "#183040" },
};

export function FloorTile({ x, y, variant = "default", className }: FloorTileProps) {
  const { top } = createCubePaths(
    x * TILE_WIDTH,
    y * TILE_HEIGHT,
    0,
    TILE_WIDTH,
    TILE_HEIGHT,
    1
  );
  const style = FLOOR_STYLES[variant] || FLOOR_STYLES.default;

  return (
    <path
      className={className}
      d={createPolygonPath(top)}
      fill={style.fill}
      stroke="#1e3a4a"
      strokeWidth="0.5"
      vectorEffect="non-scaling-stroke"
    />
  );
}

interface WallProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  height?: number;
  orientation: "x" | "y";
  variant?: "exterior" | "interior" | "glass" | "door";
  className?: string;
  children?: React.ReactNode;
}

const WALL_STYLES: Record<string, { leftFill: string; rightFill: string; stroke: string }> = {
  exterior: { leftFill: "#1a3544", rightFill: "#142835", stroke: "#2a4a5a" },
  interior: { leftFill: "#162d3a", rightFill: "#10202a", stroke: "#22404e" },
  glass: { leftFill: "rgba(20, 60, 80, 0.3)", rightFill: "rgba(15, 45, 60, 0.3)", stroke: "#3a7a9a" },
  door: { leftFill: "#2d4a3a", rightFill: "#223a2a", stroke: "#3a6a4a" },
};

export function Wall({ x, y, width, depth, height = 1, orientation, variant = "exterior", className, children }: WallProps) {
  const w = width * TILE_WIDTH;
  const d = depth * TILE_HEIGHT;
  const h = height * WALL_HEIGHT;

  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;

  let leftFace: { x: number; y: number }[];
  let rightFace: { x: number; y: number }[];
  let topFace: { x: number; y: number }[];

  if (orientation === "x") {
    const coords = [
      { x: baseX, y: baseY, z: 0 },
      { x: baseX + w, y: baseY, z: 0 },
      { x: baseX + w, y: baseY, z: h },
      { x: baseX, y: baseY, z: h },
      { x: baseX, y: baseY + d, z: 0 },
      { x: baseX + w, y: baseY + d, z: 0 },
      { x: baseX + w, y: baseY + d, z: h },
      { x: baseX, y: baseY + d, z: h },
    ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

    leftFace = [coords[0], coords[3], coords[7], coords[4]];
    rightFace = [coords[1], coords[2], coords[6], coords[5]];
    topFace = [coords[4], coords[5], coords[6], coords[7]];
  } else {
    const coords = [
      { x: baseX, y: baseY, z: 0 },
      { x: baseX, y: baseY + d, z: 0 },
      { x: baseX, y: baseY + d, z: h },
      { x: baseX, y: baseY, z: h },
      { x: baseX + w, y: baseY, z: 0 },
      { x: baseX + w, y: baseY + d, z: 0 },
      { x: baseX + w, y: baseY + d, z: h },
      { x: baseX + w, y: baseY, z: h },
    ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

    leftFace = [coords[0], coords[3], coords[7], coords[4]];
    rightFace = [coords[1], coords[2], coords[6], coords[5]];
    topFace = [coords[4], coords[5], coords[6], coords[7]];
  }

  const style = WALL_STYLES[variant] || WALL_STYLES.exterior;

  return (
    <g className={className}>
      <path d={createPolygonPath(leftFace)} fill={style.leftFill} stroke={style.stroke} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(rightFace)} fill={style.rightFill} stroke={style.stroke} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(topFace)} fill={style.leftFill} stroke={style.stroke} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      {children}
    </g>
  );
}

interface BuildingShellProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  height?: number;
  className?: string;
  children?: React.ReactNode;
}

export function BuildingShell({ x, y, width, depth, height = 1, className, children }: BuildingShellProps) {
  const w = width * TILE_WIDTH;
  const d = depth * TILE_HEIGHT;
  const h = height * WALL_HEIGHT;

  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;

  const coords = [
    { x: baseX, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: 0 },
    { x: baseX + w, y: baseY + d, z: 0 },
    { x: baseX, y: baseY + d, z: 0 },
    { x: baseX, y: baseY, z: h },
    { x: baseX + w, y: baseY, z: h },
    { x: baseX + w, y: baseY + d, z: h },
    { x: baseX, y: baseY + d, z: h },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const floor = [coords[0], coords[1], coords[2], coords[3]];
  const leftWall = [coords[0], coords[3], coords[7], coords[4]];
  const rightWall = [coords[1], coords[2], coords[6], coords[5]];
  const backWall = [coords[3], coords[2], coords[6], coords[7]];
  const frontWall = [coords[0], coords[1], coords[5], coords[4]];

  return (
    <g className={className}>
      <path d={createPolygonPath(floor)} fill="#0d1a24" stroke="#1e3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(leftWall)} fill="#142835" stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(rightWall)} fill="#1a3544" stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(backWall)} fill="#10202a" stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(frontWall)} fill="#10202a" stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      {children}
    </g>
  );
}

interface ShadowProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  opacity?: number;
}

export function DropShadow({ x, y, width, depth, opacity = 0.15 }: ShadowProps) {
  const { top } = createCubePaths(x * TILE_WIDTH, y * TILE_HEIGHT, -2, width * TILE_WIDTH, depth * TILE_HEIGHT, 2);
  return (
    <path
      d={createPolygonPath(top)}
      fill="black"
      fillOpacity={opacity}
      filter="blur(4px)"
      style={{ pointerEvents: "none" }}
    />
  );
}