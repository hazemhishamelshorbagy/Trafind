"use client";

import { createPolygonPath, createCubePaths, TILE_WIDTH, TILE_HEIGHT, WALL_HEIGHT } from "./iso-math";

interface DeskProps {
  x: number;
  y: number;
  rotation?: 0 | 1 | 2 | 3;
  variant?: "trading" | "standard" | "conference" | "research";
  className?: string;
}

const DESK_CONFIGS: Record<string, { w: number; d: number; h: number; topColor: string; sideColor: string; accentColor: string }> = {
  trading: { w: 48, d: 28, h: 4, topColor: "#1a2d35", sideColor: "#14222a", accentColor: "#2a5a6a" },
  standard: { w: 40, d: 24, h: 4, topColor: "#182a33", sideColor: "#122028", accentColor: "#244a5a" },
  conference: { w: 80, d: 40, h: 4, topColor: "#162830", sideColor: "#101e24", accentColor: "#224450" },
  research: { w: 44, d: 26, h: 4, topColor: "#192b34", sideColor: "#132129", accentColor: "#26505e" },
};

function rotatePoint(x: number, y: number, cx: number, cy: number, rotation: number): { x: number; y: number } {
  const cos = Math.cos(rotation * Math.PI / 2);
  const sin = Math.sin(rotation * Math.PI / 2);
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

function rotateFace(face: { x: number; y: number }[], cx: number, cy: number, rotation: number) {
  return face.map((p) => rotatePoint(p.x, p.y, cx, cy, rotation));
}

export function Desk({ x, y, rotation = 0, variant = "standard", className }: DeskProps) {
  const config = DESK_CONFIGS[variant] || DESK_CONFIGS.standard;
  const { w, d, h, topColor, sideColor, accentColor } = config;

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

  const centerX = (coords[0].x + coords[6].x) / 2;
  const centerY = (coords[0].y + coords[6].y) / 2;

  const topFace = rotateFace([coords[4], coords[5], coords[6], coords[7]], centerX, centerY, rotation);
  const leftFace = rotateFace([coords[0], coords[3], coords[7], coords[4]], centerX, centerY, rotation);
  const rightFace = rotateFace([coords[1], coords[2], coords[6], coords[5]], centerX, centerY, rotation);

  return (
    <g className={className}>
      <path d={createPolygonPath(leftFace)} fill={sideColor} stroke={accentColor} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(rightFace)} fill={sideColor} stroke={accentColor} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(topFace)} fill={topColor} stroke={accentColor} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      
      {variant === "trading" && (
        <g>
          {Array.from({ length: 3 }).map((_, i) => {
            const monitorX = baseX + 6 + i * 14;
            const monitorY = baseY + 4;
            const mCoords = [
              { x: monitorX, y: monitorY, z: h },
              { x: monitorX + 10, y: monitorY, z: h },
              { x: monitorX + 10, y: monitorY + 8, z: h },
              { x: monitorX, y: monitorY + 8, z: h },
              { x: monitorX, y: monitorY, z: h + 10 },
              { x: monitorX + 10, y: monitorY, z: h + 10 },
              { x: monitorX + 10, y: monitorY + 8, z: h + 10 },
              { x: monitorX, y: monitorY + 8, z: h + 10 },
            ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));
            
            const mTop = rotateFace([mCoords[4], mCoords[5], mCoords[6], mCoords[7]], centerX, centerY, rotation);
            const mLeft = rotateFace([mCoords[0], mCoords[3], mCoords[7], mCoords[4]], centerX, centerY, rotation);
            const mRight = rotateFace([mCoords[1], mCoords[2], mCoords[6], mCoords[5]], centerX, centerY, rotation);
            
            return (
              <g key={i}>
                <path d={createPolygonPath(mLeft)} fill="#0a151c" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path d={createPolygonPath(mRight)} fill="#0d1a22" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path d={createPolygonPath(mTop)} fill="#081218" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path 
                  d={createPolygonPath(rotateFace([
                    { x: monitorX + 1, y: monitorY + 1, z: h + 10.1 },
                    { x: monitorX + 9, y: monitorY + 1, z: h + 10.1 },
                    { x: monitorX + 9, y: monitorY + 7, z: h + 10.1 },
                    { x: monitorX + 1, y: monitorY + 7, z: h + 10.1 },
                  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z })), centerX, centerY, rotation))}
                  fill="#051016" 
                />
              </g>
            );
          })}
        </g>
      )}

      {variant === "research" && (
        <g>
          {Array.from({ length: 2 }).map((_, i) => {
            const monitorX = baseX + 8 + i * 16;
            const monitorY = baseY + 4;
            const mCoords = [
              { x: monitorX, y: monitorY, z: h },
              { x: monitorX + 12, y: monitorY, z: h },
              { x: monitorX + 12, y: monitorY + 9, z: h },
              { x: monitorX, y: monitorY + 9, z: h },
              { x: monitorX, y: monitorY, z: h + 12 },
              { x: monitorX + 12, y: monitorY, z: h + 12 },
              { x: monitorX + 12, y: monitorY + 9, z: h + 12 },
              { x: monitorX, y: monitorY + 9, z: h + 12 },
            ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));
            
            const mTop = rotateFace([mCoords[4], mCoords[5], mCoords[6], mCoords[7]], centerX, centerY, rotation);
            const mLeft = rotateFace([mCoords[0], mCoords[3], mCoords[7], mCoords[4]], centerX, centerY, rotation);
            const mRight = rotateFace([mCoords[1], mCoords[2], mCoords[6], mCoords[5]], centerX, centerY, rotation);
            
            return (
              <g key={i}>
                <path d={createPolygonPath(mLeft)} fill="#0a151c" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path d={createPolygonPath(mRight)} fill="#0d1a22" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path d={createPolygonPath(mTop)} fill="#081218" stroke="#1a3a4a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
                <path 
                  d={createPolygonPath(rotateFace([
                    { x: monitorX + 1, y: monitorY + 1, z: h + 12.1 },
                    { x: monitorX + 11, y: monitorY + 1, z: h + 12.1 },
                    { x: monitorX + 11, y: monitorY + 8, z: h + 12.1 },
                    { x: monitorX + 1, y: monitorY + 8, z: h + 12.1 },
                  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z })), centerX, centerY, rotation))}
                  fill="#051016" 
                />
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
}

interface ChairProps {
  x: number;
  y: number;
  rotation?: 0 | 1 | 2 | 3;
  variant?: "task" | "executive" | "visitor";
  className?: string;
}

const CHAIR_CONFIGS: Record<string, { w: number; d: number; h: number; backH: number; color: string }> = {
  task: { w: 16, d: 16, h: 4, backH: 16, color: "#1a2d35" },
  executive: { w: 18, d: 18, h: 4, backH: 20, color: "#1c3038" },
  visitor: { w: 14, d: 14, h: 4, backH: 14, color: "#182a32" },
};

export function Chair({ x, y, rotation = 0, variant = "task", className }: ChairProps) {
  const config = CHAIR_CONFIGS[variant] || CHAIR_CONFIGS.task;
  const { w, d, h, backH, color } = config;

  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;

  const seatCoords = [
    { x: baseX, y: baseY, z: h },
    { x: baseX + w, y: baseY, z: h },
    { x: baseX + w, y: baseY + d, z: h },
    { x: baseX, y: baseY + d, z: h },
    { x: baseX, y: baseY, z: h + 2 },
    { x: baseX + w, y: baseY, z: h + 2 },
    { x: baseX + w, y: baseY + d, z: h + 2 },
    { x: baseX, y: baseY + d, z: h + 2 },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const backCoords = [
    { x: baseX, y: baseY + d, z: h },
    { x: baseX + w, y: baseY + d, z: h },
    { x: baseX + w, y: baseY + d, z: h + backH },
    { x: baseX, y: baseY + d, z: h + backH },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const centerX = (seatCoords[0].x + seatCoords[6].x) / 2;
  const centerY = (seatCoords[0].y + seatCoords[6].y) / 2;

  const seatTop = rotateFace([seatCoords[4], seatCoords[5], seatCoords[6], seatCoords[7]], centerX, centerY, rotation);
  const seatLeft = rotateFace([seatCoords[0], seatCoords[3], seatCoords[7], seatCoords[4]], centerX, centerY, rotation);
  const seatRight = rotateFace([seatCoords[1], seatCoords[2], seatCoords[6], seatCoords[5]], centerX, centerY, rotation);
  const backFace = rotateFace(backCoords, centerX, centerY, rotation);

  return (
    <g className={className}>
      <path d={createPolygonPath(seatLeft)} fill={color} stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(seatRight)} fill={color} stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(seatTop)} fill={color} stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      <path d={createPolygonPath(backFace)} fill={color} stroke="#2a4a5a" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

interface ScreenWallProps {
  x: number;
  y: number;
  width: number;
  height: number;
  variant?: "market" | "risk" | "analysis" | "glass";
  className?: string;
}

const SCREEN_CONFIGS: Record<string, { fill: string; border: string; gridColor: string }> = {
  market: { fill: "#051016", border: "#1a4a5a", gridColor: "#0a2530" },
  risk: { fill: "#08141a", border: "#4a2a2a", gridColor: "#2a1010" },
  analysis: { fill: "#061218", border: "#2a4a2a", gridColor: "#102510" },
  glass: { fill: "rgba(10, 30, 40, 0.4)", border: "#3a7a9a", gridColor: "rgba(50, 120, 150, 0.3)" },
};

export function ScreenWall({ x, y, width, height, variant = "market", className }: ScreenWallProps) {
  const config = SCREEN_CONFIGS[variant] || SCREEN_CONFIGS.market;
  const { fill, border, gridColor } = config;

  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;
  const w = width * TILE_WIDTH;
  const h = height * WALL_HEIGHT;

  const coords = [
    { x: baseX, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: h },
    { x: baseX, y: baseY, z: h },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const face = [coords[0], coords[1], coords[2], coords[3]];

  const gridLines: React.ReactElement[] = [];
  const gridCount = Math.max(1, Math.floor(width / 2));
  for (let i = 1; i < gridCount; i++) {
    const ratio = i / gridCount;
    const x1 = { x: coords[0].x + (coords[1].x - coords[0].x) * ratio, y: coords[0].y + (coords[1].y - coords[0].y) * ratio };
    const x2 = { x: coords[3].x + (coords[2].x - coords[3].x) * ratio, y: coords[3].y + (coords[2].y - coords[3].y) * ratio };
    gridLines.push(
      <line key={i} x1={x1.x} y1={x1.y} x2={x2.x} y2={x2.y} stroke={gridColor} strokeWidth="0.5" vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />
    );
  }

  for (let i = 1; i < Math.max(1, Math.floor(height / 1.5)); i++) {
    const ratio = i / Math.max(1, Math.floor(height / 1.5));
    const y1 = { x: coords[0].x + (coords[3].x - coords[0].x) * ratio, y: coords[0].y + (coords[3].y - coords[0].y) * ratio };
    const y2 = { x: coords[1].x + (coords[2].x - coords[1].x) * ratio, y: coords[1].y + (coords[2].y - coords[1].y) * ratio };
    gridLines.push(
      <line key={`h-${i}`} x1={y1.x} y1={y1.y} x2={y2.x} y2={y2.y} stroke={gridColor} strokeWidth="0.5" vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />
    );
  }

  return (
    <g className={className}>
      <path d={createPolygonPath(face)} fill={fill} stroke={border} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {gridLines}
      {variant === "market" && (
        <g>
          {Array.from({ length: 3 }).map((_, i) => (
            <rect
              key={i}
              x={coords[0].x + 4 + i * (w / 3)}
              y={coords[0].y - 4 + i * 2}
              width={w / 3 - 8}
              height={h * 0.3}
              fill="rgba(20, 80, 100, 0.1)"
              stroke="#1a5a6a"
              strokeWidth="0.5"
            />
          ))}
        </g>
      )}
      {variant === "risk" && (
        <g>
          {Array.from({ length: 4 }).map((_, i) => (
            <circle
              key={i}
              cx={coords[0].x + w * 0.2 + (i % 2) * w * 0.6}
              cy={coords[0].y - h * 0.25 - Math.floor(i / 2) * h * 0.5}
              r={6}
              fill={i % 3 === 0 ? "#df837c" : i % 3 === 1 ? "#d7b36a" : "#80c4a4"}
              fillOpacity={0.3}
            />
          ))}
        </g>
      )}
    </g>
  );
}

interface PartitionProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  variant?: "glass" | "solid" | "half-glass";
  className?: string;
}

export function Partition({ x, y, width, depth, variant = "glass", className }: PartitionProps) {
  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;
  const w = width * TILE_WIDTH;
  const h = depth * WALL_HEIGHT;

  const coords = [
    { x: baseX, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: h },
    { x: baseX, y: baseY, z: h },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const face = [coords[0], coords[1], coords[2], coords[3]];

  const fills: Record<string, string> = {
    glass: "rgba(20, 60, 80, 0.25)",
    solid: "#142835",
    "half-glass": "rgba(20, 60, 80, 0.15)",
  };

  const strokes: Record<string, string> = {
    glass: "#3a7a9a",
    solid: "#2a4a5a",
    "half-glass": "#3a7a9a",
  };

  return (
    <g className={className}>
      <path d={createPolygonPath(face)} fill={fills[variant]} stroke={strokes[variant]} strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {variant !== "solid" && (
        <>
          <line x1={coords[0].x} y1={coords[0].y} x2={coords[1].x} y2={coords[1].y} stroke={strokes[variant]} strokeWidth="0.5" strokeDasharray="8 4" vectorEffect="non-scaling-stroke" />
          <line x1={coords[3].x} y1={coords[3].y} x2={coords[2].x} y2={coords[2].y} stroke={strokes[variant]} strokeWidth="0.5" strokeDasharray="8 4" vectorEffect="non-scaling-stroke" />
        </>
      )}
    </g>
  );
}

interface PlantProps {
  x: number;
  y: number;
  size?: "small" | "medium" | "large";
  className?: string;
}

export function Plant({ x, y, size = "medium", className }: PlantProps) {
  const sizes = { small: 8, medium: 14, large: 22 };
  const r = sizes[size];
  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;
  const screenPos = { x: (baseX - baseY) * Math.cos(Math.PI / 6), y: (baseX + baseY) * Math.sin(Math.PI / 6) - r };

  return (
    <g className={className} transform={`translate(${screenPos.x}, ${screenPos.y})`}>
      <ellipse cx={0} cy={0} rx={r} ry={r * 0.6} fill="#1a3a2a" stroke="#2a5a3a" strokeWidth="0.5" />
      <ellipse cx={-r * 0.3} cy={-r * 0.2} rx={r * 0.5} ry={r * 0.4} fill="#163024" />
      <ellipse cx={r * 0.4} cy={-r * 0.3} rx={r * 0.4} ry={r * 0.35} fill="#183528" />
      <ellipse cx={0} cy={-r * 0.5} rx={r * 0.6} ry={r * 0.45} fill="#1c3a2c" />
    </g>
  );
}

interface RugProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  className?: string;
}

export function Rug({ x, y, width, depth, className }: RugProps) {
  const { top } = createCubePaths(x * TILE_WIDTH, y * TILE_HEIGHT, 0.5, width * TILE_WIDTH, depth * TILE_HEIGHT, 0.5);
  return (
    <path
      className={className}
      d={createPolygonPath(top)}
      fill="#122530"
      stroke="#1e3a4a"
      strokeWidth="0.5"
      strokeDasharray="4 2"
      vectorEffect="non-scaling-stroke"
    />
  );
}