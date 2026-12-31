import type { Language } from "../../core/language.ts";
import type { SeenStep } from "../../core/rounds.ts";
import type { WorkSessionKind } from "../../core/workday.ts";
import type {
  EditDraft,
  PanelBridge,
  PanelData,
  PanelTexts,
  PanelView,
  Result,
  StartInput,
} from "../panel-contract.ts";
import { createAiView, type AiView } from "./ai-view.ts";
import { createCountdown } from "./countdown.ts";
import { describeOvertime, formatCountdown, toLocalInput } from "./format.ts";
import { createHistoryView, type HistoryView } from "./history-view.ts";
import { createNotesView, type NotesView } from "./notes-view.ts";
import { createRetentionView, type RetentionView } from "./retention-view.ts";
import { describeRoutine, describeStep, type StepView } from "./routine-text.ts";
import { createRoutinesView, type RoutinesView } from "./routines-view.ts";
import { createScheduleForm, type ScheduleForm } from "./schedule-form.ts";
import { describeRoutineName } from "./task-text.ts";
import { createTasksView, type TasksView } from "./tasks-view.ts";
import { isWorkdayChanged } from "./workday-change.ts";

declare global {
  interface Window {
    panel: PanelBridge;
  }
}

type View = PanelView | "settings" | "tasks" | "notes" | "routines" | "history" | "ai";

const VIEWS: readonly View[] = [
  "welcome",
  "finish",
  "retention",
  "invite",
  "settings",
  "tasks",
  "notes",
  "routines",
  "history",
  "ai",
  "main",
];
/** These stay open until the user leaves them. */
const KEPT_OPEN: readonly (View | undefined)[] = [
  "invite",
  "settings",
  "tasks",
  "notes",
  "routines",
  "history",
  "ai",
];
const WIDE: readonly (View | undefined)[] = ["tasks", "notes", "history", "ai"];
const FIRST_FIELD: Record<View, string> = {
  welcome: "welcome-no",
  finish: "finish-time",
  retention: "retention-later",
  invite: "invite-no",
  settings: "track-workday",
  tasks: "tasks-back",
  notes: "search-all",
  routines: "new-routine",
  history: "open-export",
  ai: "ai-back",
  main: "new-task",
};

const DEFAULT_MINUTES = 25;

const { panel } = window;
let data: PanelData;
/** The views keep this object, so a new language is written inside it. */
let texts: PanelTexts;
let view: View | undefined;
let scheduleForm: ScheduleForm | undefined;
let tasksView: TasksView;
let notesView: NotesView;
let routinesView: RoutinesView;
let historyView: HistoryView;
let retentionView: RetentionView;
let aiView: AiView;
let unsavedEdit: EditDraft | null = null;

const note = element<HTMLInputElement>("note");
const countdown = createCountdown((seconds) => {
  element("time-left").textContent = formatCountdown(seconds);
  renderStep(seconds);
});

listen();
await start();

