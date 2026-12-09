"use client";

import { useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { FloorTile, Wall, BuildingShell } from "./iso-architecture";
import { Plant } from "./iso-furniture";
import {
  ReceptionOffice,
  TradingFloorOffice,
  RiskManagementOffice,
  MarketAnalysisOffice,
  FinanceOffice,
  ResearchAILab,
  ArbitrageOffice,
  SwingTradingOffice,
  BacktestingRoom,
  MeetingRoomsOffice,
} from "./iso-offices";
import { TILE_WIDTH, TILE_HEIGHT } from "./iso-math";

interface OfficeDefinition {
  id: string;
  name: string;
  code: string;
  slug: string;
  status: "operational" | "limited" | "planned";
  component: React.ComponentType<{
    x: number;
    y: number;
    width: number;
    depth: number;
    onClick: () => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
    tabIndex: number;
  }>;
  x: number;
  y: number;
  width: number;
  depth: number;
}

const offices: OfficeDefinition[] = [
  {
    id: "reception",
    name: "Main Reception",
    code: "HQ",
    slug: "",
    status: "operational",
    component: ReceptionOffice,
    x: 2,
    y: 2,
    width: 6,
    depth: 5,
  },
  {
    id: "trading-floor",
    name: "Trading Floor",
    code: "01",
    slug: "trading-floor",
    status: "operational",
    component: TradingFloorOffice,
    x: 10,
    y: 2,
    width: 8,
    depth: 6,
  },
  {
    id: "market-analysis",
    name: "Market Analysis",
    code: "02",
    slug: "market-analysis",
    status: "limited",
    component: MarketAnalysisOffice,
    x: 20,
    y: 2,
    width: 5,
    depth: 5,
  },
  {
    id: "arbitrage",
    name: "Arbitrage",
    code: "03",
    slug: "arbitrage",
    status: "planned",
    component: ArbitrageOffice,
    x: 20,
    y: 9,
    width: 5,
    depth: 4,
  },
  {
    id: "swing-trading",
    name: "Swing Trading",
    code: "04",
    slug: "swing-trading",
    status: "planned",
    component: SwingTradingOffice,
    x: 20,
    y: 15,
    width: 5,
    depth: 4,
  },
  {
    id: "risk-management",
    name: "Risk Management",
    code: "05",
    slug: "risk-management",
    status: "operational",
    component: RiskManagementOffice,
    x: 10,
    y: 10,
    width: 5,
    depth: 5,
  },
  {
    id: "finance",
    name: "Finance",
    code: "06",
    slug: "finance",
    status: "operational",
    component: FinanceOffice,
    x: 10,
    y: 16,
    width: 5,
    depth: 5,
  },
  {
    id: "research-ai",
    name: "Research & AI",
    code: "07",
    slug: "research-ai",
    status: "planned",
    component: ResearchAILab,
    x: 2,
    y: 10,
    width: 6,
    depth: 5,
  },
  {
    id: "backtesting",
    name: "Backtesting Room",
    code: "08",
    slug: "backtesting",
    status: "planned",
    component: BacktestingRoom,
    x: 2,
    y: 16,
    width: 5,
    depth: 4,
  },
  {
    id: "meeting-rooms",
    name: "Meeting Rooms",
    code: "MR",
    slug: "meeting-rooms",
    status: "planned",
    component: MeetingRoomsOffice,
    x: 18,
    y: 22,
    width: 7,
    depth: 4,
  },
];

const GRID_WIDTH = 28;
const GRID_DEPTH = 28;

function Corridor({ x, y, width, depth, orientation }: { x: number; y: number; width: number; depth: number; orientation: "horizontal" | "vertical" }) {
  return (
    <g>
      {Array.from({ length: width }).map((_, i) =>
        Array.from({ length: depth }).map((_, j) => (
          <FloorTile
            key={`${i}-${j}`}
            x={x + (orientation === "horizontal" ? i : 0)}
            y={y + (orientation === "vertical" ? j : 0)}
            variant="tile"
          />
        ))
      )}
      {orientation === "horizontal" && (
        <>
          <Wall x={x} y={y} width={width} depth={0.1} height={1} orientation="y" variant="interior" />
          <Wall x={x} y={y + depth - 0.1} width={width} depth={0.1} height={1} orientation="y" variant="interior" />
        </>
      )}
      {orientation === "vertical" && (
        <>
          <Wall x={x} y={y} width={0.1} depth={depth} height={1} orientation="x" variant="interior" />
          <Wall x={x + width - 0.1} y={y} width={0.1} depth={depth} height={1} orientation="x" variant="interior" />
        </>
      )}
    </g>
  );
}

function Entrance({ x, y, rotation }: { x: number; y: number; rotation: 0 | 1 | 2 | 3 }) {
  const baseX = x * TILE_WIDTH;
  const baseY = y * TILE_HEIGHT;
  const w = 3 * TILE_WIDTH;
  const d = 1.5 * TILE_HEIGHT;

  const coords = [
    { x: baseX, y: baseY, z: 0 },
    { x: baseX + w, y: baseY, z: 0 },
    { x: baseX + w, y: baseY + d, z: 0 },
    { x: baseX, y: baseY + d, z: 0 },
  ].map((p) => ({ x: (p.x - p.y) * Math.cos(Math.PI / 6), y: (p.x + p.y) * Math.sin(Math.PI / 6) - p.z }));

  const centerX = (coords[0].x + coords[2].x) / 2;
  const centerY = (coords[0].y + coords[2].y) / 2;

  function rotateFace(face: { x: number; y: number }[]) {
    return face.map((p) => {
      const dx = p.x - centerX;
      const dy = p.y - centerY;
      const cos = Math.cos(rotation * Math.PI / 2);
      const sin = Math.sin(rotation * Math.PI / 2);
      return { x: centerX + dx * cos - dy * sin, y: centerY + dx * sin + dy * cos };
    });
  }

  const face = rotateFace([coords[0], coords[1], coords[2], coords[3]]);

  return (
    <g>
      <path
        d={createPolygonPath(face)}
        fill="#0a1820"
        stroke="#2a5a6a"
        strokeWidth="1.5"
        strokeDasharray="8 4"
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={centerX}
        y={centerY + 4}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="8"
        fontWeight="600"
        fill="#4a8a9a"
        letterSpacing="1px"
        fontFamily="Inter, system-ui, sans-serif"
      >
        ENTRANCE
      </text>
    </g>
  );
}

function createPolygonPath(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ") + " Z";
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <g>
      <circle cx={8} cy={8} r={5} fill={color} fillOpacity={0.3} stroke={color} strokeWidth="1.5" />
      <text x={18} y={12} fontSize="10" fill="#a4b4ba" fontFamily="Inter, system-ui, sans-serif">
        {label}
      </text>
    </g>
  );
}

