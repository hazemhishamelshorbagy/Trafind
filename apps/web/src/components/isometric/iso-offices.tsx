"use client";

import { FloorTile, Wall, DropShadow } from "./iso-architecture";
import { Desk, Chair, ScreenWall, Partition, Plant, Rug } from "./iso-furniture";
import { TILE_WIDTH, TILE_HEIGHT } from "./iso-math";

interface OfficeModuleProps {
  x: number;
  y: number;
  width: number;
  depth: number;
  name: string;
  code: string;
  status: "operational" | "limited" | "planned";
  children?: React.ReactNode;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  tabIndex?: number;
  role?: string;
  "aria-label"?: string;
}

const STATUS_COLORS: Record<string, string> = {
  operational: "#80c4a4",
  limited: "#d7b36a",
  planned: "#738891",
};

export function OfficeModule({
  x,
  y,
  width,
  depth,
  name,
  code,
  status,
  children,
  className,
  onClick,
  onKeyDown,
  tabIndex = 0,
  role = "button",
  "aria-label": ariaLabel,
}: OfficeModuleProps) {
  const statusColor = STATUS_COLORS[status];

  return (
    <g
      className={className}
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      role={role}
      aria-label={ariaLabel || `${name} (${code}) - ${status}`}
      style={{ cursor: onClick ? "pointer" : "default" }}
    >
      <DropShadow x={x} y={y} width={width} depth={depth} opacity={0.12} />
      
      {Array.from({ length: width }).map((_, i) =>
        Array.from({ length: depth }).map((_, j) => (
          <FloorTile key={`${i}-${j}`} x={x + i} y={y + j} variant="carpet" />
        ))
      )}

      <Wall x={x} y={y} width={width} depth={0.1} height={1} orientation="y" variant="interior" />
      <Wall x={x} y={y + depth - 0.1} width={width} depth={0.1} height={1} orientation="y" variant="interior" />
      <Wall x={x} y={y} width={0.1} depth={depth} height={1} orientation="x" variant="interior" />
      <Wall x={x + width - 0.1} y={y} width={0.1} depth={depth} height={1} orientation="x" variant="interior" />

      <text
        x={x * TILE_WIDTH + (width * TILE_WIDTH) / 2}
        y={y * TILE_HEIGHT - 12}
        textAnchor="middle"
        fontSize="9"
        fontWeight="600"
        fill={statusColor}
        letterSpacing="0.5px"
        fontFamily="Inter, system-ui, sans-serif"
      >
        {code}
      </text>
      <text
        x={x * TILE_WIDTH + (width * TILE_WIDTH) / 2}
        y={y * TILE_HEIGHT + 2}
        textAnchor="middle"
        fontSize="7"
        fill="#5a7a8a"
        letterSpacing="0.3px"
        fontFamily="Inter, system-ui, sans-serif"
      >
        {name}
      </text>

      {children}

      <rect
        x={x * TILE_WIDTH + 4}
        y={y * TILE_HEIGHT - 24}
        width={width * TILE_WIDTH - 8}
        height={3}
        rx={1.5}
        fill="rgba(15, 30, 40, 0.8)"
        stroke={statusColor}
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        x={x * TILE_WIDTH + 4}
        y={y * TILE_HEIGHT - 24}
        width={(width * TILE_WIDTH - 8) * (status === "operational" ? 1 : status === "limited" ? 0.6 : 0.2)}
        height={3}
        rx={1.5}
        fill={statusColor}
      />
    </g>
  );
}

