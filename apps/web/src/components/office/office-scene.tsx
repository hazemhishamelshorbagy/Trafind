/**
 * What: The isometric office floor with every employee at their desk.
 * Why: It is the home page: one look shows who needs attention, and each desk
 * opens that employee's room.
 */
import { Fragment, memo } from "react";
import Link from "next/link";
import { LogoMark, LogoShapes } from "@/components/brand/logo";
import { useWalkers } from "@/hooks/use-walkers";
import { TEAM, type Briefing, type TeamMember, type TeamMemberId } from "@/lib/team";
import { Box, Panel, project, shade, toPath, UNIT } from "./iso";
import { Robot, WalkingRobot } from "./robot";
import { DESKS, type Spot, type WalkerPosition } from "./walking";

const FLOOR = 13;
const WALL = 3.3;
const WOOD = "#d79a5b";
const DESK = "#e6b577";
const NAVY = "#2c4268";
const WHITE = "#fbfaf5";

const LAMPS: Record<Briefing["mood"], string> = {
  good: "#0aac23",
  busy: "#257de0",
  warning: "#fbb315",
  alert: "#dc3c3d",
  away: "#8a979f",
};

function Plant({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  const [sx, sy] = project([x, y, 0]);
  return (
    <g transform={`translate(${sx} ${sy}) scale(${scale})`}>
      <ellipse cx="0" cy="1" rx="15" ry="7" fill="#5a3416" opacity="0.2" />
      <path d="M-10 -16h20l-3 16q-7 4 -14 0z" fill="#b5483d" />
      <ellipse cx="0" cy="-16" rx="10" ry="4" fill="#7d2f27" />
      <g fill="#3f8f4f">
        <path d="M0 -15q-26 -8 -24 -28q18 4 24 28z" />
        <path d="M0 -15q26 -10 25 -27q-19 3 -25 27z" fill="#358045" />
        <path d="M0 -15q-13 -22 0 -42q13 20 0 42z" fill="#58a862" />
      </g>
    </g>
  );
}

/** The logo, leaning with the left wall. */
function WallSign() {
  const size = 1.4;
  const [x, y] = project([0, 12.2, 2.65]);
  const scale = (size * UNIT) / 64;
  return (
    <g transform={`matrix(${scale} ${-scale / 2} 0 ${scale} ${x} ${y})`}>
      <rect width="64" height="64" rx="10" fill="#12303f" />
      <g transform="translate(8 8) scale(0.75)">
        <LogoMark visor={WHITE} eyes="#12303f" candle="#7be3d0" />
      </g>
    </g>
  );
}

/** The full logo, standing on top of the left wall where nothing covers it. */
function RoofSign() {
  const start = 10.6;
  const length = 6.6;
  const bottom = WALL + 0.35;
  const scale = (length * UNIT) / 243;
  const [x, y] = project([-0.12, start, bottom + (64 * scale) / UNIT]);
  return (
    <g>
      {[0.8, 2.6, 4.4, 6.2].map((along) => {
        const [px, top] = project([-0.12, start - along, bottom + 0.3]);
        const [, foot] = project([-0.12, start - along, WALL]);
        return <path key={along} d={`M${px} ${top}V${foot}`} stroke="#8a979f" strokeWidth="3" />;
      })}
      <g transform={`matrix(${scale} ${-scale / 2} 0 ${scale} ${x} ${y})`}>
        <LogoShapes />
      </g>
    </g>
  );
}

function FloorBoards() {
  const seams: string[] = [];
  for (let row = 0; row < FLOOR; row += 0.65) {
    const [x1, y1] = project([0, row, 0]);
    const [x2, y2] = project([FLOOR, row, 0]);
    seams.push(`M${x1} ${y1}L${x2} ${y2}`);
    // Stagger the board ends so the floor reads as planks.
    for (let x = ((row * 7.3) % 3) + 0.6; x < FLOOR; x += 3.1) {
      const [a, b] = project([x, row, 0]);
      const [c, d] = project([x, Math.min(row + 0.65, FLOOR), 0]);
      seams.push(`M${a} ${b}L${c} ${d}`);
    }
  }
  return <path d={seams.join("")} stroke={shade(WOOD, -0.14)} strokeWidth="0.9" fill="none" />;
}

function Window({ plane, from, to }: { plane: "left" | "right"; from: number; to: number }) {
  const middle = (from + to) / 2;
  return (
    <g>
      <Panel plane={plane} from={[from, 1.15]} to={[to, 2.75]} fill="#ffffff" stroke="#d5dde0" />
      <Panel plane={plane} from={[from + 0.12, 1.27]} to={[middle - 0.05, 2.63]} className="scene-glass" />
      <Panel plane={plane} from={[middle + 0.05, 1.27]} to={[to - 0.12, 2.63]} className="scene-glass" />
    </g>
  );
}

/** Decorative only; real prices are in the market room. */
function WallChart() {
  const bars = [0.5, 0.8, 0.62, 0.95, 0.75, 1.05, 0.9, 1.2];
  return (
    <g>
      <Panel plane="right" from={[5.1, 1.05]} to={[8.1, 2.9]} fill="#16293b" stroke="#0d1a26" strokeWidth="3" />
      {bars.map((height, index) => (
        <Panel
          key={index}
          plane="right"
          from={[5.4 + index * 0.31, 1.25 + (index % 3) * 0.08]}
          to={[5.57 + index * 0.31, 1.25 + height]}
          fill={index % 3 === 2 ? "#eb6263" : "#2fc6a4"}
        />
      ))}
    </g>
  );
}

function Whiteboard() {
  return (
    <g>
      <Panel plane="right" from={[9.3, 1.05]} to={[11.9, 2.85]} fill="#ffffff" stroke="#b9c2c6" strokeWidth="2.5" />
      <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path
          d={[[9.6, 1.5], [10.1, 1.9], [10.5, 1.7], [11, 2.3], [11.5, 2.5]]
            .map(([x, z], index) => `${index ? "L" : "M"}${project([x, 0, z]).join(" ")}`)
            .join("")}
          stroke="#7a5bc7"
        />
        <path d={`M${project([9.6, 0, 1.3]).join(" ")}L${project([11.6, 0, 1.3]).join(" ")}`} stroke="#8fa0a8" />
      </g>
    </g>
  );
}

function Shelves() {
  const files = ["#c2453f", "#2f7fb8", "#e8b04a", "#3f8f4f", "#7a5bc7", "#2f7fb8", "#d9822b"];
  return (
    <g>
      <Box at={[0.05, 5.5, 0]} size={[0.6, 2.2, 2.3]} color="#a8683a" />
      {[0.2, 0.9, 1.6].map((shelf) => (
        <g key={shelf}>
          <Panel plane="left" offset={0.66} from={[5.62, shelf]} to={[7.58, shelf + 0.58]} fill="#6b3d1e" />
          {files.map((color, index) => (
            <Panel
              key={index}
              plane="left"
              offset={0.67}
              from={[5.68 + index * 0.26, shelf]}
              to={[5.88 + index * 0.26, shelf + 0.36 + ((index * 3 + shelf * 10) % 4) * 0.05]}
              fill={color}
            />
          ))}
        </g>
      ))}
    </g>
  );
}

function ServerRack({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <Box at={[x, y, 0]} size={[0.9, 0.9, 2.3]} color="#34495c" />
      {[0.35, 0.8, 1.25, 1.7].map((z, index) => (
        <g key={z}>
          <path
            d={toPath([[x + 0.12, y + 0.91, z], [x + 0.78, y + 0.91, z], [x + 0.78, y + 0.91, z + 0.26], [x + 0.12, y + 0.91, z + 0.26]])}
            fill="#1a2833"
          />
          <circle
            className="scene-blink"
            style={{ animationDelay: `${index * 0.4}s` }}
            cx={project([x + 0.25, y + 0.91, z + 0.13])[0]}
            cy={project([x + 0.25, y + 0.91, z + 0.13])[1]}
            r="2"
            fill="#6fe3a1"
          />
        </g>
      ))}
    </g>
  );
}

function Room() {
  return (
    <g>
      <path
        d={toPath([[-0.25, -0.25, -0.5], [FLOOR, -0.25, -0.5], [FLOOR, FLOOR, -0.5], [-0.25, FLOOR, -0.5]])}
        transform="translate(26 22)"
        className="scene-shadow"
      />
      <Box at={[-0.25, -0.25, -0.45]} size={[FLOOR + 0.25, FLOOR + 0.25, 0.45]} color="#a5602f" />
      <Panel plane="floor" from={[0, 0]} to={[FLOOR, FLOOR]} fill={WOOD} />
      <FloorBoards />

      <Panel plane="left" from={[0, 0]} to={[FLOOR, WALL]} className="scene-wall-left" />
      <Panel plane="right" from={[0, 0]} to={[FLOOR, WALL]} className="scene-wall-right" />
      <Panel plane="left" from={[0, 0]} to={[FLOOR, 0.22]} fill="#e2dccd" />
      <Panel plane="right" from={[0, 0]} to={[FLOOR, 0.22]} fill="#d4cdbd" />
      <path
        d={toPath([[-0.25, -0.25, WALL], [FLOOR, -0.25, WALL], [FLOOR, 0, WALL], [0, 0, WALL], [0, FLOOR, WALL], [-0.25, FLOOR, WALL]])}
        fill="#ffffff"
      />
      <path d={toPath([[-0.25, FLOOR, 0], [0, FLOOR, 0], [0, FLOOR, WALL], [-0.25, FLOOR, WALL]])} fill="#d9d4c7" />
      <path d={toPath([[FLOOR, -0.25, 0], [FLOOR, 0, 0], [FLOOR, 0, WALL], [FLOOR, -0.25, WALL]])} fill="#c3bdae" />

      <Window plane="left" from={3.2} to={5.1} />
      <Window plane="left" from={8.3} to={10.2} />
      <Window plane="right" from={2.9} to={4.7} />
      <WallSign />
      <RoofSign />
      <WallChart />
      <Whiteboard />
      <Shelves />
      <CoffeeCorner />
      <ServerRack x={0.15} y={0.15} />
      <ServerRack x={1.15} y={0.15} />
      <ServerRack x={0.15} y={1.15} />
      <Plant x={0.75} y={4.5} scale={0.9} />
      <Plant x={8.65} y={0.75} scale={0.9} />
      <Plant x={12.4} y={0.8} scale={1.1} />
      <Plant x={0.8} y={12.3} scale={1.1} />
    </g>
  );
}

function MeetingTable() {
  return (
    <g>
      <Panel plane="floor" from={[4.9, 4.9]} to={[8.3, 8.3]} fill="#0f5c6e" opacity="0.5" />
      <Panel plane="floor" from={[5.1, 5.1]} to={[8.1, 8.1]} fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
      <Stool x={5.5} y={6.6} />
      <Stool x={6.6} y={5.5} />
      <Box at={[6.35, 6.35, 0]} size={[0.5, 0.5, 0.75]} color="#b9854c" />
      <Box at={[5.7, 5.7, 0.75]} size={[1.8, 1.8, 0.12]} color={DESK} />
      <Box at={[6, 6.1, 0.87]} size={[0.5, 0.36, 0.02]} color={WHITE} />
      <Box at={[6.75, 6.6, 0.87]} size={[0.36, 0.5, 0.02]} color="#dfeaf2" />
      <Box at={[6.9, 6, 0.87]} size={[0.16, 0.16, 0.2]} color="#c2453f" />
      <Stool x={7.8} y={6.6} />
      <Stool x={6.6} y={7.8} />
    </g>
  );
}

function Stool({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <Box at={[x - 0.06, y - 0.06, 0]} size={[0.12, 0.12, 0.42]} color="#7d8a94" />
      <Box at={[x - 0.3, y - 0.3, 0.42]} size={[0.6, 0.6, 0.14]} color={NAVY} />
    </g>
  );
}

/** Coffee counter between two desks, under the window. */
function CoffeeCorner() {
  return (
    <g>
      <Box at={[0.05, 8.2, 0]} size={[0.75, 0.95, 0.85]} color="#b9854c" />
      <Box at={[0.02, 8.16, 0.85]} size={[0.82, 1.03, 0.08]} color={WHITE} />
      <Box at={[0.15, 8.3, 0.93]} size={[0.42, 0.4, 0.55]} color="#3c4a57" />
      <Box at={[0.3, 8.85, 0.93]} size={[0.14, 0.14, 0.18]} color="#c2453f" />
    </g>
  );
}

function Desk({ color }: { color: string }) {
  return (
    <g>
      <Box at={[-1.15, 0.2, 0]} size={[0.5, 0.85, 0.8]} color="#c98f52" />
      <Box at={[0.95, 0.2, 0]} size={[0.14, 0.85, 0.8]} color="#c98f52" />
      <Box at={[-1.25, 0.1, 0.8]} size={[2.45, 1.05, 0.1]} color={DESK} />
      {/* laptop, seen from behind so the robot's face stays visible */}
      <Box at={[-0.4, 0.32, 0.9]} size={[0.85, 0.5, 0.04]} color="#c9d2d8" />
      <Box at={[-0.4, 0.8, 0.92]} size={[0.85, 0.06, 0.46]} color="#dfe6ea" />
      <path d={toPath([[-0.08, 0.87, 1.06], [0.14, 0.87, 1.06], [0.14, 0.87, 1.24], [-0.08, 0.87, 1.24]])} fill={color} />
      <Box at={[0.72, 0.35, 0.9]} size={[0.32, 0.42, 0.08]} color={WHITE} />
      <Box at={[-1.02, 0.5, 0.9]} size={[0.15, 0.15, 0.2]} color={color} />
    </g>
  );
}

function moveTo([x, y]: Spot): string {
  const [sx, sy] = project([x, y, 0]);
  return `translate(${sx.toFixed(1)} ${sy.toFixed(1)})`;
}

/** Memoized, because a walking robot redraws the scene on every frame. */
const Station = memo(function Station({
  member,
  briefing,
  walker,
  seated,
}: {
  member: TeamMember;
  briefing: Briefing;
  /** The employee, while they stand up from or return to this chair. */
  walker?: WalkerPosition;
  seated: boolean;
}) {
  const desk = DESKS[member.id];
  const half = Math.max(86, briefing.headline.length * 7.1 + 32) / 2;

  return (
    <Link
      href={`/team/${member.id}`}
      className="station"
      aria-label={`${member.name}, ${member.role}. ${briefing.detail}`}
    >
      <g transform={moveTo([desk.x, desk.y])}>
        {/* Turned desks are mirrored, so half of the team faces each way. */}
        <g transform={desk.turned ? "scale(-1 1)" : undefined}>
          <Panel plane="floor" from={[-1.6, -1.25]} to={[1.6, 1.5]} fill={member.color} className="station-rug" />
          <Box at={[-0.42, -0.95, 0.62]} size={[0.84, 0.14, 0.95]} color={NAVY} />
          <Box at={[-0.42, -0.82, 0.42]} size={[0.84, 0.75, 0.18]} color={NAVY} />
        </g>
        {seated && (
          <g transform={`translate(${desk.turned ? -17 : 17} -24)`}>
            <Robot id={member.id} color={member.color} mood={briefing.mood} />
          </g>
        )}
        {walker && (
          <g transform={moveTo([walker.at[0] - desk.x, walker.at[1] - desk.y])}>
            <WalkingRobot {...walker} color={member.color} mood={briefing.mood} />
          </g>
        )}
        <g transform={desk.turned ? "scale(-1 1)" : undefined}>
          <Desk color={member.color} />
        </g>
        <g className="station-sign" transform={`translate(${desk.turned ? -17 : 17} -112)`}>
          <path
            d={`M${9 - half} -40H${half - 9}a9 9 0 0 1 9 9v22a9 9 0 0 1 -9 9H7l-7 7l-7 -7H${9 - half}a9 9 0 0 1 -9 -9v-22a9 9 0 0 1 9 -9z`}
            className="station-bubble"
          />
          <text x={10 - half} y="-24" className="station-name">
            {member.name}
          </text>
          <circle cx={15 - half} cy="-11.5" r="4.5" fill={LAMPS[briefing.mood]} />
          <text x={24 - half} y="-7" className="station-headline">
            {briefing.headline}
          </text>
        </g>
      </g>
    </Link>
  );
});

const StaticRoom = memo(Room);
const StaticTable = memo(MeetingTable);

/** Far to near, so closer things cover the ones behind them. */
const LAYERS: readonly { depth: number; member: TeamMember | null }[] = [
  ...TEAM.map((member) => ({ depth: DESKS[member.id].x + DESKS[member.id].y, member })),
  { depth: 13.1, member: null },
].sort((a, b) => a.depth - b.depth);

export function OfficeScene({
  briefings,
  walking,
}: {
  briefings: Record<TeamMemberId, Briefing>;
  walking: boolean;
}) {
  // Whoever is asleep or needs the user stays at the desk.
  const available = TEAM.filter(({ id }) => !["away", "alert"].includes(briefings[id].mood));
  const walkers = useWalkers(walking, available.map(({ id }) => id).join(","));
  const inAisle = walkers.filter(({ atDesk }) => !atDesk);

  const drawWalkers = (from: number, to: number) =>
    inAisle
      .filter(({ at: [x, y] }) => x + y >= from && x + y < to)
      .sort((a, b) => a.at[0] + a.at[1] - b.at[0] - b.at[1])
      .map((walker) => (
        <g key={walker.id} className="walker" transform={moveTo(walker.at)}>
          <WalkingRobot
            {...walker}
            color={TEAM.find(({ id }) => id === walker.id)!.color}
            mood={briefings[walker.id].mood}
          />
        </g>
      ));

  return (
    <svg className="office-scene" viewBox="-520 -150 1040 690" role="group" aria-label="Trafind office">
      <StaticRoom />
      {/* Walkers change layers; the links never move, so they keep the focus. */}
      {LAYERS.map(({ depth, member }, index) => (
        <Fragment key={member?.id ?? "table"}>
          <g>{drawWalkers(index === 0 ? -Infinity : LAYERS[index - 1].depth, depth)}</g>
          {member ? (
            <Station
              member={member}
              briefing={briefings[member.id]}
              walker={walkers.find(({ id, atDesk }) => atDesk && id === member.id)}
              seated={!walkers.some(({ id }) => id === member.id)}
            />
          ) : (
            <StaticTable />
          )}
        </Fragment>
      ))}
      <g>{drawWalkers(LAYERS[LAYERS.length - 1].depth, Infinity)}</g>
    </svg>
  );
}
