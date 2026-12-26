import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { ConflictError, DisabledError, NotFoundError, ValidationError } from "./errors.ts";
import {
  calculateOvertime,
  calculateWorkTime,
  isOutsideSchedule,
  type Overtime,
  type OvertimeReport,
  type WorkInput,
  type WorkTime,
} from "./overtime.ts";
import { isLocalDate, utcRange, validateTimeZone } from "./time-zone.ts";

// "update" is what the user sees as "actualización".
export const SESSION_KINDS = ["normal", "update"] as const;

export type WorkSessionKind = (typeof SESSION_KINDS)[number];

// All dates are UTC ISO 8601 strings.
export interface WorkSession {
  id: number;
  kind: WorkSessionKind;
  startedAt: string;
  endedAt: string | null;
}

export interface ScheduleDay {
  /** Follows Date.getDay(): 0 is Sunday. */
  weekday: number;
  /** Local times, as HH:MM. */
  startTime: string;
  endTime: string;
}

export interface WorkdayStatus {
  enabled: boolean;
  /** Kept while tracking is off. Empty if the user never gave one. */
  schedule: ScheduleDay[];
}

export interface StartWorkInput {
  kind?: WorkSessionKind;
}

export interface FinishWorkInput {
  /** ISO 8601 with "Z" or an offset. Defaults to the current time. */
  endedAt?: string;
}

export interface OvertimeRange {
  /** Local dates as YYYY-MM-DD, both included. */
  from: string;
  to: string;
}

export interface WorkTotals {
  worked: WorkTime;
  /** The part of the worked time that is outside the schedule. */
  overtime: Overtime;
}

export interface WorkdayRepository {
  isEnabled(): boolean;
  /** Whether the user ever turned tracking on or off. */
  isAnswered(): boolean;
  /** Saves the schedule and turns tracking on, or does nothing if it fails. */
  enable(schedule: ScheduleDay[]): void;
  disable(): void;
  /** Ordered by weekday. */
  getSchedule(): ScheduleDay[];
  replaceSchedule(schedule: ScheduleDay[]): void;
  insertSession(session: Omit<WorkSession, "id">): WorkSession;
  findActiveSession(): WorkSession | null;
  /** Sessions with some time between both UTC dates, including the active one. */
  listSessionsBetween(start: string, end: string): WorkSession[];
  saveSession(session: WorkSession): void;
}

export type WorkdayService = ReturnType<typeof createWorkdayService>;