export function ReceptionOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={6}
      depth={5}
      name="Reception"
      code="HQ"
      status="operational"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Main Reception - Company entrance and visitor waiting area"
      {...props}
    >
      <Rug x={x + 1.5} y={y + 1.5} width={3} depth={2} />
      <Desk x={x + 2.5} y={y + 0.5} variant="standard" rotation={2} />
      <Chair x={x + 2.5} y={y + 1.8} variant="executive" rotation={0} />
      <Chair x={x + 1.8} y={y + 0.3} variant="visitor" rotation={1} />
      <Chair x={x + 3.2} y={y + 0.3} variant="visitor" rotation={3} />
      <Plant x={x + 0.5} y={y + 0.5} size="large" />
      <Plant x={x + 5} y={y + 4} size="medium" />
      <ScreenWall x={x + 0.2} y={y + 2.5} width={2.5} height={1.5} variant="glass" />
      <Partition x={x + 5.5} y={y + 1} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function TradingFloorOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={8}
      depth={6}
      name="Trading Floor"
      code="01"
      status="operational"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Trading Floor - Paper accounts, positions, and execution activity"
      {...props}
    >
      <ScreenWall x={x + 0.2} y={y + 0.5} width={7.6} height={2.5} variant="market" />
      <Rug x={x + 1} y={y + 3.5} width={6} depth={2} />
      
      {Array.from({ length: 3 }).map((_, row) =>
        Array.from({ length: 4 }).map((_, col) => (
          <g key={`${row}-${col}`}>
            <Desk x={x + 1 + col * 1.5} y={y + 3.5 + row * 1.2} variant="trading" rotation={2} />
            <Chair x={x + 1 + col * 1.5} y={y + 4.5 + row * 1.2} variant="task" rotation={0} />
          </g>
        ))
      )}

      <Plant x={x + 0.5} y={y + 0.5} size="large" />
      <Plant x={x + 7} y={y + 5} size="medium" />
      <Partition x={x + 4} y={y + 3} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function RiskManagementOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={5}
      name="Risk Management"
      code="05"
      status="operational"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Risk Management - Account risk metrics, limits, and persistent locks"
      {...props}
    >
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={2} variant="risk" />
      <Rug x={x + 1} y={y + 3} width={3} depth={1.5} />
      
      <Desk x={x + 1.2} y={y + 3} variant="standard" rotation={2} />
      <Chair x={x + 1.2} y={y + 4} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 3} variant="standard" rotation={2} />
      <Chair x={x + 3} y={y + 4} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function MarketAnalysisOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={5}
      name="Market Analysis"
      code="02"
      status="limited"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Market Analysis - Stored market candles and market research"
      {...props}
    >
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={2} variant="analysis" />
      <Rug x={x + 1} y={y + 3} width={3} depth={1.5} />
      
      <Desk x={x + 1.2} y={y + 3} variant="research" rotation={2} />
      <Chair x={x + 1.2} y={y + 4} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 3} variant="research" rotation={2} />
      <Chair x={x + 3} y={y + 4} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function FinanceOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={5}
      name="Finance"
      code="06"
      status="operational"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Finance - Account equity, balances, and PnL"
      {...props}
    >
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={2} variant="market" />
      <Rug x={x + 1} y={y + 3} width={3} depth={1.5} />
      
      <Desk x={x + 1.2} y={y + 3} variant="standard" rotation={2} />
      <Chair x={x + 1.2} y={y + 4} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 3} variant="standard" rotation={2} />
      <Chair x={x + 3} y={y + 4} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function ResearchAILab({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={6}
      depth={5}
      name="Research & AI"
      code="07"
      status="planned"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Research & AI Lab - Analytical research and strategy evaluation (Planned)"
      {...props}
    >
      <Rug x={x + 1} y={y + 1.5} width={4} depth={2} />
      
      <Desk x={x + 1.2} y={y + 1.5} variant="research" rotation={2} />
      <Chair x={x + 1.2} y={y + 2.5} variant="task" rotation={0} />
      
      <Desk x={x + 3.5} y={y + 1.5} variant="research" rotation={2} />
      <Chair x={x + 3.5} y={y + 2.5} variant="task" rotation={0} />
      
      <Desk x={x + 1.2} y={y + 4} variant="research" rotation={0} />
      <Chair x={x + 1.2} y={y + 3} variant="task" rotation={2} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Plant x={x + 5.5} y={y + 4.5} size="small" />
      <ScreenWall x={x + 0.2} y={y + 0.5} width={5.6} height={1.5} variant="analysis" />
      <Partition x={x + 5.5} y={y + 1} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}

export function ArbitrageOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={4}
      name="Arbitrage"
      code="03"
      status="planned"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Arbitrage Office - Opportunity evaluation and execution monitoring (Planned)"
      {...props}
    >
      <Rug x={x + 1} y={y + 1.5} width={3} depth={1.5} />
      
      <Desk x={x + 1.2} y={y + 1.5} variant="trading" rotation={2} />
      <Chair x={x + 1.2} y={y + 2.5} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 1.5} variant="trading" rotation={2} />
      <Chair x={x + 3} y={y + 2.5} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="small" />
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={1.5} variant="market" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={2} variant="glass" />
    </OfficeModule>
  );
}

