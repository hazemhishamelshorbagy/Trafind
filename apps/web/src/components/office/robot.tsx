/**
 * What: Draws one robot employee from the waist up.
 * Why: The face shows the mood, and a different accessory tells each one apart.
 */
import type { Mood, TeamMemberId } from "@/lib/team";
import { shade } from "./iso";

const SHELL = "#f7f4ec";
const SHELL_SHADE = "#d9d5c8";
const VISOR = "#1d2c3a";

const EYE_COLORS: Record<Mood, string> = {
  good: "#7be3d0",
  busy: "#8fd0ff",
  warning: "#ffd166",
  alert: "#ff8a80",
  away: "#6b7f8e",
};

function Eyes({ mood }: { mood: Mood }) {
  const color = EYE_COLORS[mood];
  const line = { fill: "none", stroke: color, strokeWidth: 2.6, strokeLinecap: "round" } as const;

  switch (mood) {
    case "good":
      return <path className="robot-eyes" d="M-11 -50q3.5 -5 7 0M4 -50q3.5 -5 7 0" {...line} />;
    case "away":
      return <path d="M-11 -50h7M4 -50h7" {...line} />;
    case "warning":
      return (
        <g className="robot-eyes">
          <circle cx="-7.5" cy="-50" r="3.2" fill={color} />
          <circle cx="7.5" cy="-50" r="3.2" fill={color} />
          <path d="M-11.5 -56l6 1.6M11.5 -56l-6 1.6" {...line} strokeWidth={1.8} />
        </g>
      );
    case "alert":
      return <path d="M-11 -53.500l6 3.500l-6 3.500M11 -53.500l-6 3.500l6 3.5" {...line} />;
    case "busy":
      return (
        <g className="robot-eyes">
          <rect x="-10" y="-54" width="5" height="8" rx="2.4" fill={color} />
          <rect x="5" y="-54" width="5" height="8" rx="2.4" fill={color} />
        </g>
      );
  }
}

