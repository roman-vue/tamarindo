import type { CompanionSizes, Scale } from "../core/companion.ts";
import type { Note, NoteStatus } from "../core/notes.ts";
import type { OvertimeReport } from "../core/overtime.ts";
import type { CurrentState } from "../core/state.ts";
import type { OvertimeRange, ScheduleDay, WorkSessionKind } from "../core/workday.ts";

const REQUEST_TIMEOUT_MS = 5_000;

export interface Settings {
  workday: { enabled: boolean; answered: boolean };
}

/** Only has the code: the message of the server may quote user data. */
export class ApiError extends Error {
  override name = "ApiError";
  readonly code: string;

  constructor(route: string, status: number, code: string) {
    super(`${route} answered ${status} ${code}`);
    this.code = code;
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
    const answer = (await response.json()) as { data: T; code?: string };
    if (!response.ok) {
      // Without the query: a search has the text of notes in it.
      const route = `${method} ${path.split("?")[0]}`;
      throw new ApiError(route, response.status, answer.code ?? "UNKNOWN");
    }
    return answer.data;
  }

  return {
    state: () => request<CurrentState>("GET", "/state"),
    settings: () => request<Settings>("GET", "/settings"),
    schedule: () => request<ScheduleDay[]>("GET", "/schedule"),
    overtime: ({ from, to }: OvertimeRange) =>
      request<OvertimeReport>("GET", `/overtime?${new URLSearchParams({ from, to })}`),

    companionSizes: () => request<CompanionSizes>("GET", "/companion/sizes"),
    saveCompanionSize: (display: string, scale: Scale) =>
      request<CompanionSizes>("PUT", "/companion/sizes", { display, scale }),

    findNotes: (status: NoteStatus, text: string) =>
      request<Note[]>("GET", `/notes?${new URLSearchParams({ status, q: text })}`),
    createNote: (content: string) => request<Note>("POST", "/notes", { content }),
    archiveNote: (id: number) => request<Note>("POST", `/notes/${id}/archive`),
    restoreNote: (id: number) => request<Note>("POST", `/notes/${id}/restore`),
    markNoteDone: (id: number) => request<Note>("POST", `/notes/${id}/done`),
    markNotePending: (id: number) => request<Note>("POST", `/notes/${id}/undone`),
    updateNote: (id: number, content: string) =>
      request<Note>("PATCH", `/notes/${id}`, { content }),

    startPomodoro: (input: { task: string; plannedMinutes: number }) =>
      request<unknown>("POST", "/pomodoros", input),
    finishPomodoro: () => request<unknown>("POST", "/pomodoros/current/finish"),
    cancelPomodoro: () => request<unknown>("POST", "/pomodoros/current/cancel"),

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