async function start(): Promise<void> {
  const loaded = await panel.load();
  if (!loaded.ok) {
    showMessage(loaded.error);
  } else {
    data = loaded.data;
    texts = data.texts;
    writeLanguage();
    tasksView = createTasksView({
      elements: {
        short: element("tasks"),
        all: element("open-tasks"),
        tabs: element("task-tabs"),
        back: element<HTMLButtonElement>("tasks-back"),
        list: element("all-tasks"),
        more: element<HTMLButtonElement>("more-tasks"),
        empty: element("no-listed-tasks"),
      },
      panel,
      locale,
      texts,
      run,
      showMessage,
    });
    notesView = createNotesView({
      elements: {
        tabs: element("note-tabs"),
        back: element<HTMLButtonElement>("notes-back"),
        search: element<HTMLInputElement>("search-all"),
        list: element("all-notes"),
        more: element<HTMLButtonElement>("more-notes"),
        empty: element("no-listed-notes"),
      },
      panel,
      locale,
      texts,
      run,
      showMessage,
    });
    routinesView = createRoutinesView({
      elements: {
        list: element("routine-list"),
        empty: element("no-routines"),
        create: element<HTMLButtonElement>("new-routine"),
        form: element<HTMLFormElement>("routine-form"),
        formTitle: element("routine-form-title"),
        cancel: element<HTMLButtonElement>("routine-cancel"),
      },
      panel,
      locale,
      texts,
      run,
      reload,
    });
    historyView = createHistoryView({
      elements: {
        week: element("history-week"),
        title: element("history-title"),
        previous: element<HTMLButtonElement>("history-previous"),
        next: element<HTMLButtonElement>("history-next"),
        totals: element("history-totals"),
        days: element("history-days"),
        empty: element("no-history"),
        openExport: element<HTMLButtonElement>("open-export"),
        correctForm: element<HTMLFormElement>("correct-form"),
        exportForm: element<HTMLFormElement>("export-form"),
        timeZone: element("export-zone"),
      },
      panel,
      locale,
      texts,
      run,
      showMessage,
    });
    retentionView = createRetentionView({
      elements: {
        choice: element<HTMLSelectElement>("retention-weeks"),
        folders: document.querySelectorAll<HTMLElement>("[data-folder]"),
        before: element("retention-before"),
        counts: element("retention-counts"),
        exportFirst: element<HTMLButtonElement>("retention-export"),
        accept: element<HTMLButtonElement>("retention-yes"),
        later: element<HTMLButtonElement>("retention-later"),
      },
      panel,
      locale,
      texts,
      run,
      showMessage,
      showQuestion: (visible) => show(visible ? "retention" : "settings"),
      reload,
    });
    aiView = createAiView({
      elements: {
        home: element("ai-home"),
        list: element("ai-clients"),
        lastUsed: element("ai-last-used"),
        changeToken: element<HTMLButtonElement>("ai-change-token"),
        confirm: element("ai-confirm"),
        confirmTitle: element("ai-confirm-title"),
        confirmText: element("ai-confirm-text"),
        details: element("ai-details"),
        commands: element("ai-commands"),
        tokenFile: element("ai-token-file"),
        accept: element<HTMLButtonElement>("ai-accept"),
        cancel: element<HTMLButtonElement>("ai-cancel"),
        steps: element("ai-steps"),
        stepsTitle: element("ai-steps-title"),
        stepsExisting: element("ai-steps-existing"),
        stepList: element("ai-step-list"),
        leaveSteps: element<HTMLButtonElement>("ai-steps-back"),
        testSteps: element<HTMLButtonElement>("ai-steps-test"),
        none: element("ai-none"),
        lookAgain: element<HTMLButtonElement>("ai-look-again"),
        result: element("ai-result"),
        resultTitle: element("ai-result-title"),
        resultText: element("ai-result-text"),
        tryIt: element("ai-try"),
        tryText: element("ai-try-text"),
        resultActions: element("ai-result-actions"),
        testAgain: element<HTMLButtonElement>("ai-result-again"),
        seeList: element<HTMLButtonElement>("ai-result-list"),
        done: element<HTMLButtonElement>("ai-result-done"),
      },
      panel,
      locale,
      texts,
      run,
      showMessage,
      leave: () => show(data.view),
    });
    note.value = data.draft;
    unsavedEdit = data.editDraft;
    await tasksView.refreshShort();
    render();
  }
  const content = element("content");
  // The window has the height of its content, and appears with the first one.
  new ResizeObserver(() => void panel.fit(Math.ceil(content.offsetHeight))).observe(content);
  // The change may come from this panel, the AI or any other client.
  panel.onChange((change) => {
    if (change === "routine_finished") showMessage(texts.routineComplete);
    void reload();
  });
}

function locale(): string {
  return data.locale;
}