export function createWorkdayService(
  repository: WorkdayRepository,
  timeZone: string,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
) {
  validateTimeZone(timeZone);

  function requireEnabled(): void {
    if (!repository.isEnabled()) {
      throw new DisabledError("Workday tracking is off. Turn it on with a schedule first");
    }
  }

  function status(): WorkdayStatus {
    return { enabled: repository.isEnabled(), schedule: repository.getSchedule() };
  }

  function workBetween({ from, to }: OvertimeRange): WorkInput {
    if (!isLocalDate(from) || !isLocalDate(to)) {
      throw new ValidationError("Report dates must be real dates, as YYYY-MM-DD");
    }
    if (from > to) throw new ValidationError("The first date must not be after the last one");

    const { start, end } = utcRange(from, to, timeZone);
    const sessions = repository.listSessionsBetween(start, end);
    return { sessions, schedule: repository.getSchedule(), from, to, timeZone, now: clock() };
  }

  return {
    /** Works even when tracking is off. */
    status,

    /** False until the user decides whether to track the workday. */
    isAnswered(): boolean {
      return repository.isAnswered();
    },

    /** Saves that the user does not want tracking, so nobody asks again. */
    decline(): WorkdayStatus {
      if (repository.isEnabled()) throw new ConflictError("Workday tracking is already on");
      repository.disable();
      onChange("workday");
      return status();
    },

    enable(schedule: ScheduleDay[]): WorkdayStatus {
      const normalized = normalizeSchedule(schedule);
      if (repository.isEnabled()) throw new ConflictError("Workday tracking is already on");
      repository.enable(normalized);
      onChange("workday");
      return status();
    },

    disable(): WorkdayStatus {
      requireEnabled();
      if (repository.findActiveSession()) {
        throw new ConflictError("Finish the active work session before turning tracking off");
      }
      repository.disable();
      onChange("workday");
      return status();
    },

    setSchedule(schedule: ScheduleDay[]): WorkdayStatus {
      requireEnabled();
      repository.replaceSchedule(normalizeSchedule(schedule));
      onChange("workday");
      return status();
    },

    start(input: StartWorkInput = {}): WorkSession {
      requireEnabled();
      const kind = validateKind(input.kind ?? "normal");
      if (repository.findActiveSession()) {
        throw new ConflictError("There is already an active work session");
      }
      const session = repository.insertSession({
        kind,
        startedAt: clock().toISOString(),
        endedAt: null,
      });
      onChange("workday");
      return session;
    },

    finish(input: FinishWorkInput = {}): WorkSession {
      requireEnabled();
      const active = repository.findActiveSession();
      if (!active) throw new NotFoundError("There is no active work session");

      const now = clock();
      const end = input.endedAt === undefined ? now : parseDate(input.endedAt);
      if (end.getTime() <= Date.parse(active.startedAt)) {
        throw new ValidationError("The end must be after the start of the session");
      }
      if (end > now) throw new ValidationError("The end cannot be in the future");

      const finished: WorkSession = { ...active, endedAt: end.toISOString() };
      repository.saveSession(finished);
      onChange("workday");
      return finished;
    },

    current(): WorkSession | null {
      requireEnabled();
      return repository.findActiveSession();
    },

    /** Uses the current schedule, also for past days. */
    overtimeReport(range: OvertimeRange): OvertimeReport {
      requireEnabled();
      return calculateOvertime(workBetween(range));
    },

    /** Work time and overtime of one local day. An active session counts up to now. */
    totalsOf(date: string): WorkTotals {
      requireEnabled();
      const work = workBetween({ from: date, to: date });
      return { worked: calculateWorkTime(work), overtime: calculateOvertime(work).total };
    },

    /** Whether the current time is outside the schedule, with or without a session. */
    isOutsideSchedule(): boolean {
      requireEnabled();
      return isOutsideSchedule(clock(), repository.getSchedule(), timeZone);
    },
  };
}

function validateKind(kind: WorkSessionKind): WorkSessionKind {
  if (!SESSION_KINDS.includes(kind)) {
    throw new ValidationError(`Session kind must be one of: ${SESSION_KINDS.join(", ")}`);
  }
  return kind;
}

function normalizeSchedule(schedule: ScheduleDay[]): ScheduleDay[] {
  if (schedule.length === 0) {
    throw new ValidationError("The schedule needs at least one day");
  }
  const weekdays = new Set<number>();
  for (const { weekday, startTime, endTime } of schedule) {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new ValidationError("Weekday must be a whole number from 0 (Sunday) to 6");
    }
    if (weekdays.has(weekday)) throw new ValidationError(`Weekday ${weekday} is repeated`);
    weekdays.add(weekday);
    if (!isLocalTime(startTime) || !isLocalTime(endTime)) {
      throw new ValidationError("Schedule times must be HH:MM, from 00:00 to 23:59");
    }
    // HH:MM strings sort in time order.
    if (endTime <= startTime) {
      throw new ValidationError("The schedule end must be after its start");
    }
  }
  return schedule.toSorted((a, b) => a.weekday - b.weekday);
}

function isLocalTime(text: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

// Requires an offset: without it, Date would use the computer's time zone.
function parseDate(text: string): Date {
  const format = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
  const match = format.exec(text);
  const date = new Date(text);
  if (!match?.[1] || !isLocalDate(match[1]) || Number.isNaN(date.getTime())) {
    throw new ValidationError('The end must be an ISO 8601 date with "Z" or an offset');
  }
  return date;
}
