/**
 * What: Sends robots for a walk now and then, and tells where each one is.
 * Why: Keeps the animation clock and the on/off choice out of the drawing.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { possibleWalks, positionAt, type Walk, type WalkerPosition } from "@/components/office/walking";
import type { TeamMemberId } from "@/lib/team";

const MAX_WALKERS = 3;
const SECONDS_BETWEEN_WALKS = 2.5;
const STORAGE_KEY = "office-walking";
const CHANGED = "office-walking-changed";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribe(notify: () => void) {
  const motion = window.matchMedia(REDUCED_MOTION);
  motion.addEventListener("change", notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    motion.removeEventListener("change", notify);
    window.removeEventListener(CHANGED, notify);
  };
}

function readChoice(): boolean {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the system setting still applies.
  }
  return saved === null ? !window.matchMedia(REDUCED_MOTION).matches : saved === "on";
}

/** The user's choice, or the system's motion setting until they choose. */
export function useWalkingChoice(): [boolean, (on: boolean) => void] {
  const walking = useSyncExternalStore(subscribe, readChoice, () => false);
  return [
    walking,
    (on) => {
      try {
        localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
      } catch {
        return;
      }
      window.dispatchEvent(new Event(CHANGED));
    },
  ];
}

function pick<T>(items: readonly T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

/** available is a comma-separated list, so an equal list does not restart the walks. */
export function useWalkers(walking: boolean, available: string): WalkerPosition[] {
  const [walkers, setWalkers] = useState<WalkerPosition[]>([]);

  useEffect(() => {
    if (!walking) {
      return;
    }
    const ids = available.split(",").filter(Boolean) as TeamMemberId[];
    let walks: { walk: Walk; elapsed: number }[] = [];
    let untilNext = 1;
    let last: number | undefined;
    let previous: TeamMemberId | undefined;

    function frame(time: number) {
      // A hidden tab gets no frames; don't jump ahead when it returns.
      const seconds = Math.min(0.1, (time - (last ?? time)) / 1000);
      last = time;
      untilNext -= seconds;
      walks = walks
        .map(({ walk, elapsed }) => ({ walk, elapsed: elapsed + seconds }))
        .filter(({ walk, elapsed }) => elapsed < walk.seconds);

      if (untilNext <= 0 && walks.length < MAX_WALKERS) {
        const seated = ids.filter((id) => id !== previous && !walks.some(({ walk }) => walk.id === id));
        const id = pick(seated);
        const walk = id && pick(possibleWalks(id));
        if (walk) {
          walks = [...walks, { walk, elapsed: 0 }];
          previous = walk.id;
        }
        untilNext = SECONDS_BETWEEN_WALKS;
      }
      setWalkers(walks.map(({ walk, elapsed }) => positionAt(walk, elapsed)));
      request = requestAnimationFrame(frame);
    }

    let request = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(request);
      setWalkers([]);
    };
  }, [walking, available]);

  return walkers;
}