function writeLanguage(): void {
  writeTexts(texts);
  document.documentElement.lang = data.locale;
  // The user may be changing the schedule, and has not saved it yet.
  const edited = scheduleForm?.read();
  scheduleForm = createScheduleForm({
    container: element("schedule-days"),
    locale: data.locale,
    labels: texts,
  });
  if (edited) scheduleForm.write(edited);
}

async function reload(): Promise<void> {
  const loaded = await panel.load();
  if (!loaded.ok) return showMessage(loaded.error);
  const previous = data.locale;
  data = loaded.data;
  if (data.locale !== previous) {
    Object.assign(texts, data.texts);
    writeLanguage();
  }
  await tasksView.refreshShort();
  if (view === "tasks") await tasksView.refresh();
  if (view === "notes") await notesView.refresh();
  if (view === "history") await historyView.refresh();
  render();
}

function render(): void {
  retentionView.write(data.retention, data.dataFolder);
  aiView.writeLastUse(data.aiLastUsedAt);
  element<HTMLSelectElement>("language").value = data.language;
  element<HTMLInputElement>("sound").checked = data.sound;
  element("version").textContent = `v${data.version}`;
  if (!KEPT_OPEN.includes(view) && !retentionView.isAsking()) show(data.view);
  // The questions at the start of the app go first.
  if (unsavedEdit && view === "main") {
    const draft = unsavedEdit;
    unsavedEdit = null;
    show("notes");
    void notesView.resume(draft);
  }
  routinesView.write(data.routines);
  renderStart();
  renderPomodoro();
  renderWorkday();
  renderSave();
}

function readWorkday() {
  const enabled = element<HTMLInputElement>("track-workday").checked;
  return { enabled, schedule: scheduleForm!.read() };
}

/** The rest of the settings are saved at once, so the button is only for the workday. */
function renderSave(): void {
  toggle("workday-save", isWorkdayChanged(data.workday, readWorkday()));
}

