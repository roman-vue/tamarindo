import { z } from "zod";
import { NOTE_STATUSES } from "../core/notes.ts";
import { DEFAULT_MINUTES, MAX_MINUTES, MIN_MINUTES } from "../core/pomodoros.ts";
import { STEPS } from "../core/rounds.ts";
import { TASK_STATUSES } from "../core/tasks.ts";
import { SESSION_KINDS } from "../core/workday.ts";

// Only shapes and types. Limits and other rules belong to the services.
// Unknown fields are rejected, so a typo is not ignored in silence.
// The MCP tools share some of them: the AI reads their descriptions.

export const idParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/, "Must be a positive whole number")
    .transform(Number),
});

const tags = z.array(z.string()).describe("Short labels to group notes");
const localDate = z.string().describe("Local date, as YYYY-MM-DD");

export const listNotesQuery = z.strictObject({
  q: z.exactOptional(z.string()),
  status: z.exactOptional(z.enum(NOTE_STATUSES)),
});

export const searchNotesInput = z.strictObject({
  query: z.string().describe("Text to find in the notes. Ignores case and accents"),
});

export const createNoteBody = z.strictObject({
  content: z.string().describe("Text of the note"),
  tags: z.exactOptional(tags),
});

export const updateNoteBody = z.strictObject({
  content: z.exactOptional(z.string()),
  tags: z.exactOptional(tags),
});

export const listTasksQuery = z.strictObject({ status: z.exactOptional(z.enum(TASK_STATUSES)) });

export const taskBody = z.strictObject({ content: z.string() });

export const startPomodoroBody = z.strictObject({
  task: z.exactOptional(
    z.string().describe("What the user will work on. Added to their pending tasks"),
  ),
  plannedMinutes: z.exactOptional(
    z
      .number()
      .describe(
        `Whole minutes, from ${MIN_MINUTES} to ${MAX_MINUTES}. Default: ${DEFAULT_MINUTES}`,
      ),
  ),
  routine: z.exactOptional(
    z
      .string()
      .describe("Name of a saved routine, with its own minutes and breaks. Not with plannedMinutes"),
  ),
});

/** The step on the screen, so a late or double click does nothing. */
export const seenStepBody = z.strictObject({
  round: z.number(),
  step: z.enum(STEPS),
  waiting: z.boolean(),
});

export const routineBody = z.strictObject({
  name: z.string(),
  focusMinutes: z.number(),
  shortBreakMinutes: z.number(),
  longBreakMinutes: z.number(),
  rounds: z.number(),
});

export const startWorkBody = z.strictObject({ kind: z.exactOptional(z.enum(SESSION_KINDS)) });

export const finishWorkBody = z.strictObject({ endedAt: z.exactOptional(z.string()) });

export const correctWorkBody = z.strictObject({
  startedAt: z.exactOptional(z.string()),
  endedAt: z.exactOptional(z.string()),
});

export const historyWeekQuery = z.strictObject({ date: z.exactOptional(z.string()) });

export const retentionPreviewQuery = z.strictObject({
  weeks: z
    .string()
    .regex(/^\d{1,2}$/, "Must be a whole number")
    .transform(Number),
});

/** Null weeks means forever. "seen" is what the user said yes to. */
export const retentionBody = z.strictObject({
  weeks: z.number().nullable(),
  seen: z.exactOptional(
    z.strictObject({
      before: z.string(),
      sessions: z.number(),
      pomodoros: z.number(),
      cancelled: z.number(),
      tasks: z.number(),
    }),
  ),
});

export const scheduleBody = z.strictObject({
  schedule: z.array(
    z.strictObject({ weekday: z.number(), startTime: z.string(), endTime: z.string() }),
  ),
});

export const overtimeQuery = z.strictObject({ from: localDate, to: localDate });

export const summaryQuery = z.strictObject({
  date: z.exactOptional(localDate.describe("Local date, as YYYY-MM-DD. Default: today")),
});

export const companionSizeBody = z.strictObject({ display: z.string(), scale: z.number() });

export const languageBody = z.strictObject({ language: z.string() });

export const soundBody = z.strictObject({ enabled: z.boolean() });

export const noInput = z.strictObject({});
