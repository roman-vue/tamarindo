import type { RoutineInput } from "./routines.ts";

export const STEPS = ["focus", "short_break", "long_break"] as const;
export type Step = (typeof STEPS)[number];

export interface Position {
  round: number;
  step: Step;
}

/**
 * The routine in progress. It has its own copy of the routine, so editing or
 * deleting that one never changes it.
 */
export interface ActiveRoutine extends RoutineInput, Position {
  task: string;
  /** Null outside a break, and while a break waits for the user. */
  breakStartedAt: string | null;
}

/** The step that the user saw when they clicked. */
export interface SeenStep extends Position {
  waiting: boolean;
}

export interface CurrentRoutine extends SeenStep {
  name: string;
  task: string;
  rounds: number;
  plannedMinutes: number;
  /** Null while the step waits for the user. */
  startedAt: string | null;
  remainingSeconds: number;
  /** Null in the last step. */
  next: Position | null;
}

/** What comes after a step, or null when the routine is complete. */
export function nextPosition(routine: RoutineInput & Position): Position | null {
  const { round, step, rounds, shortBreakMinutes, longBreakMinutes } = routine;
  if (step === "long_break") return null;
  if (step === "short_break") return { round: round + 1, step: "focus" };
  if (round === rounds) return longBreakMinutes > 0 ? { round, step: "long_break" } : null;
  return shortBreakMinutes > 0
    ? { round, step: "short_break" }
    : { round: round + 1, step: "focus" };
}

/** The same routine in its next step, which waits for the user. */
export function advance(routine: ActiveRoutine): ActiveRoutine | null {
  const next = nextPosition(routine);
  return next && { ...routine, ...next, breakStartedAt: null };
}

export function minutesOf(routine: RoutineInput & Position): number {
  if (routine.step === "focus") return routine.focusMinutes;
  return routine.step === "short_break" ? routine.shortBreakMinutes : routine.longBreakMinutes;
}

/** Rounds up, so zero means that the time is really over. */
export function secondsLeft(startedAt: string, minutes: number, now: Date): number {
  const endsAt = Date.parse(startedAt) + minutes * 60_000;
  return Math.max(0, Math.ceil((endsAt - now.getTime()) / 1000));
}