function show(next: View): void {
  if (view === next) return;
  if (WIDE.includes(view) !== WIDE.includes(next)) void panel.setWide(WIDE.includes(next));
  view = next;
  for (const name of VIEWS) element(`view-${name}`).hidden = name !== next;
  element("open-settings").hidden = next !== "main";
  if (next === "settings") {
    const { enabled, schedule } = data.workday;
    // Someone who just said yes wants to turn it on.
    element<HTMLInputElement>("track-workday").checked = enabled || data.view === "welcome";
    element("schedule").hidden = !enabled && data.view !== "welcome";
    scheduleForm!.write(schedule);
    renderSave();
  }
  if (next === "invite") {
    // Seeing it once is enough, no matter how the panel closes.
    void panel.closeAiInvitation();
  }
  if (next === "finish") {
    const { session } = data.workday;
    const startedAt = new Date(session!.startedAt);
    const input = element<HTMLInputElement>("finish-time");
    element("finish-started").textContent = startedAt.toLocaleString(data.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    input.min = toLocalInput(startedAt);
    // The start is never a valid end, so nobody saves it without changing it.
    input.value = toLocalInput(data.suggestedEnd ? new Date(data.suggestedEnd) : startedAt);
  }
  element(FIRST_FIELD[next]).focus();
}

function renderPomodoro(): void {
  const { pomodoro, routine } = data;
  const active = routine ?? pomodoro;
  toggle("pomodoro-start", active === null);
  toggle("pomodoro-active", active !== null);
  countdown.stop();
  if (!active) return;
  if (routine?.waiting) {
    element("time-left").textContent = formatCountdown(routine.remainingSeconds);
    renderStep(routine.remainingSeconds);
  } else {
    countdown.start(active.remainingSeconds);
  }
}

/** The time changes what can be done, so it runs with every second. */
function renderStep(remainingSeconds: number): void {
  const { pomodoro, routine } = data;
  const step: StepView = routine
    ? describeStep(routine, remainingSeconds, texts)
    : {
        title: describeRoutineName(pomodoro?.routine ?? null, texts),
        detail: "",
        notice: remainingSeconds === 0 ? texts.timeUp : "",
        next: null,
        canFinish: true,
        canSkip: false,
        canCancel: true,
      };
  setText("step-title", step.title);
  element("step-title").classList.toggle("break", routine !== null && routine.step !== "focus");
  setText("step-detail", step.detail);
  setText("time-up", step.notice);
  setText("next-step", step.next ?? "");
  const focused = document.activeElement as HTMLElement | null;
  toggle("finish-pomodoro", step.canFinish);
  toggle("skip-break", step.canSkip);
  toggle("cancel-pomodoro", step.canCancel);
  // The button with the focus may be gone when the time ends.
  if (focused?.hidden) focusStepButton();
}

function focusStepButton(): void {
  const buttons = element("pomodoro-active").querySelectorAll<HTMLElement>("button");
  ([...buttons].find((button) => !button.hidden) ?? element("start-main")).focus();
}

/** One click for the last routine. The others are hidden until the user asks. */
function renderStart(): void {
  const { routines, mainRoutine } = data;
  const start = element<HTMLButtonElement>("start-main");
  start.textContent = mainRoutine
    ? `▶ ${mainRoutine.name} · ${mainRoutine.rounds} × ${mainRoutine.focusMinutes}`
    : `▶ ${texts.freePomodoro} · ${DEFAULT_MINUTES} ${texts.minutes}`;
  start.title = mainRoutine ? describeRoutine(mainRoutine, texts) : "";
  element("other-routines").replaceChildren(
    ...routines
      .filter(({ id }) => id !== mainRoutine?.id)
      .map((routine) => {
        const button = document.createElement("button");
        button.textContent = `${routine.name} · ${routine.rounds} × ${routine.focusMinutes}`;
        button.title = describeRoutine(routine, texts);
        button.addEventListener(
          "click",
          () => void startPomodoro(button, { routine: routine.name }),
        );
        return button;
      }),
  );
}

function mainInput(): StartInput {
  const { mainRoutine } = data;
  return mainRoutine ? { routine: mainRoutine.name } : { plannedMinutes: DEFAULT_MINUTES };
}

/** An empty number is NaN: zero gets the same clear error. */
function freeMinutes(): number {
  return element<HTMLInputElement>("minutes").valueAsNumber || 0;
}

function showOthers(visible: boolean): void {
  toggle("others", visible);
  element("open-others").setAttribute("aria-expanded", String(visible));
}

async function startPomodoro(button: HTMLButtonElement, input: StartInput): Promise<void> {
  if (!(await run(button, panel.startPomodoro(input)))) return;
  showOthers(false);
  await reload();
  focusStepButton();
}

function renderWorkday(): void {
  const { enabled, session, weekOvertime } = data.workday;
  toggle("workday", enabled);
  if (session) toggle("ask-update", false);
  toggle("start-work", session === null && Boolean(element("ask-update").hidden));
  toggle("finish-work", session !== null);

  let title = texts.workdayTitle;
  if (session) {
    const time = new Date(session.startedAt).toLocaleTimeString(data.locale, {
      timeStyle: "short",
    });
    title = `${session.kind === "update" ? texts.updateSince : texts.workingSince} ${time}`;
  }
  element("work-title").textContent = title;
  // Without overtime there is nothing to say.
  const hasOvertime = weekOvertime !== null && weekOvertime.totalMs >= 60_000;
  if (hasOvertime) {
    const { amount, note } = describeOvertime(weekOvertime, texts);
    setText("overtime", `${texts.weekOvertime}: ${amount}${note === "" ? "" : ` (${note})`}`);
  } else {
    setText("overtime", "");
  }
}

function listen(): void {
  onClick("close", () => panel.close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // The assistant keeps its last step when the user leaves it from there.
    const assistant = view === "ai" ? aiView : null;
    const views = [tasksView, notesView, routinesView, historyView, retentionView, assistant];
    if (views.some((open) => open?.cancelEditing())) return;
    void leave();
  });

  note.addEventListener("input", () => void panel.saveDraft(note.value));
  onSubmit("note-form", async (button) => {
    if (note.value.trim() === "") return;
    if (!(await run(button, panel.createNote(note.value)))) return;
    note.value = "";
    showMessage(texts.noteSaved);
  });
  onSubmit("task-form", async (button) => {
    const field = element<HTMLInputElement>("new-task");
    if (field.value.trim() === "") return;
    if (!(await run(button, panel.addTask(field.value)))) return;
    field.value = "";
    field.focus();
    await tasksView.refreshShort();
  });
  onClick("open-tasks", async () => {
    await tasksView.open();
    show("tasks");
  });
  onClick("tasks-back", () => show(data.view));

  onClick("start-main", (button) => startPomodoro(button, mainInput()));
  onClick("open-others", () => showOthers(Boolean(element("others").hidden)));
  onSubmit("free-form", (button) => startPomodoro(button, { plannedMinutes: freeMinutes() }));
  for (const [id, action] of [
    ["finish-pomodoro", panel.finishPomodoro],
    ["cancel-pomodoro", panel.cancelPomodoro],
  ] as const) {
    onClick(id, async (button) => {
      if (!(await run(button, action()))) return;
      await reload();
      focusPomodoro();
    });
  }
  for (const [id, action] of [
    ["next-step", panel.nextStep],
    ["skip-break", panel.skipBreak],
  ] as const) {
    onClick(id, async (button) => {
      if (!data.routine) return;
      const { round, step, waiting } = data.routine;
      const seen: SeenStep = { round, step, waiting };
      const done = await run(button, action(seen));
      // Also after an error: the step may be another one now.
      await reload();
      if (done) focusPomodoro();
    });
  }
  onClick("open-routines", () => show("routines"));
  onClick("routines-back", () => show(data.view));

  onClick("start-work", (button) => startWork(button, null));
  onClick("update-yes", (button) => startWork(button, "update"));
  onClick("update-no", (button) => startWork(button, "normal"));
  onClick("update-back", () => {
    toggle("ask-update", false);
    renderWorkday();
    element("start-work").focus();
  });
  onClick("finish-work", async (button) => {
    if (!(await run(button, panel.finishWork()))) return;
    await reload();
    element("start-work").focus();
  });

  onClick("welcome-no", async (button) => {
    if (await run(button, panel.declineWorkday())) await reload();
  });
  onClick("welcome-yes", () => show("settings"));

  onSubmit("finish-form", async (button) => {
    const end = new Date(element<HTMLInputElement>("finish-time").value).toISOString();
    if (await run(button, panel.finishWorkAt(end))) await reload();
  });
  onClick("keep-working", async (button) => {
    if (await run(button, panel.keepWorking())) await reload();
  });

  onClick("open-notes", async () => {
    await notesView.refresh();
    show("notes");
  });
  onClick("notes-back", () => show(data.view));

  onClick("open-history", async () => {
    await historyView.open();
    show("history");
  });
  onClick("history-back", () => {
    historyView.cancelEditing();
    show(data.view);
  });

  onClick("invite-no", () => {
    forgetInvitation();
    show("main");
  });
  onClick("invite-yes", () => {
    forgetInvitation();
    show("ai");
    return aiView.open();
  });
  onClick("open-ai", () => {
    show("ai");
    return aiView.open();
  });
  onClick("ai-back", () => show("settings"));

  onClick("open-settings", () => show("settings"));
  onClick("settings-back", () => show(data.view));
  element("track-workday").addEventListener("change", (event) => {
    element("schedule").hidden = !(event.target as HTMLInputElement).checked;
  });
  for (const type of ["input", "change"]) element("settings-form").addEventListener(type, renderSave);
  const language = element<HTMLSelectElement>("language");
  language.addEventListener("change", async () => {
    // The new texts come with the change. After an error, the old choice stays.
    if (await run(language, panel.chooseLanguage(language.value as Language))) return;
    language.value = data.language;
  });
  const sound = element<HTMLInputElement>("sound");
  sound.addEventListener("change", async () => {
    if (await run(sound, panel.chooseSound(sound.checked))) return;
    sound.checked = data.sound;
  });
  onClick("open-github", (button) => run(button, panel.openGitHub()));
  onSubmit("settings-form", async (button) => {
    // The Enter key also gets here without the button.
    if (!isWorkdayChanged(data.workday, readWorkday())) return;
    if (!(await run(button, saveSettings()))) return;
    view = undefined;
    await reload();
  });
}

