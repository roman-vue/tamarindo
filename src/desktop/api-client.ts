import type { CompanionSizes, Scale } from "../core/companion.ts";
import type { History, HistoryWeek } from "../core/history.ts";
import type { Language } from "../core/language.ts";
import type { Note, NoteStatus } from "../core/notes.ts";
import type { OvertimeReport } from "../core/overtime.ts";
import type { StartPomodoroInput } from "../core/pomodoros.ts";
import type {
  ExpiredHistory,
  RetentionStatus,
  RetentionWeeks,
  SeenExpired,
} from "../core/retention.ts";
import type { CurrentRoutine, SeenStep } from "../core/rounds.ts";
import type { Routine, RoutineInput } from "../core/routines.ts";
import type { CurrentState } from "../core/state.ts";
import type { Task, TaskStatus } from "../core/tasks.ts";
import type {
  CorrectWorkInput,
  DateRange,
  OvertimeRange,
  ScheduleDay,
  WorkSessionKind,
} from "../core/workday.ts";
import type { Overlap } from "../server/errors.ts";
import type { McpAccessStatus } from "../server/mcp-access.ts";

const REQUEST_TIMEOUT_MS = 5_000;

export interface Settings {
  workday: { enabled: boolean; answered: boolean };
}

/** Only has the code: the message of the server may quote user data. */
export class ApiError extends Error {
  override name = "ApiError";
  readonly code: string;
  /** Only with SESSION_OVERLAP. */
  readonly overlap: Overlap | undefined;

  constructor(route: string, status: number, code: string, overlap?: Overlap) {
    super(`${route} answered ${status} ${code}`);
    this.code = code;
    this.overlap = overlap;
  }
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** The only part of the desktop app that has the token. */
export function createApiClient(port: number, token: string) {
  async function request<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const answer = (await response.json()) as {
      data: T;
      code?: string;
      overlap?: Overlap;
    };
    if (!response.ok) {
      // Without the query: a search has the text of notes in it.
      const route = `${method} ${path.split("?")[0]}`;
      throw new ApiError(route, response.status, answer.code ?? "UNKNOWN", answer.overlap);
    }
    return answer.data;
  }

  return {
    state: () => request<CurrentState>("GET", "/state"),
    settings: () => request<Settings>("GET", "/settings"),
    schedule: () => request<ScheduleDay[]>("GET", "/schedule"),
    overtime: ({ from, to }: OvertimeRange) =>
      request<OvertimeReport>("GET", `/overtime?${new URLSearchParams({ from, to })}`),

    history: ({ from, to }: DateRange) =>
      request<History>("GET", `/history?${new URLSearchParams({ from, to })}`),
    historyWeek: (date: string | null) =>
      request<HistoryWeek>("GET", `/history/week${date === null ? "" : `?date=${date}`}`),
    correctSession: (id: number, input: CorrectWorkInput) =>
      request<unknown>("PATCH", `/work-sessions/${id}`, input),
    deleteSession: (id: number) => request<null>("DELETE", `/work-sessions/${id}`),

    retention: () => request<RetentionStatus>("GET", "/retention"),
    previewRetention: (weeks: number) =>
      request<ExpiredHistory | null>("GET", `/retention/preview?weeks=${weeks}`),
    chooseRetention: (input: { weeks: RetentionWeeks; seen?: SeenExpired }) =>
      request<RetentionStatus>("PUT", "/retention", input),
    postponeRetention: () => request<RetentionStatus>("POST", "/retention/postpone"),

    mcpAccess: () => request<McpAccessStatus>("GET", "/mcp-access"),
    changeMcpToken: () => request<McpAccessStatus>("POST", "/mcp-access/change-token"),
    closeAiInvitation: () => request<McpAccessStatus>("POST", "/mcp-access/close-invitation"),

    companionSizes: () => request<CompanionSizes>("GET", "/companion/sizes"),
    saveCompanionSize: (display: string, scale: Scale) =>
      request<CompanionSizes>("PUT", "/companion/sizes", { display, scale }),

    sound: () => request<boolean>("GET", "/settings/sound"),
    saveSound: (enabled: boolean) => request<boolean>("PUT", "/settings/sound", { enabled }),
    language: () => request<Language>("GET", "/settings/language"),
    saveLanguage: (language: Language) =>
      request<Language>("PUT", "/settings/language", { language }),

    findNotes: (status: NoteStatus, text: string) =>
      request<Note[]>("GET", `/notes?${new URLSearchParams({ status, q: text })}`),
    createNote: (content: string) => request<Note>("POST", "/notes", { content }),
    archiveNote: (id: number) => request<Note>("POST", `/notes/${id}/archive`),
    restoreNote: (id: number) => request<Note>("POST", `/notes/${id}/restore`),
    markNoteDone: (id: number) => request<Note>("POST", `/notes/${id}/done`),
    markNotePending: (id: number) => request<Note>("POST", `/notes/${id}/undone`),
    updateNote: (id: number, content: string) =>
      request<Note>("PATCH", `/notes/${id}`, { content }),

    tasks: (status: TaskStatus) => request<Task[]>("GET", `/tasks?status=${status}`),
    addTask: (content: string) => request<Task>("POST", "/tasks", { content }),
    editTask: (id: number, content: string) => request<Task>("PATCH", `/tasks/${id}`, { content }),
    deleteTask: (id: number) => request<null>("DELETE", `/tasks/${id}`),
    markTaskDone: (id: number) => request<Task>("POST", `/tasks/${id}/done`),
    markTaskPending: (id: number) => request<Task>("POST", `/tasks/${id}/undone`),

    lastRoutine: () => request<string | null>("GET", "/pomodoros/last-routine"),
    startPomodoro: (input: StartPomodoroInput) =>
      request<unknown>("POST", "/pomodoros", input),
    finishPomodoro: () => request<unknown>("POST", "/pomodoros/current/finish"),
    cancelPomodoro: () => request<unknown>("POST", "/pomodoros/current/cancel"),
    nextStep: (seen: SeenStep) =>
      request<CurrentRoutine | null>("POST", "/pomodoros/current/next", seen),
    skipBreak: (seen: SeenStep) =>
      request<CurrentRoutine | null>("POST", "/pomodoros/current/skip-break", seen),

    routines: () => request<Routine[]>("GET", "/routines"),
    createRoutine: (input: RoutineInput) => request<Routine>("POST", "/routines", input),
    updateRoutine: (id: number, input: RoutineInput) =>
      request<Routine>("PUT", `/routines/${id}`, input),
    deleteRoutine: (id: number) => request<null>("DELETE", `/routines/${id}`),

    startWork: (kind: WorkSessionKind) => request<unknown>("POST", "/workday/start", { kind }),
    finishWork: (endedAt?: string) =>
      request<unknown>("POST", "/workday/finish", endedAt === undefined ? {} : { endedAt }),

    declineWorkday: () => request<Settings>("POST", "/settings/workday/decline"),
    enableWorkday: (schedule: ScheduleDay[]) =>
      request<Settings>("POST", "/settings/workday/enable", { schedule }),
    disableWorkday: () => request<Settings>("POST", "/settings/workday/disable"),
    saveSchedule: (schedule: ScheduleDay[]) =>
      request<ScheduleDay[]>("PUT", "/schedule", { schedule }),
  };
}
