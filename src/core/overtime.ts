import { addDays, localDateOf, startOfDay, toInstant, weekdayOf } from "./time-zone.ts";
import type { ScheduleDay, WorkSession } from "./workday.ts";

export interface Overtime {
  normalMs: number;
  updateMs: number;
}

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

export interface OvertimeInput {
  sessions: WorkSession[];
  schedule: ScheduleDay[];
  /** Local dates, both included. */
  from: string;
  to: string;
  timeZone: string;
  /** Where an active session ends for now. */
  now: Date;
}

interface Interval {
  start: number;
  end: number;
}

export function calculateOvertime(input: OvertimeInput): OvertimeReport {
  const { sessions, schedule, from, to, timeZone, now } = input;
  const days = new Map<string, OvertimeDay>();
  const total: Overtime = { normalMs: 0, updateMs: 0 };

  for (const session of sessions) {
    const worked: Interval = {
      start: Date.parse(session.startedAt),
      end: session.endedAt === null ? now.getTime() : Date.parse(session.endedAt),
    };
    const firstDate = later(from, localDateOf(worked.start, timeZone));
    const lastDate = earlier(to, localDateOf(worked.end, timeZone));

    for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
      const part = intersect(worked, wholeDay(date, timeZone));
      if (duration(part) === 0) continue;

      const scheduled = scheduledInterval(date, schedule, timeZone);
      const overtime = duration(part) - (scheduled ? duration(intersect(part, scheduled)) : 0);

      const day = days.get(date) ?? { date, normalMs: 0, updateMs: 0 };
      const field = session.kind === "update" ? "updateMs" : "normalMs";
      day[field] += overtime;
      total[field] += overtime;
      days.set(date, day);
    }
  }

  return {
    from,
    to,
    days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    total,
  };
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
