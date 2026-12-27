import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { ConflictError, NotFoundError, ValidationError } from "./errors.ts";
import {
  advance,
  minutesOf,
  nextPosition,
  secondsLeft,
  type ActiveRoutine,
  type CurrentRoutine,
  type SeenStep,
} from "./rounds.ts";
import type { RoutineInput } from "./routines.ts";
import { normalizeTask } from "./tasks.ts";

/** The name of a pomodoro without a routine. No routine can be called like this. */
export const FREE_POMODORO = "free";
export const DEFAULT_MINUTES = 25;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 180;

export type PomodoroStatus = "active" | "finished" | "cancelled";

// All dates are UTC ISO 8601 strings.
export interface Pomodoro {
  id: number;
  /** The name of its routine, or FREE_POMODORO. Null in old ones, which did not save it. */
  routine: string | null;
  plannedMinutes: number;
  startedAt: string;
  endedAt: string | null;
  status: PomodoroStatus;
}

export interface CurrentPomodoro extends Pomodoro {
  remainingSeconds: number;
}

export interface StartPomodoroInput {
  /** It is added to the pending tasks. */
  task?: string;
  plannedMinutes?: number;
  /** The name of a routine. It brings its own minutes. */
  routine?: string;
}

/** Everything that one action changes. It is saved complete or not at all. */
export interface PomodoroChanges {
  ended?: Pomodoro | null;
  started?: Omit<Pomodoro, "id"> | null;
  /** Null removes the routine in progress. */
  routine?: ActiveRoutine | null;
}

export interface PomodorosRepository {
  findActive(): Pomodoro | null;
  findLastFinished(): Pomodoro | null;
  /** Oldest first, from the start (included) to the end (excluded). */
  listFinishedBetween(start: string, end: string): Pomodoro[];
  /** When the closest finished ones ended. The date itself only counts as "from". */
  lastFinishedBefore(date: string): string | null;
  firstFinishedFrom(date: string): string | null;
  findRoutine(): ActiveRoutine | null;
  /** The name of the last routine that started, also if it was deleted. */
  lastRoutineName(): string | null;
  /** Returns the started pomodoro, if there is one. */
  save(changes: PomodoroChanges): Pomodoro | null;
}

export type PomodorosService = ReturnType<typeof createPomodorosService>;

