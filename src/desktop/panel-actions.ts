import { z } from "zod";
import { historyToCsv } from "../core/history-csv.ts";
import { LANGUAGES } from "../core/language.ts";
import { NOTE_STATUSES, type Note } from "../core/notes.ts";
import { RETENTION_WEEKS } from "../core/retention.ts";
import { TASK_STATUSES } from "../core/tasks.ts";
import { addDays, localDateOf, startOfWeek } from "../core/time-zone.ts";
import { SESSION_KINDS, type DateRange } from "../core/workday.ts";
import { retentionBody, routineBody, scheduleBody, seenStepBody } from "../server/validation.ts";
import { AiClientError, type AiClients } from "./ai-clients/ai-clients.ts";
import { ApiError, type ApiClient } from "./api-client.ts";
import { action, type Action } from "./ipc.ts";
import type { Messages, PanelErrors } from "./messages.ts";
import type {
  EditDraft,
  ExportRange,
  ExportResult,
  HistoryData,
  ListedNote,
  PanelData,
  ShortTasks,
  StartWorkResult,
} from "./panel-contract.ts";
import { loadPanelData } from "./panel-data.ts";

const MAX_SHOWN_TASKS = 5;
const MAX_NOTE_LENGTH = 10_000;
export const REPOSITORY_URL = "https://github.com/roman-vue/tamarindo";

export interface PanelActionsOptions {
  api: ApiClient;
  ai: AiClients;
  /** Puts it in the clipboard. */
  copyText(text: string): void;
  /** The language may change while the panel is open. */
  locale(): string;
  messages(): Messages;
  timeZone: string;
  /** The session that was already open when the app started. */
  unansweredSessionId: number | null;
  dataFolder: string;
  version: string;
  /** Opens it in the browser. */
  openLink(url: string): Promise<void>;
  /** Asks where. False when the user cancels. */
  saveCsv(name: string, text: string): Promise<boolean>;
  /** The sound of the end of a pomodoro. */
  playSound(): void;
  fit(height: number): void;
  setWide(wide: boolean): void;
  close(): void;
  now?: () => Date;
}

