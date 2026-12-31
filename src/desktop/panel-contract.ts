import type { NoteStatus } from "../core/notes.ts";
import type { Change } from "../core/changes.ts";
import type { HistoryWeek } from "../core/history.ts";
import type { Language } from "../core/language.ts";
import type { CurrentPomodoro } from "../core/pomodoros.ts";
import type {
  ExpiredHistory,
  RetentionStatus,
  RetentionWeeks,
  SeenExpired,
} from "../core/retention.ts";
import type { CurrentRoutine, SeenStep } from "../core/rounds.ts";
import type { Routine, RoutineInput } from "../core/routines.ts";
import type { Task, TaskStatus } from "../core/tasks.ts";
import type { CorrectWorkInput, ScheduleDay, WorkSessionKind } from "../core/workday.ts";

// What the main process and the panel page say to each other. Only types: the
// page is compiled without Node.

export interface ListedNote {
  id: number;
  content: string;
  tags: string[];
  /** When it was created, done or archived. It depends on the list. */
  date: string;
}

export type AiClientId = "claude-code" | "opencode" | "codex";

/** "found" was not tried. "other" does not work with this Tamarindo. */
export type AiConnectionState = "none" | "found" | "working" | "other" | "unknown";

export interface AiClient {
  id: AiClientId;
  name: string;
  installed: boolean;
  connection: AiConnectionState;
  /** False when the user has to follow the steps. */
  canConnect: boolean;
}

/** What will run if the user says yes. */
export interface AiPlan {
  id: number;
  client: AiClientId;
  clientName: string;
  action: "connect" | "disconnect";
  connectionName: string;
  /** There is already one with that name. */
  replaces: boolean;
  /** The address or the program that it uses now. */
  current: string | null;
  commands: string[];
  /** Only where the token is, never the token. */
  tokenFile: string;
}

export interface AiTest {
  /** Null if Tamarindo did not answer. */
  tools: number | null;
  /** What the program itself says. "unchecked" when it cannot say it. */
  client: "connected" | "failed" | "missing" | "unchecked";
}

export interface AiStep {
  text: `aiStep${string}` & keyof PanelTexts;
  /** For the user to copy. */
  code: string | null;
}

/** What the user wrote in a note, and did not save yet. */
export interface EditDraft {
  id: number;
  /** The list where it was. */
  status: NoteStatus;
  content: string;
}

export type StartInput = { plannedMinutes: number } | { routine: string };

/** The short list of the panel. */
export interface ShortTasks {
  /** The newest pending ones, and those that the user marked while it was open. */
  tasks: Task[];
  /** How many are pending in total. */
  pending: number;
}

/** One question at a time goes before the normal panel. */
export type PanelView = "welcome" | "finish" | "retention" | "invite" | "main";

export type ExportRange =
  | { kind: "this-week" | "last-week" }
  | { kind: "dates"; from: string; to: string }
  /** Everything that these weeks would delete now. */
  | { kind: "expiring"; weeks: RetentionWeeks };

export type ExportResult = "saved" | "cancelled" | "empty";

export interface HistoryData {
  week: HistoryWeek;
  /** False while workday tracking is off. */
  canCorrect: boolean;
}

export interface PanelData {
  /** What the user chose. The locale is what it means on this computer. */
  language: Language;
  locale: string;
  /** If it makes a sound when the time ends. */
  sound: boolean;
  texts: PanelTexts;
  view: PanelView;
  draft: string;
  editDraft: EditDraft | null;
  pomodoro: CurrentPomodoro | null;
  routine: CurrentRoutine | null;
  routines: Routine[];
  /** The one that starts with one click. Null without routines. */
  mainRoutine: Routine | null;
  workday: {
    enabled: boolean;
    session: { kind: WorkSessionKind; startedAt: string } | null;
    /** From Monday to today. Null when tracking is off. */
    weekOvertime: { totalMs: number; updateMs: number } | null;
    schedule: ScheduleDay[];
  };
  retention: RetentionStatus;
  /** Where the database and its copies are. */
  dataFolder: string;
  /** Of the app. */
  version: string;
  aiLastUsedAt: string | null;
  /** Only for the "finish" view: when the open session probably ended. */
  suggestedEnd: string | null;
}

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** "ask" means that the user must say first if it is an update. */
export type StartWorkResult = "started" | "ask";

