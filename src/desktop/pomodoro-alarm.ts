import type { CurrentPomodoro } from "../core/pomodoros.ts";

export interface PomodoroAlarmOptions {
  /** Reads the state again, which calls update with fresh data. */
  refresh(): void;
  ring(): void;
}

export type PomodoroAlarm = ReturnType<typeof createPomodoroAlarm>;

/** Has one timer while a pomodoro is running, and none the rest of the time. */
export function createPomodoroAlarm({ refresh, ring }: PomodoroAlarmOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rungId: number | undefined;

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  return {
    /** Call it with every new state. Rings once for each pomodoro. */
    update(pomodoro: CurrentPomodoro | null): void {
      stop();
      if (!pomodoro || pomodoro.id === rungId) return;
      if (pomodoro.remainingSeconds > 0) {
        // It asks before ringing: the pomodoro may have ended by then.
        timer = setTimeout(refresh, pomodoro.remainingSeconds * 1000);
        return;
      }
      rungId = pomodoro.id;
      ring();
    },
    stop,
  };
}
