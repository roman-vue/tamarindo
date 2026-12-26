import { z } from "zod";
import { SESSION_KINDS } from "../core/workday.ts";

// Only shapes and types. Limits and other rules belong to the services.
// Unknown fields are rejected, so a typo is not ignored in silence.

export const idParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/, "Must be a positive whole number")
    .transform(Number),
});

const tags = z.array(z.string());

export const listNotesQuery = z.strictObject({ q: z.exactOptional(z.string()) });

export const createNoteBody = z.strictObject({
  content: z.string(),
  tags: z.exactOptional(tags),
});

export const updateNoteBody = z.strictObject({
  content: z.exactOptional(z.string()),
  tags: z.exactOptional(tags),
});

export const startPomodoroBody = z.strictObject({
  task: z.string(),
  plannedMinutes: z.exactOptional(z.number()),
});

export const startWorkBody = z.strictObject({ kind: z.exactOptional(z.enum(SESSION_KINDS)) });

export const finishWorkBody = z.strictObject({ endedAt: z.exactOptional(z.string()) });

export const scheduleBody = z.strictObject({
  schedule: z.array(
    z.strictObject({ weekday: z.number(), startTime: z.string(), endTime: z.string() }),
  ),
});

export const overtimeQuery = z.strictObject({ from: z.string(), to: z.string() });
