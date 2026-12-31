export type Change =
  | "notes"
  | "tasks"
  | "pomodoro_started"
  | "pomodoro_finished"
  | "pomodoro_cancelled"
  | "break_started"
  | "routine_finished"
  | "routines"
  | "workday"
  | "history"
  | "companion"
  | "language"
  | "sound";

/**
 * Called after a change is saved, no matter which client made it. It only says
 * what changed, never the data, and it must not throw.
 */
export type OnChange = (change: Change) => void;

export const ignoreChanges: OnChange = () => {};