export interface PanelBridge {
  load(): Promise<Result<PanelData>>;
  loadTasks(touched: number[]): Promise<Result<ShortTasks>>;
  listTasks(status: TaskStatus): Promise<Result<Task[]>>;
  addTask(content: string): Promise<Result>;
  editTask(input: { id: number; content: string }): Promise<Result>;
  deleteTask(id: number): Promise<Result>;
  markTaskDone(id: number): Promise<Result>;
  markTaskPending(id: number): Promise<Result>;
  createNote(content: string): Promise<Result>;
  /** Sends only what is drawn: up to the limit, or up to the note to include. */
  listNotes(input: {
    status: NoteStatus;
    text: string;
    limit: number;
    include?: number;
  }): Promise<Result<{ notes: ListedNote[]; total: number }>>;
  updateNote(input: { id: number; content: string }): Promise<Result>;
  markNoteDone(id: number): Promise<Result>;
  markNotePending(id: number): Promise<Result>;
  archiveNote(id: number): Promise<Result>;
  restoreNote(id: number): Promise<Result>;
  saveDraft(text: string): Promise<Result>;
  /** Null forgets it. */
  saveEditDraft(draft: EditDraft | null): Promise<Result>;
  startPomodoro(input: StartInput): Promise<Result>;
  finishPomodoro(): Promise<Result>;
  cancelPomodoro(): Promise<Result>;
  nextStep(seen: SeenStep): Promise<Result>;
  skipBreak(seen: SeenStep): Promise<Result>;
  createRoutine(input: RoutineInput): Promise<Result>;
  updateRoutine(routine: Routine): Promise<Result>;
  deleteRoutine(id: number): Promise<Result>;
  startWork(kind: WorkSessionKind | null): Promise<Result<StartWorkResult>>;
  finishWork(): Promise<Result>;
  finishWorkAt(endedAt: string): Promise<Result>;
  keepWorking(): Promise<Result>;
  declineWorkday(): Promise<Result>;
  enableWorkday(schedule: ScheduleDay[]): Promise<Result>;
  saveSchedule(schedule: ScheduleDay[]): Promise<Result>;
  disableWorkday(): Promise<Result>;
  chooseLanguage(language: Language): Promise<Result>;
  chooseSound(enabled: boolean): Promise<Result>;
  /** Only this: the page cannot say which address. */
  openGitHub(): Promise<Result>;
  /** Null is the current week. */
  loadHistory(date: string | null): Promise<Result<HistoryData>>;
  correctSession(input: CorrectWorkInput & { id: number }): Promise<Result>;
  deleteSession(id: number): Promise<Result>;
  exportHistory(range: ExportRange): Promise<Result<ExportResult>>;
  previewRetention(weeks: RetentionWeeks): Promise<Result<ExpiredHistory | null>>;
  chooseRetention(input: { weeks: RetentionWeeks; seen?: SeenExpired }): Promise<Result>;
  postponeRetention(): Promise<Result>;
  /** It was shown, so it does not come back. */
  closeAiInvitation(): Promise<Result>;
  loadAi(): Promise<Result<AiClient[]>>;
  /** Changes nothing. */
  planAi(change: Pick<AiPlan, "client" | "action">): Promise<Result<AiPlan>>;
  /** Runs the plan that the user saw. */
  confirmAi(planId: number): Promise<Result>;
  testAi(client: AiClientId): Promise<Result<AiTest>>;
  aiSteps(client: AiClientId): Promise<Result<AiStep[]>>;
  copyAiStep(input: { client: AiClientId; step: number }): Promise<Result>;
  /** Cuts off every AI. */
  changeAiToken(): Promise<Result>;
  /** Tells the height that the content needs. */
  fit(height: number): Promise<Result>;
  setWide(wide: boolean): Promise<Result>;
  close(): Promise<Result>;
  onChange(listener: (change: PanelChange) => void): void;
}

