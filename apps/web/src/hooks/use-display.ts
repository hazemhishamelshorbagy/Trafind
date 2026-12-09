/**
 * What: The light or dark theme and the full-screen state, with ways to change them.
 * Why: Both live outside React, in the page and the browser, so React must follow them.
 */
import { useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY, type Theme } from "@/lib/theme";

const THEME_CHANGED = "office-theme-changed";
const DARK = "(prefers-color-scheme: dark)";

function subscribeToTheme(notify: () => void) {
  const system = window.matchMedia(DARK);
  system.addEventListener("change", notify);
  window.addEventListener(THEME_CHANGED, notify);
  return () => {
    system.removeEventListener("change", notify);
    window.removeEventListener(THEME_CHANGED, notify);
  };
}

function readTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  return chosen === "light" || chosen === "dark"
    ? chosen
    : window.matchMedia(DARK).matches
      ? "dark"
      : "light";
}

function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
  window.dispatchEvent(new Event(THEME_CHANGED));
}

/** The user's choice, or the device's theme until they choose. Null on the server. */
export function useTheme(): [Theme | null, (theme: Theme) => void] {
  return [useSyncExternalStore(subscribeToTheme, readTheme, () => null), setTheme];
}

function subscribeToFullScreen(notify: () => void) {
  document.addEventListener("fullscreenchange", notify);
  return () => document.removeEventListener("fullscreenchange", notify);
}

function readFullScreen() {
  return !document.fullscreenEnabled ? "unavailable" : document.fullscreenElement ? "on" : "off";
}

async function toggleFullScreen() {
  try {
    await (document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen());
  } catch {
    // The browser may refuse; the page simply stays as it is.
  }
}

/** Full screen covers the whole page, so it stays on while moving between rooms. */
export function useFullScreen(): ["on" | "off" | "unavailable", () => Promise<void>] {
  return [
    useSyncExternalStore(subscribeToFullScreen, readFullScreen, () => "unavailable" as const),
    toggleFullScreen,
  ];
}