/** The data was read before it was shown, so it still says to show it. */
function forgetInvitation(): void {
  data = { ...data, view: "main" };
}

function saveSettings(): Promise<Result> {
  const { enabled, schedule } = readWorkday();
  if (!enabled) return panel.disableWorkday();
  return data.workday.enabled ? panel.saveSchedule(schedule) : panel.enableWorkday(schedule);
}

async function startWork(button: HTMLButtonElement, kind: WorkSessionKind | null): Promise<void> {
  const started = await run(button, panel.startWork(kind));
  if (!started) return;
  if (started.data === "ask") {
    toggle("ask-update", true);
    toggle("start-work", false);
    element("update-yes").focus();
    return;
  }
  toggle("ask-update", false);
  await reload();
  element("finish-work").focus();
}

function focusPomodoro(): void {
  if (data.pomodoro || data.routine) focusStepButton();
  else element("start-main").focus();
}

/** Leaving the first question without an answer means no. */
async function leave(): Promise<void> {
  if (data?.view === "welcome") await panel.declineWorkday();
  await panel.close();
}

/** Waits for an action and shows its error. Null if it failed. */
async function run<T>(
  button: HTMLButtonElement | HTMLInputElement | HTMLSelectElement,
  action: Promise<Result<T>>,
) {
  const hadFocus = document.activeElement === button;
  button.disabled = true;
  showMessage("");
  try {
    const result = await action;
    if (result.ok) return result;
    showMessage(result.error);
    return null;
  } finally {
    button.disabled = false;
    // A disabled button loses the focus, and the keyboard would start over.
    if (hadFocus) button.focus();
  }
}

