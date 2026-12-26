import type { Clock } from "./clock.ts";
import { calculateMood, type Mood } from "./mood.ts";
import type { CurrentPomodoro, PomodorosService } from "./pomodoros.ts";
import type { WorkdayService, WorkSession } from "./workday.ts";

export interface CurrentState {
  mood: Mood;
  pomodoro: CurrentPomodoro | null;
  workday: { enabled: boolean; session: WorkSession | null };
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
      const pomodoro = pomodoros.current();
      const mood = calculateMood({
        now: clock(),
        hasActivePomodoro: pomodoro !== null,
        lastFinishedAt: pomodoros.lastFinished()?.endedAt ?? null,
        session,
        isOutsideSchedule: enabled && workday.isOutsideSchedule(),
      });
      return { mood, pomodoro, workday: { enabled, session } };
    },
  };
}
