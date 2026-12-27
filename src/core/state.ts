import type { Clock } from "./clock.ts";
import { calculateMood, type Mood } from "./mood.ts";
import type { CurrentPomodoro, PomodorosService } from "./pomodoros.ts";
import type { CurrentRoutine } from "./rounds.ts";
import type { WorkdayService, WorkSession } from "./workday.ts";

export interface CurrentState {
  mood: Mood;
  pomodoro: CurrentPomodoro | null;
  /** Null without a routine in progress. */
  routine: CurrentRoutine | null;
  workday: {
    enabled: boolean;
    session: WorkSession | null;
    /** Always false when workday tracking is off. */
    outsideSchedule: boolean;
  };
}

export type StateService = ReturnType<typeof createStateService>;

export function createStateService(
  pomodoros: PomodorosService,
  workday: WorkdayService,
  clock: Clock = () => new Date(),
) {
  return {
    current(): CurrentState {
      const { enabled } = workday.status();
      const session = enabled ? workday.current() : null;
      const outsideSchedule = enabled && workday.isOutsideSchedule();
      const pomodoro = pomodoros.current();
      const routine = pomodoros.currentRoutine();
      const mood = calculateMood({
        now: clock(),
        hasActivePomodoro: pomodoro !== null,
        isOnBreak: routine !== null && routine.step !== "focus" && !routine.waiting,
        lastFinishedAt: pomodoros.lastFinished()?.endedAt ?? null,
        session,
        isOutsideSchedule: outsideSchedule,
      });
      return { mood, pomodoro, routine, workday: { enabled, session, outsideSchedule } };
    },
  };
}