/** One action for each thing that the panel can do. The rules are in the server. */
export function createPanelActions(options: PanelActionsOptions): Record<string, Action> {
  const { api, ai, timeZone, now = () => new Date() } = options;
  const nothing = z.undefined();
  const noteId = z.int().positive();
  const noteText = z.string().max(MAX_NOTE_LENGTH);
  const taskId = z.int().positive();
  const routineId = z.int().positive();
  const sessionId = z.int().positive();
  const weeks = z.literal([...RETENTION_WEEKS]);
  const aiClient = z.enum(["claude-code", "opencode", "codex"]);
  const { schedule } = scheduleBody.shape;
  // Outlives the panel window, but never reaches the disk.
  let draft = "";
  let editDraft: EditDraft | null = null;
  let { unansweredSessionId } = options;

  /** Null when there is nothing to export. */
  async function datesOf(range: ExportRange): Promise<DateRange | null> {
    if (range.kind === "dates") return { from: range.from, to: range.to };
    if (range.kind === "expiring") {
      const expired = range.weeks && (await api.previewRetention(range.weeks));
      return expired ? { from: expired.from, to: addDays(expired.before, -1) } : null;
    }
    const monday = startOfWeek(localDateOf(now().getTime(), timeZone));
    const from = range.kind === "this-week" ? monday : addDays(monday, -7);
    return { from, to: addDays(from, 6) };
  }

  return {
    "panel:load": action(nothing, async (): Promise<PanelData> => {
      const data = await loadPanelData(api, { timeZone, now: now(), unansweredSessionId });
      const { dataFolder, version } = options;
      const [locale, texts] = [options.locale(), options.messages().panel];
      return { ...data, dataFolder, version, locale, texts, draft, editDraft };
    }),

    "panel:load-tasks": action(z.array(taskId).max(10_000), async (touched): Promise<ShortTasks> => {
      const [pending, done] = await Promise.all([api.tasks("pending"), api.tasks("done")]);
      const isTouched = (id: number) => touched.includes(id);
      const tasks = [
        ...pending.filter(({ id }, position) => position < MAX_SHOWN_TASKS || isTouched(id)),
        ...done.filter(({ id }) => isTouched(id)),
      ];
      // By creation, so a task does not move when it is marked.
      tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      return { tasks, pending: pending.length };
    }),
    "panel:list-tasks": action(z.enum(TASK_STATUSES), (status) => api.tasks(status)),
    "panel:add-task": action(noteText, async (content) => {
      await api.addTask(content);
    }),
    "panel:edit-task": action(
      z.strictObject({ id: taskId, content: noteText }),
      async ({ id, content }) => {
        await api.editTask(id, content);
      },
    ),
    "panel:delete-task": action(taskId, async (id) => {
      await api.deleteTask(id);
    }),
    "panel:mark-task-done": action(taskId, async (id) => {
      await api.markTaskDone(id);
    }),
    "panel:mark-task-pending": action(taskId, async (id) => {
      await api.markTaskPending(id);
    }),

    "panel:create-note": action(noteText, async (content) => {
      await api.createNote(content);
      draft = "";
    }),
    "panel:list-notes": action(
      z.strictObject({
        status: z.enum(NOTE_STATUSES),
        text: noteText,
        limit: z.int().positive(),
        include: noteId.optional(),
      }),
      async ({ status, text, limit, include }) => {
        const found = await api.findNotes(status, text);
        const position = found.findIndex(({ id }) => id === include);
        const pages = Math.max(1, Math.ceil((position + 1) / limit));
        const notes = found.slice(0, pages * limit).map(toListedNote);
        return { notes, total: found.length };
      },
    ),
    "panel:update-note": action(
      z.strictObject({ id: noteId, content: noteText }),
      async ({ id, content }) => {
        await api.updateNote(id, content);
        if (editDraft?.id === id) editDraft = null;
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
    "panel:save-edit-draft": action(
      z.strictObject({ id: noteId, status: z.enum(NOTE_STATUSES), content: noteText }).nullable(),
      (edited) => {
        editDraft = edited;
      },
    ),

    "panel:start-pomodoro": action(
      z.union([
        z.strictObject({ plannedMinutes: z.number() }),
        z.strictObject({ routine: z.string() }),
      ]),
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
    "panel:next-step": action(seenStepBody, async (seen) => {
      await api.nextStep(seen);
    }),
    "panel:skip-break": action(seenStepBody, async (seen) => {
      await api.skipBreak(seen);
    }),

    "panel:create-routine": action(routineBody, async (input) => {
      await api.createRoutine(input);
    }),
    "panel:update-routine": action(
      routineBody.extend({ id: routineId }),
      async ({ id, ...input }) => {
        await api.updateRoutine(id, input);
      },
    ),
    "panel:delete-routine": action(routineId, async (id) => {
      await api.deleteRoutine(id);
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

    "panel:choose-language": action(z.enum(LANGUAGES), async (language) => {
      await api.saveLanguage(language);
    }),
    "panel:choose-sound": action(z.boolean(), async (enabled) => {
      await api.saveSound(enabled);
      // So the user knows how it sounds.
      if (enabled) options.playSound();
    }),
    "panel:open-github": action(nothing, () => options.openLink(REPOSITORY_URL)),

    "panel:load-history": action(
      z.iso.date().nullable(),
      async (date): Promise<HistoryData> => {
        const [week, settings] = await Promise.all([api.historyWeek(date), api.settings()]);
        return { week, canCorrect: settings.workday.enabled };
      },
    ),
    "panel:correct-session": action(
      z.strictObject({
        id: sessionId,
        startedAt: z.exactOptional(z.iso.datetime()),
        endedAt: z.exactOptional(z.iso.datetime()),
      }),
      async ({ id, ...input }) => {
        await api.correctSession(id, input);
      },
    ),
    "panel:delete-session": action(sessionId, async (id) => {
      await api.deleteSession(id);
    }),
    "panel:export-history": action(
      z.union([
        z.strictObject({ kind: z.enum(["this-week", "last-week"]) }),
        z.strictObject({ kind: z.literal("dates"), from: z.iso.date(), to: z.iso.date() }),
        z.strictObject({ kind: z.literal("expiring"), weeks }),
      ]),
      async (range): Promise<ExportResult> => {
        const dates = await datesOf(range);
        const csv = dates && historyToCsv(await api.history(dates), options.messages().csv);
        if (!dates || csv === null) return "empty";
        const name = `tamarindo-${dates.from}-${dates.to}.csv`;
        return (await options.saveCsv(name, csv)) ? "saved" : "cancelled";
      },
    ),
    "panel:preview-retention": action(weeks, async (chosen) =>
      chosen === null ? null : api.previewRetention(chosen),
    ),
    "panel:choose-retention": action(
      z.strictObject({ weeks, seen: retentionBody.shape.seen }),
      async (input) => {
        await api.chooseRetention(input);
      },
    ),
    "panel:postpone-retention": action(nothing, async () => {
      await api.postponeRetention();
    }),

    "panel:load-ai": action(nothing, () => ai.list()),
    "panel:plan-ai": action(
      z.strictObject({ client: aiClient, action: z.enum(["connect", "disconnect"]) }),
      (change) => ai.plan(change),
    ),
    "panel:confirm-ai": action(z.int().positive(), (planId) => ai.confirm(planId)),
    "panel:test-ai": action(aiClient, (client) => ai.test(client)),
    "panel:ai-steps": action(aiClient, (client) => ai.steps(client)),
    "panel:copy-ai-step": action(
      z.strictObject({ client: aiClient, step: z.int().min(0).max(10) }),
      async ({ client, step }) => {
        // The page chooses the step, not the text.
        const code = (await ai.steps(client))[step]?.code;
        if (!code) throw new Error("This step has nothing to copy");
        options.copyText(code);
      },
    ),
    "panel:close-ai-invitation": action(nothing, async () => {
      await api.closeAiInvitation();
    }),
    "panel:change-ai-token": action(nothing, async () => {
      await api.changeMcpToken();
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
  "panel:add-task": "invalidTask",
  "panel:edit-task": "invalidTask",
  "panel:create-note": "invalidNote",
  "panel:update-note": "invalidNote",
  "panel:start-pomodoro": "invalidPomodoro",
  "panel:create-routine": "invalidRoutine",
  "panel:update-routine": "invalidRoutine",
  "panel:finish-work-at": "invalidEnd",
  "panel:enable-workday": "invalidSchedule",
  "panel:save-schedule": "invalidSchedule",
  "panel:correct-session": "invalidSession",
  "panel:export-history": "invalidDates",
};

const CONFLICTS: Record<string, keyof PanelErrors> = {
  "panel:start-pomodoro": "pomodoroActive",
  "panel:next-step": "stepChanged",
  "panel:skip-break": "stepChanged",
  "panel:create-routine": "routineExists",
  "panel:update-routine": "routineExists",
  "panel:update-note": "noteArchived",
  "panel:mark-note-done": "noteArchived",
  "panel:mark-note-pending": "noteArchived",
  "panel:start-work": "workActive",
  "panel:disable-workday": "finishWorkFirst",
  "panel:choose-retention": "retentionChanged",
};

const MISSING: Record<string, keyof PanelErrors> = {
  "panel:edit-task": "taskMissing",
  "panel:delete-task": "taskMissing",
  "panel:mark-task-done": "taskMissing",
  "panel:mark-task-pending": "taskMissing",
  "panel:start-pomodoro": "routineMissing",
  "panel:update-routine": "routineMissing",
  "panel:delete-routine": "routineMissing",
  "panel:correct-session": "sessionMissing",
  "panel:delete-session": "sessionMissing",
};

/** Null when the problem is not the user's, so it is worth a line in the log. */
export function explainPanelError(channel: string, error: unknown): keyof PanelErrors | null {
  if (error instanceof z.ZodError) return INVALID[channel] ?? null;
  if (error instanceof AiClientError) return error.problem;
  if (!(error instanceof ApiError)) return null;
  if (error.code === "VALIDATION_ERROR") return INVALID[channel] ?? null;
  if (error.code === "CONFLICT") return CONFLICTS[channel] ?? null;
  if (error.code === "NOT_FOUND") return MISSING[channel] ?? "notActive";
  if (error.code === "SESSION_OVERLAP") return "sessionOverlap";
  if (error.code === "HISTORY_EXPIRED") return "sessionExpired";
  return null;
}

/** The text for the user, or null like explainPanelError. */
export function describePanelError(
  channel: string,
  error: unknown,
  { messages, locale, timeZone }: { messages: Messages; locale: string; timeZone: string },
): string | null {
  const known = explainPanelError(channel, error);
  if (known === null) return null;
  const overlap = error instanceof ApiError ? error.overlap : undefined;
  if (known !== "sessionOverlap" || !overlap) return messages.errors[known];

  const start = new Date(overlap.startedAt);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone });
  const end = overlap.endedAt === null ? messages.panel.now : time.format(new Date(overlap.endedAt));
  return messages.errors.sessionOverlap.replace(
    "{time}",
    () => `${day.format(start)}, ${time.format(start)}–${end}`,
  );
}