function Accessory({ id, color }: { id: TeamMemberId; color: string }) {
  const dark = shade(color, -0.35);
  switch (id) {
    case "data": // pencil behind the ear
      return <path d="M16 -70l14 13" stroke="#e8b04a" strokeWidth="3.4" strokeLinecap="round" />;
    case "news": // press card in a hat band
      return (
        <g>
          <path d="M-17 -65q0 -12 17 -12t17 12z" fill={dark} />
          <path d="M-25 -65h50l-4 4h-42z" fill={dark} />
          <path d="M4 -76l9 2l-2 9l-9 -2z" fill="#fffdf4" />
        </g>
      );
    case "markets": // tie
      return <path d="M-3.5 -31h7l-1.5 4l3 11l-5 5l-5 -5l3 -11z" fill="#fff3df" />;
    case "research": // round glasses
      return (
        <g fill="none" stroke="#f0c75e" strokeWidth="1.8">
          <circle cx="-7.5" cy="-50" r="7" />
          <circle cx="7.5" cy="-50" r="7" />
          <path d="M-0.5 -50h1" />
        </g>
      );
    case "trading": // headset
      return (
        <g fill="none" stroke={dark} strokeWidth="3" strokeLinecap="round">
          <path d="M-23 -50a23 23 0 0 1 46 0" />
          <path d="M-23 -45q0 11 12 12" strokeWidth="2" />
          <circle cx="-10" cy="-33" r="1.8" fill={dark} />
        </g>
      );
    case "futures": // badge with an arrow up and an arrow down: rises and falls
      return (
        <g>
          <circle cx="0" cy="-22" r="7" fill="#fffdf4" stroke={dark} strokeWidth="1.5" />
          <path d="M-3 -19v-6l-2 2m2 -2l2 2M3 -25v6l-2 -2m2 2l2 -2" fill="none" stroke={dark} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case "arbitrage": // balance badge: Spot weighed against Futures
      return (
        <g>
          <circle cx="0" cy="-22" r="7.5" fill="#fffdf4" stroke={dark} strokeWidth="1.5" />
          <path d="M0 -27v9M-4.5 -25h9M-4.5 -25l-2 4h4zM4.5 -25l-2 4h4z" fill={dark} stroke={dark} strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      );
    case "behaviour": // magnifying glass: she looks for behaviours
      return (
        <g>
          <circle cx="-1.5" cy="-23.5" r="5" fill="#fffdf4" stroke={dark} strokeWidth="1.6" />
          <path d="M2 -20l5 5" stroke={dark} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    case "risk": // peaked cap
      return (
        <g>
          <path d="M-20 -64q0 -13 20 -13t20 13z" fill={color} />
          <path d="M-23 -64h46l-5 5h-36z" fill={dark} />
          <circle cx="0" cy="-69" r="3" fill="#ffe08a" />
        </g>
      );
    case "finance": // accountant's visor
      return (
        <g>
          <path d="M-21 -62q21 -8 42 0v-5q-21 -8 -42 0z" fill={dark} />
          <path d="M-19 -62q19 -7 38 0l5 6q-24 -8 -48 0z" fill="#5fb58a" opacity="0.9" />
        </g>
      );
    case "systems": // hard hat
      return (
        <g>
          <path d="M-19 -63q0 -15 19 -15t19 15z" fill="#f2b632" />
          <path d="M-3 -78h6v15h-6z" fill="#d99a1c" />
          <path d="M-24 -63h48v3.500h-48z" fill="#d99a1c" />
        </g>
      );
  }
}

/** Drawn around (0, 0), the point where the body meets the seat. */
export function Robot({ id, color, mood }: { id: TeamMemberId; color: string; mood: Mood }) {
  const hasHat = id === "risk" || id === "systems" || id === "news";
  return (
    <g className={`robot robot-${mood}`}>
      {/* body */}
      <path d="M-17 0v-22q0 -10 10 -10h14q10 0 10 10v22z" fill={color} />
      <path d="M7 -32q10 0 10 10v22h-7v-24q0 -6 -3 -8z" fill={shade(color, -0.2)} />
      <rect x="-5" y="-35" width="10" height="5" fill={SHELL_SHADE} />
      {/* arms reach for the keyboard */}
      <g className="robot-arms" fill="none" stroke={shade(color, -0.15)} strokeWidth="7" strokeLinecap="round">
        <path d="M-17 -22q-8 8 -3 17" />
        <path d="M17 -22q8 8 3 17" />
      </g>
      <g className="robot-head">
        {!hasHat && (
          <g>
            <path d="M0 -66v-9" stroke={SHELL_SHADE} strokeWidth="2.4" />
            <circle className="robot-lamp" cx="0" cy="-77" r="3.6" fill={EYE_COLORS[mood]} />
          </g>
        )}
        <rect x="-25" y="-56" width="6" height="13" rx="3" fill={color} />
        <rect x="19" y="-56" width="6" height="13" rx="3" fill={color} />
        <rect x="-21" y="-67" width="42" height="33" rx="12" fill={SHELL} />
        <path d="M21 -55v9q0 12 -12 12h-18q12 -2 17 -6q8 -7 8 -27q5 4 5 12z" fill={SHELL_SHADE} />
        <rect x="-16" y="-60" width="32" height="20" rx="8" fill={VISOR} />
        <Eyes mood={mood} />
        <Accessory id={id} color={color} />
      </g>
      {mood === "away" && (
        <text className="robot-sleep" x="24" y="-72" fontSize="13" fontWeight="700" fill="#ffffff">
          z
        </text>
      )}
    </g>
  );
}

/** A robot on its feet. Drawn around the point where it touches the floor. */
export function WalkingRobot({
  id,
  color,
  mood,
  walked,
  visiting,
}: {
  id: TeamMemberId;
  color: string;
  mood: Mood;
  walked: number;
  visiting: boolean;
}) {
  const step = visiting ? 0 : Math.sin(walked * 9);
  const leg = { stroke: shade(color, -0.4), strokeWidth: 7, strokeLinecap: "round" } as const;
  return (
    <g>
      <ellipse cx="0" cy="1" rx="19" ry="8" fill="#5a3416" opacity="0.22" />
      <path d={`M-7 -20L${(-7 + step * 5).toFixed(1)} ${(-3 - Math.max(0, step) * 4).toFixed(1)}`} {...leg} />
      <path d={`M7 -20L${(7 - step * 5).toFixed(1)} ${(-3 - Math.max(0, -step) * 4).toFixed(1)}`} {...leg} />
      <g transform={`translate(0 ${(-18 - Math.abs(step) * 1.5).toFixed(1)})`}>
        <Robot id={id} color={color} mood={mood} />
        {visiting && (
          <g className="walker-talk" transform="translate(30 -82)">
            <path d="M-13 -10h26a6 6 0 0 1 6 6v6a6 6 0 0 1 -6 6h-18l-9 7v-7a5 5 0 0 1 -5 -6v-6a6 6 0 0 1 6 -6z" />
            <circle cx="-7" cy="-1" r="2.2" />
            <circle cx="0" cy="-1" r="2.2" />
            <circle cx="7" cy="-1" r="2.2" />
          </g>
        )}
      </g>
    </g>
  );
}

export function RobotPortrait({
  id,
  color,
  mood,
  size,
}: {
  id: TeamMemberId;
  color: string;
  mood: Mood;
  size: number;
}) {
  return (
    <svg viewBox="-34 -86 68 86" width={size} height={(size * 86) / 68} aria-hidden="true">
      <Robot id={id} color={color} mood={mood} />
    </svg>
  );
}
