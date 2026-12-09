/**
 * What: The Trafind logo. A robot's visor is the bar of the T and a candle is its stem.
 * Why: The header, the sign-in page and the office wall share one drawing.
 * The files in public/brand and the app icons repeat these shapes.
 */
const CANDLE =
  "M28.5 31h7v3h2.5a4 4 0 0 1 4 4v13a4 4 0 0 1 -4 4h-3v4a3 3 0 0 1 -6 0v-4h-3a4 4 0 0 1 -4 -4v-13a4 4 0 0 1 4 -4h2.5z";
const LETTERS =
  "M76 29.5V51M76 40.5a11 11 0 0 1 11 -11h1M98 40.25a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M120 29.5V51M150 12h-1a8 8 0 0 0 -8 8V51M133 29.5h15M162 29.5V51M177 29.5V51M177 40.5a11 11 0 0 1 22 0V51M213 40.25a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M235 12V51";

/** Drawn in a 64 by 64 square. */
export function LogoMark({ visor, eyes, candle }: { visor: string; eyes: string; candle: string }) {
  return (
    <g>
      <rect x="3" y="5" width="58" height="26" rx="13" fill={visor} />
      {/* Looking aside: it is searching. */}
      <circle cx="25" cy="18" r="5" fill={eyes} />
      <circle cx="46" cy="18" r="5" fill={eyes} />
      <path d={CANDLE} fill={candle} />
    </g>
  );
}

// With fallbacks: a stroke without a colour is invisible, so an old style file hid the letters.
const INK = "var(--logo, #12303f)";
const EYES = "var(--logo-eyes, #7be3d0)";
const CANDLE_COLOR = "var(--logo-candle, #0f5c6e)";

/** The whole logo, 243 wide and 64 high, for use inside another drawing. */
export function LogoShapes() {
  return (
    <g>
      <LogoMark visor={INK} eyes={EYES} candle={CANDLE_COLOR} />
      <path d={LETTERS} fill="none" stroke={INK} strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="162" cy="14.5" r="5.3" fill={CANDLE_COLOR} />
    </g>
  );
}

export function Logo({ height }: { height: number }) {
  return (
    <svg className="logo" viewBox="0 0 243 64" width={(height * 243) / 64} height={height} role="img" aria-label="Trafind">
      <LogoShapes />
    </svg>
  );
}
