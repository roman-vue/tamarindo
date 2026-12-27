import type { Clock } from "./clock.ts";
import { ValidationError } from "./errors.ts";
import type { Pomodoro, PomodorosService } from "./pomodoros.ts";
import type { Task, TasksService } from "./tasks.ts";
import {
  addDays,
  isLocalDate,
  localDateOf,
  startOfWeek,
  utcRange,
  validateTimeZone,
} from "./time-zone.ts";
import type { DateRange, WorkdayService, WorkSessionKind } from "./workday.ts";

// All dates with a time are UTC ISO 8601 strings.
export interface HistoryPomodoro {
  id: number;
  /** Like in Pomodoro. */
  routine: string | null;
  startedAt: string;
  endedAt: string;
  /** The real time, up to the planned one: a forgotten pomodoro is not hours of focus. */
  focusMs: number;
}

/** The part of a session inside one day. */
export interface HistorySession {
  id: number;
  kind: WorkSessionKind;
  /** The complete session, to correct it. */
  startedAt: string;
  /** Null while it is active. */
  endedAt: string | null;
  edited: boolean;
  partStart: string;
  partEnd: string;
  workedMs: number;
  overtimeMs: number;
}

export interface HistoryTotals {
  pomodoros: number;
  focusMs: number;
  workedMs: number;
  normalOvertimeMs: number;
  updateOvertimeMs: number;
}

export interface HistoryDay {
  /** Local date, as YYYY-MM-DD. */
  date: string;
  /** Oldest first, on the day they ended. */
  pomodoros: HistoryPomodoro[];
  sessions: HistorySession[];
  /** Oldest first, on the day they were done. */
  tasks: Task[];
  totals: HistoryTotals;
}

export interface History extends DateRange {
  timeZone: string;
  /** Only days with something, oldest first. */
  days: HistoryDay[];
  totals: HistoryTotals;
}

export interface HistoryWeek extends History {
  /** The Monday of the closest earlier week with data. */
  previous: string | null;
  /** The closest later week with data, or the current one. */
  next: string | null;
}

export type HistoryService = ReturnType<typeof createHistoryService>;

/** Also shows the saved sessions while workday tracking is off. */
export function createHistoryService(
  pomodoros: PomodorosService,
  workday: WorkdayService,
  tasks: TasksService,
  timeZone: string,
  clock: Clock = () => new Date(),
) {
  validateTimeZone(timeZone);
  const weekOf = (instant: number) => startOfWeek(localDateOf(instant, timeZone));

  function between({ from, to }: DateRange): History {
    // First, because it checks the dates.
    const parts = workday.workParts({ from, to });
    const days = new Map<string, HistoryDay>();
    const totals = emptyTotals();
    const dayOf = (date: string): HistoryDay => {
      const day = days.get(date) ?? {
        date,
        pomodoros: [],
        sessions: [],
        tasks: [],
        totals: emptyTotals(),
      };
      days.set(date, day);
      return day;
    };

    for (const { date, session, start, end, workedMs, overtimeMs } of parts) {
      const day = dayOf(date);
      day.sessions.push({
        id: session.id,
        kind: session.kind,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        edited: session.editedAt !== null,
        partStart: new Date(start).toISOString(),
        partEnd: new Date(end).toISOString(),
        workedMs,
        overtimeMs,
      });
      for (const sum of [day.totals, totals]) {
        sum.workedMs += workedMs;
        sum[session.kind === "update" ? "updateOvertimeMs" : "normalOvertimeMs"] += overtimeMs;
      }
    }

    const { start, end } = utcRange(from, to, timeZone);
    for (const pomodoro of pomodoros.finishedBetween(start, end)) {
      const shown = toHistoryPomodoro(pomodoro);
      const day = dayOf(localDateOf(Date.parse(shown.endedAt), timeZone));
      day.pomodoros.push(shown);
      for (const sum of [day.totals, totals]) {
        sum.pomodoros += 1;
        sum.focusMs += shown.focusMs;
      }
    }
    for (const task of tasks.doneBetween(start, end)) {
      dayOf(localDateOf(Date.parse(task.doneAt!), timeZone)).tasks.push(task);
    }

    return {
      from,
      to,
      timeZone,
      days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
      totals,
    };
  }

  return {
    between,

    /** From Monday to Sunday. Uses the current week if there is no date. */
    week(date = localDateOf(clock().getTime(), timeZone)): HistoryWeek {
      if (!isLocalDate(date)) {
        throw new ValidationError("The history date must be a real date, as YYYY-MM-DD");
      }
      const from = startOfWeek(date);
      const to = addDays(from, 6);
      const { start, end } = utcRange(from, to, timeZone);
      const before = [
        pomodoros.lastFinishedBefore(start),
        workday.lastWorkBefore(start),
        tasks.lastDoneBefore(start),
      ];
      const after = [
        pomodoros.firstFinishedFrom(end),
        workday.firstWorkFrom(end),
        tasks.firstDoneFrom(end),
      ];
      const weeksOf = (dates: (string | null)[]) =>
        dates.flatMap((found) => (found === null ? [] : [weekOf(Date.parse(found))])).sort();
      const current = weekOf(clock().getTime());
      return {
        ...between({ from, to }),
        previous: weeksOf(before).at(-1) ?? null,
        // The user can always go back to today, even if this week is empty.
        next: from < current ? (weeksOf(after)[0] ?? current) : null,
      };
    },
  };
}

function emptyTotals(): HistoryTotals {
  return { pomodoros: 0, focusMs: 0, workedMs: 0, normalOvertimeMs: 0, updateOvertimeMs: 0 };
}

function toHistoryPomodoro({ id, routine, startedAt, ...rest }: Pomodoro): HistoryPomodoro {
  // Finished ones always have an end: the database checks it.
  const endedAt = rest.endedAt!;
  const realMs = Math.max(0, Date.parse(endedAt) - Date.parse(startedAt));
  const focusMs = Math.min(realMs, rest.plannedMinutes * 60_000);
  return { id, routine, startedAt, endedAt, focusMs };
}
