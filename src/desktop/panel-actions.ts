import { z } from "zod";
import { NOTE_STATUSES, type Note } from "../core/notes.ts";
import { SESSION_KINDS } from "../core/workday.ts";
import { scheduleBody } from "../server/validation.ts";
import { ApiError, type ApiClient } from "./api-client.ts";
import { action, type Action } from "./ipc.ts";
import type { Messages, PanelErrors } from "./messages.ts";
import type { ListedNote, PanelData, PanelNote, StartWorkResult } from "./panel-contract.ts";
import { loadPanelData } from "./panel-data.ts";

const MAX_SHOWN_NOTES = 5;
const MAX_NOTE_LENGTH = 10_000;
const MAX_TASK_LENGTH = 200;

export interface PanelActionsOptions {
  api: ApiClient;
  locale: string;
  messages: Messages;
  timeZone: string;
  /** The session that was already open when the app started. */
  unansweredSessionId: number | null;
  fit(height: number): void;
  setWide(wide: boolean): void;
  close(): void;
  now?: () => Date;
}

/** One action for each thing that the panel can do. The rules are in the server. */
export function createPanelActions(options: PanelActionsOptions): Record<string, Action> {
  const { api, locale, messages, timeZone, now = () => new Date() } = options;
  const nothing = z.undefined();
  const noteId = z.int().positive();
  const noteText = z.string().max(MAX_NOTE_LENGTH);
  const { schedule } = scheduleBody.shape;
  // Outlives the panel window, but never reaches the disk.
  let draft = "";
  let { unansweredSessionId } = options;

  return {
    "panel:load": action(nothing, async (): Promise<PanelData> => {
      const data = await loadPanelData(api, { timeZone, now: now(), unansweredSessionId });
      return { ...data, locale, texts: messages.panel, draft };
    }),

    "panel:find-notes": action(noteText, async (text) => {
      const notes = await api.findNotes("pending", text);
      return notes
        .slice(0, MAX_SHOWN_NOTES)
        .map(({ id, content }): PanelNote => ({ id, content }));
    }),
    "panel:create-note": action(noteText, async (content) => {
      await api.createNote(content);
      draft = "";
    }),
    "panel:list-notes": action(
      z.strictObject({ status: z.enum(NOTE_STATUSES), text: noteText }),
      async ({ status, text }) => (await api.findNotes(status, text)).map(toListedNote),
    ),
    "panel:update-note": action(
      z.strictObject({ id: noteId, content: noteText }),
      async ({ id, content }) => {
        await api.updateNote(id, content);
      },
    ),
    "panel:mark-note-done": action(noteId, async (id) => {
      await api.markNoteDone(id);
    }),
    "panel:mark-note-pending": action(noteId, async (id) => {
      await api.markNotePending(id);
    }),
    "panel:archive-note": action(noteId, async (id) => {
      await api.archiveNote(id);
    }),
    "panel:restore-note": action(noteId, async (id) => {
      await api.restoreNote(id);
    }),
    "panel:save-draft": action(noteText, (text) => {
      draft = text;
    }),

    "panel:start-pomodoro": action(
      z.strictObject({ task: z.string().max(MAX_TASK_LENGTH), plannedMinutes: z.number() }),
      async (input) => {
        await api.startPomodoro(input);
      },
    ),
    "panel:finish-pomodoro": action(nothing, async () => {
      await api.finishPomodoro();
    }),
    "panel:cancel-pomodoro": action(nothing, async () => {
      await api.cancelPomodoro();
    }),

    "panel:start-work": action(
      z.enum(SESSION_KINDS).nullable(),
      async (kind): Promise<StartWorkResult> => {
        // Asks the server now: the schedule may have ended with the panel open.
        if (kind === null && (await api.state()).workday.outsideSchedule) return "ask";
        await api.startWork(kind ?? "normal");
        return "started";
      },
    ),
    "panel:finish-work": action(nothing, async () => {
      await api.finishWork();
    }),
    "panel:finish-work-at": action(z.iso.datetime(), async (endedAt) => {
      await api.finishWork(endedAt);
      unansweredSessionId = null;
    }),
    "panel:keep-working": action(nothing, () => {
      unansweredSessionId = null;
    }),

    "panel:decline-workday": action(nothing, async () => {
      await api.declineWorkday();
    }),
    "panel:enable-workday": action(schedule, async (days) => {
      await api.enableWorkday(days);
    }),
    "panel:save-schedule": action(schedule, async (days) => {
      await api.saveSchedule(days);
    }),
    "panel:disable-workday": action(nothing, async () => {
      await api.disableWorkday();
    }),

    "panel:fit": action(z.int().min(1).max(10_000), options.fit),
    "panel:set-wide": action(z.boolean(), options.setWide),
    "panel:close": action(nothing, options.close),
  };
}

function toListedNote({ id, content, tags, createdAt, doneAt, archivedAt }: Note): ListedNote {
  return { id, content, tags, date: archivedAt ?? doneAt ?? createdAt };
}

const INVALID: Record<string, keyof PanelErrors> = {
  "panel:create-note": "invalidNote",
  "panel:update-note": "invalidNote",
  "panel:start-pomodoro": "invalidPomodoro",
  "panel:finish-work-at": "invalidEnd",
  "panel:enable-workday": "invalidSchedule",
  "panel:save-schedule": "invalidSchedule",
};

const CONFLICTS: Record<string, keyof PanelErrors> = {
  "panel:start-pomodoro": "pomodoroActive",
  "panel:update-note": "noteArchived",
  "panel:mark-note-done": "noteArchived",
  "panel:mark-note-pending": "noteArchived",
  "panel:start-work": "workActive",
  "panel:disable-workday": "finishWorkFirst",
};

/** Null when the problem is not the user's, so it is worth a line in the log. */
export function explainPanelError(channel: string, error: unknown): keyof PanelErrors | null {
  if (error instanceof z.ZodError) return INVALID[channel] ?? null;
  if (!(error instanceof ApiError)) return null;
  if (error.code === "VALIDATION_ERROR") return INVALID[channel] ?? null;
  if (error.code === "CONFLICT") return CONFLICTS[channel] ?? null;
  if (error.code === "NOT_FOUND") return "notActive";
  return null;
}