export function SwingTradingOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={4}
      name="Swing Trading"
      code="04"
      status="planned"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Swing Trading Office - Strategy signals, positions, and performance (Planned)"
      {...props}
    >
      <Rug x={x + 1} y={y + 1.5} width={3} depth={1.5} />
      
      <Desk x={x + 1.2} y={y + 1.5} variant="standard" rotation={2} />
      <Chair x={x + 1.2} y={y + 2.5} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 1.5} variant="standard" rotation={2} />
      <Chair x={x + 3} y={y + 2.5} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="small" />
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={1.5} variant="analysis" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={2} variant="glass" />
    </OfficeModule>
  );
}

export function BacktestingRoom({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={5}
      depth={4}
      name="Backtesting Room"
      code="08"
      status="planned"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Backtesting Room - Historical experiments and strategy comparisons (Planned)"
      {...props}
    >
      <ScreenWall x={x + 0.2} y={y + 0.5} width={4.6} height={2} variant="analysis" />
      <Rug x={x + 1} y={y + 2.5} width={3} depth={1} />
      
      <Desk x={x + 1.2} y={y + 2.5} variant="research" rotation={2} />
      <Chair x={x + 1.2} y={y + 3.3} variant="task" rotation={0} />
      
      <Desk x={x + 3} y={y + 2.5} variant="research" rotation={2} />
      <Chair x={x + 3} y={y + 3.3} variant="task" rotation={0} />
      
      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Partition x={x + 4.5} y={y + 1} width={0.1} depth={2} variant="glass" />
    </OfficeModule>
  );
}

export function MeetingRoomsOffice({ x, y, onClick, onKeyDown, tabIndex, ...props }: Omit<OfficeModuleProps, "name" | "code" | "status" | "children" | "width" | "depth">) {
  return (
    <OfficeModule
      x={x}
      y={y}
      width={7}
      depth={4}
      name="Meeting Rooms"
      code="MR"
      status="planned"
      onClick={onClick}
      onKeyDown={onKeyDown}
      tabIndex={tabIndex}
      aria-label="Meeting Rooms - Dedicated spaces for future reviews (Planned)"
      {...props}
    >
      <Rug x={x + 1} y={y + 1} width={5} depth={2} />
      
      <Desk x={x + 1.5} y={y + 1.2} variant="conference" rotation={0} />
      {Array.from({ length: 4 }).map((_, i) => (
        <Chair key={i} x={x + 1.8 + (i % 2) * 2.5} y={y + 1.2 + Math.floor(i / 2) * 1.5} variant="visitor" rotation={i % 2 === 0 ? 2 : 0} />
      ))}
      {Array.from({ length: 2 }).map((_, i) => (
        <Chair key={`side-${i}`} x={x + 1.2} y={y + 1.8 + i * 1.5} variant="visitor" rotation={1} />
      ))}
      {Array.from({ length: 2 }).map((_, i) => (
        <Chair key={`side2-${i}`} x={x + 5.5} y={y + 1.8 + i * 1.5} variant="visitor" rotation={3} />
      ))}

      <Plant x={x + 0.3} y={y + 0.3} size="medium" />
      <Plant x={x + 6.5} y={y + 3.5} size="small" />
      <ScreenWall x={x + 0.2} y={y + 0.5} width={3} height={1.5} variant="glass" />
      <ScreenWall x={x + 3.8} y={y + 0.5} width={3} height={1.5} variant="glass" />
      <Partition x={x + 6.5} y={y + 0.5} width={0.1} depth={3} variant="glass" />
    </OfficeModule>
  );
}