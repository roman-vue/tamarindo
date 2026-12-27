import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { NotFoundError, ValidationError } from "./errors.ts";
import { foldText } from "./text.ts";
import type { WorkSessionKind } from "./workday.ts";

export const TASK_STATUSES = ["pending", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** What was running at that moment. */
export interface TaskPlace {
  /** The name of the routine, FREE_POMODORO, or null without a pomodoro. */
  routine: string | null;
  workday: { id: number; kind: WorkSessionKind; startedAt: string } | null;
}

/** What the user does. A note is something to remember. All dates are UTC ISO 8601 strings. */
export interface Task {
  id: number;
  content: string;
  createdAt: string;
  createdIn: TaskPlace;
  /** Null while it is pending, like doneIn. */
  doneAt: string | null;
  doneIn: TaskPlace | null;
}

export interface TasksRepository {
  currentPlace(): TaskPlace;
  insert(task: Omit<Task, "id">): Task;
  findById(id: number): Task | null;
  /** The last to get that status first. */
  list(status: TaskStatus): Task[];
  /** Oldest first, from the start (included) to the end (excluded). */
  listDoneBetween(start: string, end: string): Task[];
  /** When the closest ones were done. The date itself only counts as "from". */
  lastDoneBefore(date: string): string | null;
  firstDoneFrom(date: string): string | null;
  save(task: Task): void;
  remove(id: number): void;
}

export type TasksService = ReturnType<typeof createTasksService>;

export function createTasksService(
  repository: TasksRepository,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
) {
  function getExisting(id: number): Task {
    const task = repository.findById(id);
    if (!task) throw new NotFoundError(`Task ${id} not found`);
    return task;
  }

  function save(task: Task): Task {
    repository.save(task);
    onChange("tasks");
    return task;
  }

  function insert(content: string): Task {
    return repository.insert({
      content: normalizeTask(content),
      createdAt: clock().toISOString(),
      createdIn: repository.currentPlace(),
      doneAt: null,
      doneIn: null,
    });
  }

  return {
    list: (status: TaskStatus): Task[] => repository.list(status),

    add(content: string): Task {
      const task = insert(content);
      onChange("tasks");
      return task;
    },

    /**
     * For a pomodoro that starts with a task, which reports its own change. An
     * AI may repeat a task that is already waiting.
     */
    addOnce(content: string): void {
      const text = foldText(normalizeTask(content));
      const exists = repository.list("pending").some((task) => foldText(task.content) === text);
      if (!exists) insert(content);
    },

    edit(id: number, content: string): Task {
      return save({ ...getExisting(id), content: normalizeTask(content) });
    },

    markDone(id: number): Task {
      const task = getExisting(id);
      if (task.doneAt !== null) return task;
      return save({ ...task, doneAt: clock().toISOString(), doneIn: repository.currentPlace() });
    },

    markPending(id: number): Task {
      const task = getExisting(id);
      return task.doneAt === null ? task : save({ ...task, doneAt: null, doneIn: null });
    },

    remove(id: number): void {
      getExisting(id);
      repository.remove(id);
      onChange("tasks");
    },

    /** Done between two UTC dates. The end is excluded. */
    doneBetween: (start: string, end: string) => repository.listDoneBetween(start, end),
    lastDoneBefore: (date: string) => repository.lastDoneBefore(date),
    firstDoneFrom: (date: string) => repository.firstDoneFrom(date),
  };
}

export function normalizeTask(content: string): string {
  const trimmed = content.trim();
  if (trimmed === "") throw new ValidationError("The task cannot be empty");
  return trimmed;
}
