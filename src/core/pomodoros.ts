import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { ConflictError, NotFoundError, ValidationError } from "./errors.ts";

export const DEFAULT_MINUTES = 25;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 180;

export type PomodoroStatus = "active" | "finished" | "cancelled";

// All dates are UTC ISO 8601 strings.
export interface Pomodoro {
  id: number;
  task: string;
  plannedMinutes: number;
  startedAt: string;
  endedAt: string | null;
  status: PomodoroStatus;
}

export interface CurrentPomodoro extends Pomodoro {
  remainingSeconds: number;
}

export interface StartPomodoroInput {
  task: string;
  plannedMinutes?: number;
}

export interface PomodorosRepository {
  insert(pomodoro: Omit<Pomodoro, "id">): Pomodoro;
  findActive(): Pomodoro | null;
  findLastFinished(): Pomodoro | null;
  /** Oldest first, from the start (included) to the end (excluded). */
  listFinishedBetween(start: string, end: string): Pomodoro[];
  save(pomodoro: Pomodoro): void;
}

export type PomodorosService = ReturnType<typeof createPomodorosService>;

export function createPomodorosService(
  repository: PomodorosRepository,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
) {
  function end(status: "finished" | "cancelled"): Pomodoro {
    const active = repository.findActive();
    if (!active) throw new NotFoundError("There is no active pomodoro");
    const ended: Pomodoro = { ...active, status, endedAt: clock().toISOString() };
    repository.save(ended);
    onChange(`pomodoro_${status}`);
    return ended;
  }

  return {
    start(input: StartPomodoroInput): Pomodoro {
      const task = normalizeTask(input.task);
      const plannedMinutes = validateMinutes(input.plannedMinutes ?? DEFAULT_MINUTES);
      if (repository.findActive()) {
        throw new ConflictError("There is already an active pomodoro");
      }
      const pomodoro = repository.insert({
        task,
        plannedMinutes,
        startedAt: clock().toISOString(),
        endedAt: null,
        status: "active",
      });
      onChange("pomodoro_started");
      return pomodoro;
    },

    finish(): Pomodoro {
      return end("finished");
    },

    cancel(): Pomodoro {
      return end("cancelled");
    },

    /** Only reads: a pomodoro whose time ran out stays active until the user ends it. */
    current(): CurrentPomodoro | null {
      const active = repository.findActive();
      return active && { ...active, remainingSeconds: remainingSeconds(active, clock()) };
    },

    lastFinished(): Pomodoro | null {
      return repository.findLastFinished();
    },

    /** Finished pomodoros that ended between two UTC dates. The end is excluded. */
    finishedBetween(start: string, end: string): Pomodoro[] {
      return repository.listFinishedBetween(start, end);
    },
  };
}

function normalizeTask(task: string): string {
  const trimmed = task.trim();
  if (trimmed === "") throw new ValidationError("Pomodoro task cannot be empty");
  return trimmed;
}

function validateMinutes(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    throw new ValidationError(
      `Planned minutes must be a whole number from ${MIN_MINUTES} to ${MAX_MINUTES}`,
    );
  }
  return minutes;
}

// Rounds up, so zero means that the time is really over.
function remainingSeconds(pomodoro: Pomodoro, now: Date): number {
  const endsAt = Date.parse(pomodoro.startedAt) + pomodoro.plannedMinutes * 60_000;
  return Math.max(0, Math.ceil((endsAt - now.getTime()) / 1000));
}