export function HQIsometricView({
  selectedOffice,
  onOfficeSelect,
  onBackToHQ,
  viewMode = "hq",
}: {
  selectedOffice: string | null;
  onOfficeSelect: (slug: string) => void;
  onBackToHQ: () => void;
  viewMode: "hq" | "office";
}) {
  const router = useRouter();
  const [hoveredOffice] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);

  const handleOfficeClick = useCallback(
    (slug: string) => {
      if (slug === "") {
        router.push("/");
      } else if (slug === "meeting-rooms") {
        router.push("/meeting-rooms");
      } else {
        router.push(`/offices/${slug}`);
      }
      onOfficeSelect(slug);
    },
    [router, onOfficeSelect]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, slug: string) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleOfficeClick(slug);
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIndex((i) => (i + 1) % offices.length);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIndex((i) => (i - 1 + offices.length) % offices.length);
      } else if (e.key === "Escape" && viewMode === "office") {
        e.preventDefault();
        onBackToHQ();
      }
    },
    [handleOfficeClick, onBackToHQ, viewMode]
  );

  const viewBox = useMemo(() => {
    const padding = 60;
    const minX = -padding;
    const minY = -padding - 100;
    const maxX = GRID_WIDTH * TILE_WIDTH + padding;
    const maxY = GRID_DEPTH * TILE_HEIGHT + padding;
    return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
  }, []);

  if (viewMode === "office" && selectedOffice) {
    return null;
  }

  return (
    <div className="hq-isometric-container" role="application" aria-label="Trafind Headquarters Isometric View">
      <svg
        className="hq-isometric-svg"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "100%", maxWidth: "none" }}
      >
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="4" dy="8" stdDeviation="4" floodColor="#000" floodOpacity="0.3" />
          </filter>
          <linearGradient id="skyGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#08131d" />
            <stop offset="100%" stopColor="#0b1924" />
          </linearGradient>
        </defs>

        <rect width="100%" height="100%" fill="url(#skyGradient)" />

        <BuildingShell x={0} y={0} width={GRID_WIDTH} depth={GRID_DEPTH} height={1.2} />

        <Corridor x={8} y={0} width={2} depth={GRID_DEPTH} orientation="vertical" />
        <Corridor x={16} y={0} width={2} depth={GRID_DEPTH} orientation="vertical" />
        <Corridor x={0} y={8} width={GRID_WIDTH} depth={2} orientation="horizontal" />
        <Corridor x={0} y={18} width={GRID_WIDTH} depth={2} orientation="horizontal" />

        <Entrance x={0} y={4} rotation={1} />
        <Entrance x={26} y={4} rotation={3} />
        <Entrance x={4} y={0} rotation={2} />
        <Entrance x={4} y={26} rotation={0} />

        {Array.from({ length: 4 }).map((_, i) => (
          <Plant key={`ext-${i}`} x={1 + i * 7} y={1} size="large" />
        ))}
        {Array.from({ length: 4 }).map((_, i) => (
          <Plant key={`ext2-${i}`} x={1 + i * 7} y={25} size="large" />
        ))}

        {offices.map((office, index) => {
          const isHovered = hoveredOffice === office.id;
          const isFocused = focusedIndex === index;
          const isActive = selectedOffice === office.slug || (selectedOffice === null && office.slug === "");
          
          return (
            <g key={office.id}>
              <office.component
                x={office.x}
                y={office.y}
                width={office.width}
                depth={office.depth}
                onClick={() => handleOfficeClick(office.slug)}
                onKeyDown={(e) => handleKeyDown(e, office.slug)}
                tabIndex={viewMode === "hq" ? 0 : -1}
              />
              {(isHovered || isFocused) && (
                <rect
                  x={office.x * TILE_WIDTH - 4}
                  y={office.y * TILE_HEIGHT - 30}
                  width={office.component.name.includes("Trading") ? 8 * TILE_WIDTH + 8 : 
                       office.component.name.includes("Reception") ? 6 * TILE_WIDTH + 8 :
                       office.component.name.includes("Meeting") ? 7 * TILE_WIDTH + 8 :
                       5 * TILE_WIDTH + 8}
                  height={office.component.name.includes("Trading") ? 6 * TILE_HEIGHT + 30 :
                          office.component.name.includes("Meeting") ? 4 * TILE_HEIGHT + 30 :
                          5 * TILE_HEIGHT + 30}
                  fill="none"
                  stroke="#79c7c0"
                  strokeWidth={isFocused ? 3 : 2}
                  strokeDasharray={isFocused ? "0" : "6 4"}
                  rx={4}
                  filter="url(#glow)"
                  pointerEvents="none"
                />
              )}
              {isActive && !isHovered && !isFocused && (
                <rect
                  x={office.x * TILE_WIDTH - 4}
                  y={office.y * TILE_HEIGHT - 30}
                  width={office.component.name.includes("Trading") ? 8 * TILE_WIDTH + 8 : 
                       office.component.name.includes("Reception") ? 6 * TILE_WIDTH + 8 :
                       office.component.name.includes("Meeting") ? 7 * TILE_WIDTH + 8 :
                       5 * TILE_WIDTH + 8}
                  height={office.component.name.includes("Trading") ? 6 * TILE_HEIGHT + 30 :
                          office.component.name.includes("Meeting") ? 4 * TILE_HEIGHT + 30 :
                          5 * TILE_HEIGHT + 30}
                  fill="none"
                  stroke="#80c4a4"
                  strokeWidth={2}
                  rx={4}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}

        <g className="hq-legend" transform="translate(20, 20)">
          <rect x={-10} y={-10} width={220} height={90} rx={8} fill="#08131d" fillOpacity={0.95} stroke="#1e3a4a" strokeWidth="1" filter="url(#shadow)" />
          <text x={10} y={15} fontSize="11" fontWeight="700" fill="#edf3f4" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.5px">
            OFFICE STATUS
          </text>
          <g transform="translate(10, 25)">
            <LegendItem color="#80c4a4" label="Operational" />
            <LegendItem color="#d7b36a" label="Limited" />
            <LegendItem color="#738891" label="Planned" />
          </g>
        </g>

        <g className="hq-compass" transform="translate(20, 580)">
          <circle cx={40} cy={40} r={35} fill="#08131d" fillOpacity={0.9} stroke="#1e3a4a" strokeWidth="1" />
          <path d="M40 10 L40 25" stroke="#79c7c0" strokeWidth="2" strokeLinecap="round" />
          <path d="M40 55 L40 70" stroke="#79c7c0" strokeWidth="2" strokeLinecap="round" />
          <path d="M10 40 L25 40" stroke="#79c7c0" strokeWidth="2" strokeLinecap="round" />
          <path d="M55 40 L70 40" stroke="#79c7c0" strokeWidth="2" strokeLinecap="round" />
          <text x={40} y={8} textAnchor="middle" fontSize="7" fill="#79c7c0" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">N</text>
          <text x={40} y={78} textAnchor="middle" fontSize="7" fill="#79c7c0" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">S</text>
          <text x={4} y={44} textAnchor="middle" dominantBaseline="middle" fontSize="7" fill="#79c7c0" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">W</text>
          <text x={76} y={44} textAnchor="middle" dominantBaseline="middle" fontSize="7" fill="#79c7c0" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">E</text>
        </g>

        <g className="hq-title" transform="translate(20, 660)">
          <text x={0} y={0} fontSize="16" fontWeight="500" fill="#edf3f4" fontFamily="Georgia, serif" letterSpacing="-0.02em">
            TRAFIND HEADQUARTERS
          </text>
          <text x={0} y={20} fontSize="9" fill="#738891" fontFamily="Inter, system-ui, sans-serif" letterSpacing="0.1em">
            ISOMETRIC COMPANY ENVIRONMENT
          </text>
        </g>
      </svg>

      <style jsx>{`
        .hq-isometric-container {
          width: 100%;
          height: 100vh;
          min-height: 600px;
          background: var(--background);
          overflow: hidden;
          position: relative;
        }
        .hq-isometric-svg {
          width: 100%;
          height: 100%;
          display: block;
        }
        .hq-isometric-svg:focus {
          outline: none;
        }
        .hq-legend text, .hq-compass text, .hq-title text {
          user-select: none;
          -webkit-user-select: none;
        }
        @media (max-width: 700px) {
          .hq-legend {
            transform: translate(10, 10) scale(0.85);
          }
          .hq-compass {
            transform: translate(10, 420) scale(0.8);
          }
          .hq-title {
            transform: translate(10, 500) scale(0.9);
          }
        }
      `}</style>
    </div>
  );
}

export default HQIsometricView;