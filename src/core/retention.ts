import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { ConflictError, ValidationError } from "./errors.ts";
import { addDays, localDateOf, startOfDay, startOfWeek, validateTimeZone } from "./time-zone.ts";

/** Complete weeks before the current one. Null is forever. */
export const RETENTION_WEEKS = [4, 8, 26, null] as const;
export type RetentionWeeks = (typeof RETENTION_WEEKS)[number];
export const DEFAULT_RETENTION: RetentionWeeks = 8;

/** What the user sees before saying yes. */
export interface ExpiredHistory {
  /** Local dates. The first with old data, and the first that is kept. */
  from: string;
  before: string;
  sessions: number;
  /** Finished and cancelled. */
  pomodoros: number;
  /** How many of those pomodoros were cancelled. */
  cancelled: number;
  /** Only done ones. A pending task is never old. */
  tasks: number;
}

/** Proves that the user saw exactly this. */
export type SeenExpired = Omit<ExpiredHistory, "from">;

export interface RetentionStatus {
  weeks: RetentionWeeks;
  /** Old data that waits for a yes. Null when there is none, or the user already said yes. */
  waiting: ExpiredHistory | null;
  /** False when the user answered "not now" today. */
  ask: boolean;
  /** The history before this local date was deleted. */
  deletedBefore: string | null;
}

export interface RetentionSettings {
  weeks: RetentionWeeks;
  /** Whether the user said yes to deleting with these weeks. */
  confirmed: boolean;
  deletedBefore: string | null;
  /** The local date of the last "not now". */
  postponedOn: string | null;
}

export interface RetentionRepository {
  /** Undefined for what was never saved. */
  read(): { [Key in keyof RetentionSettings]: RetentionSettings[Key] | undefined };
  /** Sessions, pomodoros and tasks that ended before a UTC date. An active one has no end. */
  countEndedBefore(end: string): {
    sessions: number;
    pomodoros: number;
    cancelled: number;
    tasks: number;
    /** UTC. */
    firstDate: string | null;
  };
  /** Saves the settings and deletes what countEndedBefore counts, or does nothing if it fails. */
  save(settings: Partial<RetentionSettings>, deleteBefore?: string): void;
}

export type RetentionService = ReturnType<typeof createRetentionService>;

/** Deletes old history, but never before the user says yes to it. */
export function createRetentionService(
  repository: RetentionRepository,
  timeZone: string,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
) {
  validateTimeZone(timeZone);
  const today = () => localDateOf(clock().getTime(), timeZone);
  const toUtc = (date: string) => new Date(startOfDay(date, timeZone)).toISOString();

  function settings(): RetentionSettings {
    const saved = repository.read();
    return {
      weeks: saved.weeks === undefined ? DEFAULT_RETENTION : saved.weeks,
      confirmed: saved.confirmed ?? false,
      deletedBefore: saved.deletedBefore ?? null,
      postponedOn: saved.postponedOn ?? null,
    };
  }

  function findExpired(weeks: RetentionWeeks): ExpiredHistory | null {
    if (weeks === null) return null;
    const before = addDays(startOfWeek(today()), -7 * weeks);
    const { firstDate, ...counts } = repository.countEndedBefore(toUtc(before));
    if (firstDate === null) return null;
    return { from: localDateOf(Date.parse(firstDate), timeZone), before, ...counts };
  }

  function status(): RetentionStatus {
    const { weeks, confirmed, deletedBefore, postponedOn } = settings();
    const waiting = confirmed ? null : findExpired(weeks);
    return { weeks, waiting, ask: waiting !== null && postponedOn !== today(), deletedBefore };
  }

  function deleteExpired({ before }: ExpiredHistory, changes: Partial<RetentionSettings>): void {
    const { deletedBefore } = settings();
    const last = deletedBefore !== null && deletedBefore > before ? deletedBefore : before;
    repository.save({ ...changes, deletedBefore: last }, toUtc(before));
    onChange("history");
  }

  return {
    status,

    /** What a choice would delete now. Changes nothing. */
    preview(weeks: number | null): ExpiredHistory | null {
      return findExpired(validateWeeks(weeks));
    },

    /**
     * Changes the time, or says yes to the current one. If that deletes
     * something, it needs what the user saw. Without it, nothing changes.
     */
    choose({ weeks, seen }: { weeks: number | null; seen?: SeenExpired }): RetentionStatus {
      const chosen = validateWeeks(weeks);
      const current = settings();
      const isShorter = (chosen ?? Infinity) < (current.weeks ?? Infinity);
      const expired = findExpired(chosen);

      if (seen) {
        if (!expired || !isSame(expired, seen)) {
          throw new ConflictError("The old history changed. The user must see it again");
        }
        deleteExpired(expired, { weeks: chosen, confirmed: true });
      } else if (isShorter && expired) {
        throw new ConflictError("This deletes history. The user must confirm it first");
      } else if (chosen !== current.weeks) {
        // The yes was for a longer time, so the first deletion asks again.
        const confirmed = current.confirmed && !isShorter;
        repository.save({ weeks: chosen, confirmed });
        onChange("history");
      }
      return status();
    },

    /** Asks again another day. */
    postpone(): RetentionStatus {
      repository.save({ postponedOn: today() });
      onChange("history");
      return status();
    },

    /** Runs by itself, so it only deletes if the user said yes before. */
    deleteOld(): void {
      const { weeks, confirmed } = settings();
      if (!confirmed) return;
      const expired = findExpired(weeks);
      if (expired) deleteExpired(expired, {});
    },

    /** The UTC date before which finished things are deleted at once. Null if none are. */
    deletesBefore(): string | null {
      const { weeks, confirmed } = settings();
      if (weeks === null || !confirmed) return null;
      return toUtc(addDays(startOfWeek(today()), -7 * weeks));
    },
  };
}

function validateWeeks(weeks: number | null): RetentionWeeks {
  const known = RETENTION_WEEKS.find((candidate) => candidate === weeks);
  if (known === undefined) throw new ValidationError("The weeks must be 4, 8, 26 or null");
  return known;
}

function isSame(expired: ExpiredHistory, seen: SeenExpired): boolean {
  return (
    expired.before === seen.before &&
    expired.sessions === seen.sessions &&
    expired.pomodoros === seen.pomodoros &&
    expired.cancelled === seen.cancelled &&
    expired.tasks === seen.tasks
  );
}
