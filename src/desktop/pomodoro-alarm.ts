import type { CurrentPomodoro } from "../core/pomodoros.ts";
import type { CurrentRoutine } from "../core/rounds.ts";

/** What ended: "routine" is its last step, no matter which one. */
export type AlarmKind = "pomodoro" | "focus" | "break" | "routine";

export interface PomodoroAlarmOptions {
  /** Reads the state again, which calls update with fresh data. */
  refresh(): void;
  ring(kind: AlarmKind): void;
}

export type PomodoroAlarm = ReturnType<typeof createPomodoroAlarm>;

/** Has one timer while a pomodoro or a break is running, and none the rest of the time. */
export function createPomodoroAlarm({ refresh, ring }: PomodoroAlarmOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rungKey: string | undefined;

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  return {
    /** Call it with every new state. Rings once for each pomodoro and each break. */
    update(pomodoro: CurrentPomodoro | null, routine: CurrentRoutine | null = null): void {
      stop();
      // A step that waits has no time to measure.
      const running = pomodoro ?? (routine?.waiting ? null : routine);
      if (!running) return;
      const key = pomodoro ? `pomodoro ${pomodoro.id}` : `break ${running.startedAt}`;
      if (key === rungKey) return;
      if (running.remainingSeconds > 0) {
        // It asks before ringing: the step may have ended by then.
        timer = setTimeout(refresh, running.remainingSeconds * 1000);
        return;
      }
      rungKey = key;
      ring(kindOf(routine));
    },
    stop,
  };
}

function kindOf(routine: CurrentRoutine | null): AlarmKind {
  if (!routine) return "pomodoro";
  if (!routine.next) return "routine";
  return routine.step === "focus" ? "focus" : "break";
}
