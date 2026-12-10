/**
 * What: Buttons for the light or dark theme and for full screen.
 * Why: They sit in the top bar, so they work from the office and from every room.
 */
"use client";

import { useFullScreen, useTheme } from "@/hooks/use-display";

const ICONS = {
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  sun: "M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  expand: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  shrink: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
};

function BarButton({
  icon,
  label,
  onClick,
}: {
  icon: keyof typeof ICONS;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="bar-button" aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      <span className="bar-button-text">{label}</span>
    </button>
  );
}

export function DisplayOptions() {
  const [theme, setTheme] = useTheme();
  const [fullScreen, toggleFullScreen] = useFullScreen();

  return (
    <>
      {theme && (
        <BarButton
          icon={theme === "dark" ? "sun" : "moon"}
          label={theme === "dark" ? "Light theme" : "Dark theme"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        />
      )}
      {fullScreen !== "unavailable" && (
        <BarButton
          icon={fullScreen === "on" ? "shrink" : "expand"}
          label={fullScreen === "on" ? "Exit full screen" : "Full screen"}
          onClick={() => void toggleFullScreen()}
        />
      )}
    </>
  );
}
