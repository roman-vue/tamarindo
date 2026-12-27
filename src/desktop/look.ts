import type { CurrentState } from "../core/state.ts";

export const LOOKS = ["tired", "focus", "break", "happy", "sad", "calm"] as const;
/** How Tamarindo looks until something changes. The mood does not know about the focus or the break. */
export type Look = (typeof LOOKS)[number];

export const ONE_TIME = ["greet", "celebrate"] as const;
/** Played once over any look. */
export type OneTime = (typeof ONE_TIME)[number];

/** The first rule that matches wins, so their order matters. */
export function chooseLook({ mood, pomodoro, routine }: CurrentState): Look {
  if (mood === "tired") return "tired";
  // It is still a focus when its time runs out: only the user ends it.
  if (pomodoro) return "focus";
  const isBreak = routine !== null && routine.step !== "focus" && !routine.waiting;
  if (isBreak && routine.remainingSeconds > 0) return "break";
  return mood;
}
