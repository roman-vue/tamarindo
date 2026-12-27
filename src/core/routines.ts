import { ignoreChanges, type OnChange } from "./changes.ts";
import { ConflictError, NotFoundError, ValidationError } from "./errors.ts";
import { foldText } from "./text.ts";

export const MIN_FOCUS_MINUTES = 1;
export const MAX_FOCUS_MINUTES = 180;
export const MAX_BREAK_MINUTES = 60;
export const MAX_ROUNDS = 12;
export const MAX_NAME_LENGTH = 40;
// On screen they mean one pomodoro without a routine.
const RESERVED_NAMES = ["libre", "free"];

export interface RoutineInput {
  name: string;
  focusMinutes: number;
  /** Between rounds. Zero means no break. */
  shortBreakMinutes: number;
  /** After the last round. Zero means no break. */
  longBreakMinutes: number;
  rounds: number;
}

export interface Routine extends RoutineInput {
  id: number;
}

export interface RoutinesRepository {
  /** Oldest first. */
  list(): Routine[];
  insert(routine: RoutineInput): Routine;
  update(routine: Routine): void;
  remove(id: number): void;
}

export type RoutinesService = ReturnType<typeof createRoutinesService>;

export function createRoutinesService(
  repository: RoutinesRepository,
  onChange: OnChange = ignoreChanges,
) {
  function requireRoutine(id: number): Routine {
    const routine = repository.list().find((candidate) => candidate.id === id);
    if (!routine) throw new NotFoundError(`Routine ${id} does not exist`);
    return routine;
  }

  function validate(input: RoutineInput, ownId?: number): RoutineInput {
    const name = input.name.trim();
    if (name === "" || name.length > MAX_NAME_LENGTH) {
      throw new ValidationError(`The routine name must have from 1 to ${MAX_NAME_LENGTH} characters`);
    }
    checkNumber("Focus minutes", input.focusMinutes, MIN_FOCUS_MINUTES, MAX_FOCUS_MINUTES);
    checkNumber("Short break minutes", input.shortBreakMinutes, 0, MAX_BREAK_MINUTES);
    checkNumber("Long break minutes", input.longBreakMinutes, 0, MAX_BREAK_MINUTES);
    checkNumber("Rounds", input.rounds, 1, MAX_ROUNDS);
    const taken = repository.list().some((other) => other.id !== ownId && isSame(other.name, name));
    if (taken || RESERVED_NAMES.includes(foldText(name))) {
      throw new ConflictError("That routine name is already in use");
    }
    const { focusMinutes, shortBreakMinutes, longBreakMinutes, rounds } = input;
    return { name, focusMinutes, shortBreakMinutes, longBreakMinutes, rounds };
  }

  return {
    list: () => repository.list(),

    create(input: RoutineInput): Routine {
      const routine = repository.insert(validate(input));
      onChange("routines");
      return routine;
    },

    update(id: number, input: RoutineInput): Routine {
      requireRoutine(id);
      const routine = { id, ...validate(input, id) };
      repository.update(routine);
      onChange("routines");
      return routine;
    },

    remove(id: number): void {
      requireRoutine(id);
      repository.remove(id);
      onChange("routines");
    },

    /** Ignores case and accents: the name may come from an AI. */
    findByName(name: string): Routine {
      const routines = repository.list();
      const routine = routines.find((candidate) => isSame(candidate.name, name.trim()));
      if (routine) return routine;
      const names = routines.map((candidate) => candidate.name).join(", ") || "none";
      throw new NotFoundError(`There is no routine with that name. Routines: ${names}`);
    },
  };
}

function isSame(a: string, b: string): boolean {
  return foldText(a) === foldText(b);
}

function checkNumber(label: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${label} must be a whole number from ${min} to ${max}`);
  }
}
