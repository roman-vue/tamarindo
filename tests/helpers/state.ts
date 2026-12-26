import type { CurrentPomodoro } from "../../src/core/pomodoros.ts";
import type { CurrentState } from "../../src/core/state.ts";

export function createState(changes: Partial<CurrentState> = {}): CurrentState {
  return {
    mood: "calm",
    pomodoro: null,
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
