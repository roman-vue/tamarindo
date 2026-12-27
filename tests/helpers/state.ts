import type { CurrentPomodoro } from "../../src/core/pomodoros.ts";
import type { CurrentRoutine } from "../../src/core/rounds.ts";
import type { CurrentState } from "../../src/core/state.ts";

export function createState(changes: Partial<CurrentState> = {}): CurrentState {
  return {
    mood: "calm",
    pomodoro: null,
    routine: null,
    workday: { enabled: false, session: null, outsideSchedule: false },
    ...changes,
  };
}

export function createPomodoro(changes: Partial<CurrentPomodoro> = {}): CurrentPomodoro {
  return {
    id: 1,
    task: "Focus",
    plannedMinutes: 25,
    startedAt: "2026-12-21T15:00:00.000Z",
    endedAt: null,
    status: "active",
    remainingSeconds: 1500,
    ...changes,
  };
}

/** A short break that is running, between rounds 1 and 2 of 4. */
export function createRoutine(changes: Partial<CurrentRoutine> = {}): CurrentRoutine {
  return {
    name: "Programar",
    task: "Focus",
    round: 1,
    step: "short_break",
    rounds: 4,
    waiting: false,
    plannedMinutes: 5,
    startedAt: "2026-12-21T15:25:00.000Z",
    remainingSeconds: 300,
    next: { round: 2, step: "focus" },
    ...changes,
  };
}
