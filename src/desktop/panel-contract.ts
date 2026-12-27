import type { NoteStatus } from "../core/notes.ts";
import type { CurrentPomodoro } from "../core/pomodoros.ts";
import type { ScheduleDay, WorkSessionKind } from "../core/workday.ts";

// What the main process and the panel page say to each other. Only types: the
// page is compiled without Node.

export interface PanelNote {
  id: number;
  content: string;
}

export interface ListedNote extends PanelNote {
  tags: string[];
  /** When it was created, done or archived. It depends on the list. */
  date: string;
}

/** One question at a time goes before the normal panel. */
export type PanelView = "welcome" | "finish" | "main";

export interface PanelData {
  locale: string;
  texts: PanelTexts;
  view: PanelView;
  draft: string;
  pomodoro: CurrentPomodoro | null;
  workday: {
    enabled: boolean;
    session: { kind: WorkSessionKind; startedAt: string } | null;
    /** From Monday to today. Null when tracking is off. */
    weekOvertime: { totalMs: number; updateMs: number } | null;
    schedule: ScheduleDay[];
  };
  /** Only for the "finish" view: when the open session probably ended. */
  suggestedEnd: string | null;
}

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** "ask" means that the user must say first if it is an update. */
export type StartWorkResult = "started" | "ask";

export interface PanelBridge {
  load(): Promise<Result<PanelData>>;
  /** Only a few of the pending ones. */
  findNotes(text: string): Promise<Result<PanelNote[]>>;
  createNote(content: string): Promise<Result>;
  listNotes(input: { status: NoteStatus; text: string }): Promise<Result<ListedNote[]>>;
  updateNote(input: { id: number; content: string }): Promise<Result>;
  markNoteDone(id: number): Promise<Result>;
  markNotePending(id: number): Promise<Result>;
  archiveNote(id: number): Promise<Result>;
  restoreNote(id: number): Promise<Result>;
  saveDraft(text: string): Promise<Result>;
  startPomodoro(input: { task: string; plannedMinutes: number }): Promise<Result>;
  finishPomodoro(): Promise<Result>;
  cancelPomodoro(): Promise<Result>;
  startWork(kind: WorkSessionKind | null): Promise<Result<StartWorkResult>>;
  finishWork(): Promise<Result>;
  finishWorkAt(endedAt: string): Promise<Result>;
  keepWorking(): Promise<Result>;
  declineWorkday(): Promise<Result>;
  enableWorkday(schedule: ScheduleDay[]): Promise<Result>;
  saveSchedule(schedule: ScheduleDay[]): Promise<Result>;
  disableWorkday(): Promise<Result>;
  /** Tells the height that the content needs. */
  fit(height: number): Promise<Result>;
  setWide(wide: boolean): Promise<Result>;
  close(): Promise<Result>;
  onChange(listener: () => void): void;
}

export interface PanelTexts {
  settings: string;
  back: string;
  close: string;
  save: string;
  yes: string;
  no: string;
  noteTitle: string;
  notePlaceholder: string;
  noteSaved: string;
  searchPlaceholder: string;
  noNotes: string;
  noMatches: string;
  archive: string;
  allNotes: string;
  notesTitle: string;
  pending: string;
  doneNotes: string;
  archived: string;
  emptyList: string;
  done: string;
  edit: string;
  restore: string;
  pomodoroTitle: string;
  taskPlaceholder: string;
  minutes: string;
  start: string;
  finish: string;
  cancel: string;
  timeLeft: string;
  timeUp: string;
  workdayTitle: string;
  startWork: string;
  finishWork: string;
  workingSince: string;
  updateSince: string;
  weekOvertime: string;
  ofUpdates: string;
  allOfUpdates: string;
  askUpdate: string;
  welcomeTitle: string;
  welcomeText: string;
  settingsTitle: string;
  trackWorkday: string;
  scheduleHelp: string;
  dayStart: string;
  dayEnd: string;
  finishTitle: string;
  finishText: string;
  keepWorking: string;
}