/** Something to show again. An AI that only reads changes nothing else. */
export type PanelChange = Change | "ai_used";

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
  noMatches: string;
  archive: string;
  allNotes: string;
  notesTitle: string;
  pending: string;
  doneNotes: string;
  archived: string;
  emptyList: string;
  /** With {shown} and {total}. */
  seeMore: string;
  done: string;
  edit: string;
  restore: string;
  notDone: string;
  pomodoroTitle: string;
  otherPomodoro: string;
  editRoutines: string;
  tasksTitle: string;
  allTasks: string;
  noTasks: string;
  taskPlaceholder: string;
  add: string;
  taskCreated: string;
  taskDone: string;
  taskOne: string;
  taskMany: string;
  minutes: string;
  start: string;
  finish: string;
  cancel: string;
  timeLeft: string;
  timeUp: string;
  freePomodoro: string;
  stepFocus: string;
  stepShortBreak: string;
  stepLongBreak: string;
  /** Has {round} and {rounds}. */
  roundOf: string;
  /** Has {round}. */
  comesNext: string;
  focusOver: string;
  breakOver: string;
  startBreak: string;
  /** Has {round}. */
  startRound: string;
  skipBreak: string;
  routineComplete: string;
  endRoutine: string;
  routinesTitle: string;
  newRoutine: string;
  editRoutine: string;
  noRoutines: string;
  delete: string;
  confirmDelete: string;
  routineName: string;
  focusMinutes: string;
  shortBreakMinutes: string;
  longBreakMinutes: string;
  rounds: string;
  zeroIsNoBreak: string;
  noBreaks: string;
  /** Has {short} and {long}. */
  breaksOf: string;
  workdayTitle: string;
  startWork: string;
  finishWork: string;
  startShort: string;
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
  historyTitle: string;
  previousWeek: string;
  nextWeek: string;
  noHistory: string;
  pomodoroOne: string;
  pomodoroMany: string;
  ofFocus: string;
  workedTime: string;
  normalOvertime: string;
  updateOvertime: string;
  updateSession: string;
  edited: string;
  now: string;
  correct: string;
  correctTitle: string;
  sessionStart: string;
  sessionEnd: string;
  exportCsv: string;
  thisWeek: string;
  lastWeek: string;
  betweenDates: string;
  fromDate: string;
  toDate: string;
  timeZone: string;
  chooseFile: string;
  exported: string;
  nothingToExport: string;
  language: string;
  automatic: string;
  sound: string;
  githubInvite: string;
  keepHistory: string;
  weeks: string;
  forever: string;
  saved: string;
  aboutCopies: string;
  retentionTitle: string;
  retentionText: string;
  sessionsCount: string;
  pomodorosCount: string;
  ofCancelled: string;
  tasksCount: string;
  retentionKeeps: string;
  exportFirst: string;
  confirmRetention: string;
  notNow: string;
  historyDeleted: string;
  /** The texts about a test may have {client} and {tools}. */
  inviteTitle: string;
  inviteText: string;
  inviteLater: string;
  inviteYes: string;
  aiNoPrograms: string;
  aiLookAgain: string;
  aiTesting: string;
  aiWorks: string;
  aiWorksText: string;
  aiUnchecked: string;
  aiUncheckedText: string;
  aiFailed: string;
  aiFailedText: string;
  aiMissing: string;
  aiMissingText: string;
  aiNoAnswer: string;
  aiNoAnswerText: string;
  aiTry: string;
  aiExample: string;
  aiTestAgain: string;
  aiSeeList: string;
  aiFinish: string;
  aiTitle: string;
  aiExplain: string;
  aiChecking: string;
  aiNotInstalled: string;
  aiNotConnected: string;
  aiFound: string;
  aiWorking: string;
  aiOther: string;
  aiUnknown: string;
  aiConnect: string;
  aiReplace: string;
  aiDisconnect: string;
  aiTest: string;
  aiSteps: string;
  aiConnectTitle: string;
  aiReplaceTitle: string;
  aiDisconnectTitle: string;
  /** Has {name}. */
  aiAlreadyThere: string;
  aiWillRun: string;
  aiTokenFile: string;
  aiDisconnected: string;
  aiLastUsed: string;
  today: string;
  never: string;
  aiChangeToken: string;
  aiChangeTitle: string;
  aiChangeText: string;
  aiTokenChanged: string;
  aiStepsTitle: string;
  aiStepsExisting: string;
  aiStepRemoveOldWindows: string;
  aiStepAddWindows: string;
  aiStepRemoveOld: string;
  aiStepAdd: string;
  aiStepAddFromHome: string;
  aiStepOpenCodeFile: string;
  aiStepDeleteEntry: string;
  aiStepCodexFile: string;
  aiStepRemove: string;
  copy: string;
  copied: string;
}