export function createPomodorosService(
  repository: PomodorosRepository,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
  findRoutine: (name: string) => RoutineInput = noRoutines,
  addTask: (content: string) => void = () => {},
) {
  function endPomodoro(pomodoro: Pomodoro, status: "finished" | "cancelled"): Pomodoro {
    return { ...pomodoro, status, endedAt: clock().toISOString() };
  }

  function newPomodoro(routine: string, plannedMinutes: number): Omit<Pomodoro, "id"> {
    const startedAt = clock().toISOString();
    return { routine, plannedMinutes, startedAt, endedAt: null, status: "active" };
  }

  /** Starts a step of the routine, or ends the routine when there are no more. */
  function startStep(ended: Pomodoro | null, routine: ActiveRoutine | null): void {
    if (!routine) {
      repository.save({ ended, routine });
      onChange("routine_finished");
    } else if (routine.step === "focus") {
      const started = newPomodoro(routine.name, routine.focusMinutes);
      repository.save({ ended, started, routine });
      onChange("pomodoro_started");
    } else {
      const breakStartedAt = clock().toISOString();
      repository.save({ ended, routine: { ...routine, breakStartedAt } });
      onChange("break_started");
    }
  }

  /** Two quick clicks must not go through two steps. */
  function requireStep(seen: SeenStep) {
    const routine = repository.findRoutine();
    if (!routine) throw new NotFoundError("There is no routine in progress");
    const active = repository.findActive();
    const waiting = !active && routine.breakStartedAt === null;
    if (
      seen.round !== routine.round ||
      seen.step !== routine.step ||
      seen.waiting !== waiting
    ) {
      throw new ConflictError("The routine is already in another step");
    }
    return { routine, waiting, ended: active && endPomodoro(active, "finished") };
  }

  function currentRoutine(): CurrentRoutine | null {
    const routine = repository.findRoutine();
    if (!routine) return null;
    const { name, round, step, rounds } = routine;
    const startedAt =
      step === "focus" ? (repository.findActive()?.startedAt ?? null) : routine.breakStartedAt;
    const plannedMinutes = minutesOf(routine);
    return {
      name,
      round,
      step,
      rounds,
      waiting: startedAt === null,
      plannedMinutes,
      startedAt,
      remainingSeconds:
        startedAt === null
          ? plannedMinutes * 60
          : secondsLeft(startedAt, plannedMinutes, clock()),
      next: nextPosition(routine),
    };
  }

  return {
    start(input: StartPomodoroInput): Pomodoro {
      const task = input.task === undefined ? null : normalizeTask(input.task);
      if (input.routine !== undefined && input.plannedMinutes !== undefined) {
        throw new ValidationError("Send a routine or the planned minutes, not both");
      }
      const routine =
        input.routine === undefined ? null : beginRoutine(findRoutine(input.routine));
      const plannedMinutes =
        routine?.focusMinutes ?? validateMinutes(input.plannedMinutes ?? DEFAULT_MINUTES);
      if (repository.findActive()) {
        throw new ConflictError("There is already an active pomodoro");
      }
      if (repository.findRoutine()) {
        throw new ConflictError("There is a routine in progress. The user must cancel it first");
      }
      const started = newPomodoro(routine?.name ?? FREE_POMODORO, plannedMinutes);
      const pomodoro = repository.save({ started, routine });
      // After the pomodoro, so the task remembers where it was created.
      if (task !== null) addTask(task);
      onChange("pomodoro_started");
      return pomodoro!;
    },

    /** In a routine, it ends only the focus: the next step waits for the user. */
    finish(): Pomodoro {
      const active = repository.findActive();
      if (!active) throw new NotFoundError("There is no active pomodoro");
      const ended = endPomodoro(active, "finished");
      const routine = repository.findRoutine();
      const next = routine && advance(routine);
      repository.save({ ended, routine: next });
      onChange(routine && !next ? "routine_finished" : "pomodoro_finished");
      return ended;
    },

    /** Stops the routine too. Null if it was between two pomodoros. */
    cancel(): Pomodoro | null {
      const active = repository.findActive();
      const routine = repository.findRoutine();
      if (!active && !routine) throw new NotFoundError("There is no active pomodoro");
      // A round whose time is over was done: only the click was missing.
      const isDone =
        active && routine && secondsLeft(active.startedAt, active.plannedMinutes, clock()) === 0;
      const ended = active && endPomodoro(active, isDone ? "finished" : "cancelled");
      repository.save({ ended, routine: null });
      onChange("pomodoro_cancelled");
      return ended;
    },

    /** Starts the step that waits, or ends this one and starts the next. */
    next(seen: SeenStep): CurrentRoutine | null {
      const { routine, waiting, ended } = requireStep(seen);
      startStep(ended, waiting ? routine : advance(routine));
      return currentRoutine();
    },

    /** Goes to the round after the break. It also ends the focus before it. */
    skipBreak(seen: SeenStep): CurrentRoutine | null {
      const { routine, waiting, ended } = requireStep(seen);
      const position = routine.step === "focus" && !waiting ? advance(routine) : routine;
      if (!position || position.step === "focus") {
        throw new ConflictError("There is no break to skip");
      }
      startStep(ended, advance(position));
      return currentRoutine();
    },

    /** Only reads: a pomodoro whose time ran out stays active until the user ends it. */
    current(): CurrentPomodoro | null {
      const active = repository.findActive();
      if (!active) return null;
      const { startedAt, plannedMinutes } = active;
      return { ...active, remainingSeconds: secondsLeft(startedAt, plannedMinutes, clock()) };
    },

    /** Only reads: a break whose time ran out goes on until the user starts the next step. */
    currentRoutine,

    lastRoutineName: () => repository.lastRoutineName(),

    lastFinished(): Pomodoro | null {
      return repository.findLastFinished();
    },

    /** Finished pomodoros that ended between two UTC dates. The end is excluded. */
    finishedBetween(start: string, end: string): Pomodoro[] {
      return repository.listFinishedBetween(start, end);
    },

    lastFinishedBefore: (date: string) => repository.lastFinishedBefore(date),
    firstFinishedFrom: (date: string) => repository.firstFinishedFrom(date),
  };
}

function beginRoutine(routine: RoutineInput): ActiveRoutine {
  const { name, focusMinutes, shortBreakMinutes, longBreakMinutes, rounds } = routine;
  return {
    name,
    focusMinutes,
    shortBreakMinutes,
    longBreakMinutes,
    rounds,
    round: 1,
    step: "focus",
    breakStartedAt: null,
  };
}

function noRoutines(): never {
  throw new NotFoundError("There are no routines");
}

function validateMinutes(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    throw new ValidationError(
      `Planned minutes must be a whole number from ${MIN_MINUTES} to ${MAX_MINUTES}`,
    );
  }
  return minutes;
}
