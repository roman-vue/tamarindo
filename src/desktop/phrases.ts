import type { Change } from "../core/changes.ts";
import type { CurrentState } from "../core/state.ts";
import type { Phrases } from "./messages.ts";

/** What Tamarindo says about a new state, or null if nothing worth saying changed. */
export function choosePhrase(
  phrases: Phrases,
  previous: CurrentState | undefined,
  state: CurrentState,
  change: Change | undefined,
  now: Date,
): string | null {
  if (change === "pomodoro_started" && state.pomodoro) {
    return phrases.pomodoroStarted(state.pomodoro.plannedMinutes);
  }
  if (change === "pomodoro_finished") return phrases.pomodoroFinished;
  if (change === "break_started" && state.routine) {
    return phrases.breakStarted(state.routine.plannedMinutes);
  }
  if (change === "routine_finished") return phrases.routineFinished;
  // Without a previous state, the app has just started and nothing changed.
  if (!previous || previous.mood === state.mood) return null;
  if (state.mood === "tired") return phrases.outsideSchedule(now);
  if (state.mood === "sad") return phrases.unfocused;
  return null;
}
