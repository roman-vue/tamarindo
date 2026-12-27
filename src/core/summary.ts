import type { Clock } from "./clock.ts";
import { ValidationError } from "./errors.ts";
import type { Note, NotesService } from "./notes.ts";
import type { Pomodoro, PomodorosService } from "./pomodoros.ts";
import type { Task, TasksService } from "./tasks.ts";
import { isLocalDate, localDateOf, utcRange, validateTimeZone } from "./time-zone.ts";
import type { WorkdayService, WorkTotals } from "./workday.ts";

export interface DaySummary {
  /** Local date, as YYYY-MM-DD. */
  date: string;
  timeZone: string;
  /** Notes created that day, without the archived ones. Newest first. */
  notes: Note[];
  /** Pomodoros finished that day, oldest first. */
  pomodoros: Pomodoro[];
  /** Done that day, oldest first. */
  tasksDone: Task[];
  /** Created that day or before, and still pending now. Newest first. */
  tasksPending: Task[];
  /** Null when workday tracking is off. */
  work: WorkTotals | null;
}

export type SummaryService = ReturnType<typeof createSummaryService>;

export function createSummaryService(
  notes: NotesService,
  pomodoros: PomodorosService,
  workday: WorkdayService,
  tasks: TasksService,
  timeZone: string,
  clock: Clock = () => new Date(),
) {
  validateTimeZone(timeZone);

  return {
    /** Uses the current local day if there is no date. */
    ofDay(date = localDateOf(clock().getTime(), timeZone)): DaySummary {
      if (!isLocalDate(date)) {
        throw new ValidationError("The summary date must be a real date, as YYYY-MM-DD");
      }
      const { start, end } = utcRange(date, date, timeZone);
      return {
        date,
        timeZone,
        notes: notes.createdBetween(start, end),
        pomodoros: pomodoros.finishedBetween(start, end),
        tasksDone: tasks.doneBetween(start, end),
        tasksPending: tasks.list("pending").filter(({ createdAt }) => createdAt < end),
        work: workday.status().enabled ? workday.totalsOf(date) : null,
      };
    },
  };
}