function showMessage(text: string): void {
  element("message").textContent = text;
  toggle("message", text !== "");
}

function writeTexts(texts: PanelTexts): void {
  const textOf = (key: string | undefined) => texts[key as keyof PanelTexts];
  for (const node of document.querySelectorAll<HTMLElement>("[data-text]")) {
    node.textContent = textOf(node.dataset["text"]);
  }
  for (const node of document.querySelectorAll<HTMLInputElement>("[data-placeholder]")) {
    node.placeholder = textOf(node.dataset["placeholder"]);
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-label]")) {
    node.setAttribute("aria-label", textOf(node.dataset["label"]));
  }
}

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.querySelector<T>(`#${id}`)!;
}

function toggle(id: string, visible: boolean): void {
  element(id).hidden = !visible;
}

/** Without a text, the element is hidden. */
function setText(id: string, text: string): void {
  // Writing the same text would make a screen reader say it every second.
  if (element(id).textContent !== text) element(id).textContent = text;
  toggle(id, text !== "");
}

function onClick(id: string, action: (button: HTMLButtonElement) => unknown): void {
  const button = element<HTMLButtonElement>(id);
  button.addEventListener("click", () => void action(button));
}

function onSubmit(id: string, action: (button: HTMLButtonElement) => unknown): void {
  const form = element<HTMLFormElement>(id);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Without a visible button, the Enter key still sends the form.
    void action(form.querySelector("button") ?? document.createElement("button"));
  });
}
