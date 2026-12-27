import { addDays, localDateOf, startOfDay, toInstant, weekdayOf } from "./time-zone.ts";
import type { ScheduleDay, WorkSession, WorkSessionKind } from "./workday.ts";

export interface WorkTime {
  normalMs: number;
  updateMs: number;
}

export type Overtime = WorkTime;

export interface OvertimeDay extends Overtime {
  date: string;
}

export interface OvertimeReport {
  from: string;
  to: string;
  /** Only days with work, oldest first. A day without overtime has zeros. */
  days: OvertimeDay[];
  total: Overtime;
}

export interface WorkInput {
  sessions: WorkSession[];
  schedule: ScheduleDay[];
  /** Local dates, both included. */
  from: string;
  to: string;
  timeZone: string;
  /** Where an active session ends for now. */
  now: Date;
}

/** The time of one session inside one local day. */
export interface WorkPart {
  date: string;
  session: WorkSession;
  /** Milliseconds since the Unix epoch. */
  start: number;
  end: number;
  workedMs: number;
  overtimeMs: number;
}

interface Interval {
  start: number;
  end: number;
}

export function calculateOvertime(input: WorkInput): OvertimeReport {
  const { from, to } = input;
  const days = new Map<string, OvertimeDay>();
  const total: Overtime = { normalMs: 0, updateMs: 0 };

  for (const { date, session, overtimeMs } of splitByDay(input)) {
    const day = days.get(date) ?? { date, normalMs: 0, updateMs: 0 };
    const field = fieldOf(session.kind);
    day[field] += overtimeMs;
    total[field] += overtimeMs;
    days.set(date, day);
  }

  return {
    from,
    to,
    days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    total,
  };
}

/** All the time of the sessions, inside and outside the schedule. */
export function calculateWorkTime(input: WorkInput): WorkTime {
  const total: WorkTime = { normalMs: 0, updateMs: 0 };
  for (const { session, workedMs } of splitByDay(input)) {
    total[fieldOf(session.kind)] += workedMs;
  }
  return total;
}

/** The start of the schedule is inside it, and its end is already outside. */
export function isOutsideSchedule(now: Date, schedule: ScheduleDay[], timeZone: string): boolean {
  const instant = now.getTime();
  const scheduled = scheduledInterval(localDateOf(instant, timeZone), schedule, timeZone);
  return !scheduled || instant < scheduled.start || instant >= scheduled.end;
}

/** Leaves out the days without time. */
export function* splitByDay(input: WorkInput): Generator<WorkPart> {
  const { sessions, schedule, from, to, timeZone, now } = input;
  for (const session of sessions) {
    const worked: Interval = {
      start: Date.parse(session.startedAt),
      end: session.endedAt === null ? now.getTime() : Date.parse(session.endedAt),
    };
    const firstDate = later(from, localDateOf(worked.start, timeZone));
    const lastDate = earlier(to, localDateOf(worked.end, timeZone));

    for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
      const part = intersect(worked, wholeDay(date, timeZone));
      const workedMs = duration(part);
      if (workedMs === 0) continue;

      const scheduled = scheduledInterval(date, schedule, timeZone);
      const overtimeMs = workedMs - (scheduled ? duration(intersect(part, scheduled)) : 0);
      yield { date, session, ...part, workedMs, overtimeMs };
    }
  }
}

function fieldOf(kind: WorkSessionKind): keyof WorkTime {
  return kind === "update" ? "updateMs" : "normalMs";
}

// Not always 24 hours: the clocks may change during the day.
function wholeDay(date: string, timeZone: string): Interval {
  return { start: startOfDay(date, timeZone), end: startOfDay(addDays(date, 1), timeZone) };
}

function scheduledInterval(
  date: string,
  schedule: ScheduleDay[],
  timeZone: string,
): Interval | null {
  const day = schedule.find(({ weekday }) => weekday === weekdayOf(date));
  if (!day) return null;
  return {
    start: toInstant(date, day.startTime, timeZone),
    end: toInstant(date, day.endTime, timeZone),
  };
}

function intersect(a: Interval, b: Interval): Interval {
  return { start: Math.max(a.start, b.start), end: Math.min(a.end, b.end) };
}

function duration({ start, end }: Interval): number {
  return Math.max(0, end - start);
}

function later(a: string, b: string): string {
  return a > b ? a : b;
}

function earlier(a: string, b: string): string {
  return a < b ? a : b;
}
