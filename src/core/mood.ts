import type { WorkSession } from "./workday.ts";

const MINUTE_MS = 60_000;
const HAPPY_MS = 30 * MINUTE_MS;
const SAD_MS = 3 * 60 * MINUTE_MS;

export type Mood = "calm" | "happy" | "tired" | "sad";

export interface MoodInput {
  now: Date;
  hasActivePomodoro: boolean;
  /** Only while the break runs, not while it waits for the user. */
  isOnBreak: boolean;
  /** When the last finished pomodoro ended. Cancelled ones do not count. */
  lastFinishedAt: string | null;
  /** Always null when workday tracking is off. */
  session: WorkSession | null;
  isOutsideSchedule: boolean;
}

/** The first rule that matches wins, so their order matters. */
export function calculateMood(input: MoodInput): Mood {
  const { now, hasActivePomodoro, isOnBreak, lastFinishedAt, session, isOutsideSchedule } = input;
  const finishedAt = lastFinishedAt === null ? -Infinity : Date.parse(lastFinishedAt);
  // Update work was planned, so it never makes Tamarindo tired or sad.
  const normalSession = session?.kind === "normal" ? session : null;

  if (normalSession && isOutsideSchedule) return "tired";
  if (now.getTime() - finishedAt <= HAPPY_MS) return "happy";
  if (normalSession && !hasActivePomodoro && !isOnBreak) {
    const lastFocus = Math.max(Date.parse(normalSession.startedAt), finishedAt);
    if (now.getTime() - lastFocus > SAD_MS) return "sad";
  }
  return "calm";
}
