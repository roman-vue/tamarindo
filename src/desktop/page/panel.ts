import type { SeenStep } from "../../core/rounds.ts";
import type { WorkSessionKind } from "../../core/workday.ts";
import type {
  EditDraft,
  PanelBridge,
  PanelData,
  PanelNote,
  PanelTexts,
  PanelView,
  Result,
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

declare global {
  interface Window {
    panel: PanelBridge;
  }
}

type View = PanelView | "settings" | "notes" | "routines" | "history" | "ai";

const SEARCH_DELAY_MS = 150;
const VIEWS: readonly View[] = [
  "welcome",
  "finish",
  "retention",
  "settings",
  "notes",
  "routines",
  "history",
  "ai",
  "main",
];
/** These stay open until the user leaves them. */
const KEPT_OPEN: readonly (View | undefined)[] = [
  "settings",
  "notes",
  "routines",
  "history",
  "ai",
];
const WIDE: readonly (View | undefined)[] = ["notes", "history", "ai"];
const FIRST_FIELD: Record<View, string> = {
  welcome: "welcome-no",
  finish: "finish-time",
  retention: "retention-later",
  settings: "track-workday",
  notes: "search-all",
  routines: "new-routine",
  history: "open-export",
  ai: "ai-back",
  main: "note",
};

const { panel } = window;
let data: PanelData;
let view: View | undefined;
let scheduleForm: ScheduleForm;
let notesView: NotesView;
let routinesView: RoutinesView;
let historyView: HistoryView;
let retentionView: RetentionView;
let aiView: AiView;
let unsavedEdit: EditDraft | null = null;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let lastSearch = 0;

const note = element<HTMLInputElement>("note");
const search = element<HTMLInputElement>("search");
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
    writeTexts(data.texts);
    document.documentElement.lang = data.locale;
    scheduleForm = createScheduleForm({
      container: element("schedule-days"),
      locale: data.locale,
      labels: data.texts,
    });
    notesView = createNotesView({
      elements: {
        tabs: element("note-tabs"),
        back: element<HTMLButtonElement>("notes-back"),
        search: element<HTMLInputElement>("search-all"),
        list: element("all-notes"),
        empty: element("no-listed-notes"),
      },
      panel,
      locale: data.locale,
      texts: data.texts,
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
      texts: data.texts,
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
      locale: data.locale,
      texts: data.texts,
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
      locale: data.locale,
      texts: data.texts,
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
      },
      panel,
      locale: data.locale,
      texts: data.texts,
      run,
      showMessage,
    });
    note.value = data.draft;
    unsavedEdit = data.editDraft;
    await showNotes();
    render();
  }
  const content = element("content");
  // The window has the height of its content, and appears with the first one.
  new ResizeObserver(() => void panel.fit(Math.ceil(content.offsetHeight))).observe(content);
  // The change may come from this panel, the AI or any other client.
  panel.onChange((change) => {
    if (change === "routine_finished") showMessage(data.texts.routineComplete);
    void reload();
  });
}

async function reload(): Promise<void> {
  const loaded = await panel.load();
  if (!loaded.ok) return showMessage(loaded.error);
  data = loaded.data;
  await showNotes();
  if (view === "notes") await notesView.refresh();
  if (view === "history") await historyView.refresh();
  render();
}

function render(): void {
  retentionView.write(data.retention, data.dataFolder);
  aiView.writeLastUse(data.aiLastUsedAt);
  if (!KEPT_OPEN.includes(view) && !retentionView.isAsking()) show(data.view);
  // The questions at the start of the app go first.
  if (unsavedEdit && view === "main") {
    const draft = unsavedEdit;
    unsavedEdit = null;
    show("notes");
    void notesView.resume(draft);
  }
  routinesView.write(data.routines);
  renderRoutineChoice();
  renderPomodoro();
  renderWorkday();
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
    scheduleForm.write(schedule);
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
  toggle("pomodoro-form", active === null);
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
  const { pomodoro, routine, texts } = data;
  const step: StepView = routine
    ? describeStep(routine, remainingSeconds, texts)
    : {
        title: "",
        detail: pomodoro?.task ?? "",
        notice: remainingSeconds === 0 ? texts.timeUp : "",
        next: null,
        canFinish: true,
        canSkip: false,
        canCancel: true,
      };
  setText("step-title", step.title);
  element("step-title").classList.toggle("break", routine !== null && routine.step !== "focus");
  element("active-task").textContent = step.detail;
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
  ([...buttons].find((button) => !button.hidden) ?? element("task")).focus();
}

function renderRoutineChoice(): void {
  const choice = element<HTMLSelectElement>("routine");
  const { routines, texts } = data;
  const options = [
    ...routines.map((routine) => {
      const { rounds, focusMinutes, name } = routine;
      const option = new Option(`${name} · ${rounds} × ${focusMinutes}`, String(routine.id));
      option.title = describeRoutine(routine, texts);
      return option;
    }),
    new Option(texts.freePomodoro, ""),
  ];
  const chosen = choice.options.length > 0 ? choice.value : options[0]!.value;
  choice.replaceChildren(...options);
  // The chosen one may have been deleted.
  choice.value = options.some(({ value }) => value === chosen) ? chosen : options[0]!.value;
  toggle("free-minutes", choice.value === "");
}

function renderWorkday(): void {
  const { enabled, session, weekOvertime } = data.workday;
  toggle("workday", enabled);
  if (session) toggle("ask-update", false);
  toggle("start-work", session === null && Boolean(element("ask-update").hidden));
  toggle("finish-work", session !== null);
  toggle("work-since", session !== null);

  if (session) {
    const { workingSince, updateSince } = data.texts;
    const time = new Date(session.startedAt).toLocaleTimeString(data.locale, {
      timeStyle: "short",
    });
    const text = session.kind === "update" ? updateSince : workingSince;
    element("work-since").textContent = `${text} ${time}`;
  }
  if (weekOvertime) {
    const { amount, note } = describeOvertime(weekOvertime, data.texts);
    element("overtime").textContent = amount;
    element("overtime").parentElement!.classList.toggle("some", weekOvertime.totalMs >= 60_000);
    element("overtime-note").textContent = note;
    toggle("overtime-note", note !== "");
  }
}

async function showNotes(): Promise<void> {
  const id = ++lastSearch;
  const found = await panel.findNotes(search.value);
  if (id !== lastSearch) return;
  if (!found.ok) return showMessage(found.error);
  const focused = [...element("notes").children].findIndex((item) =>
    item.contains(document.activeElement),
  );
  const onBox = document.activeElement instanceof HTMLInputElement;
  element("notes").replaceChildren(...found.data.map(createNoteItem));
  // The list may change while the keyboard is on it.
  if (focused !== -1) focusNote(focused, onBox ? "input" : "button");
  toggle("no-notes", found.data.length === 0);
  element("no-notes").textContent =
    search.value.trim() === "" ? data.texts.noNotes : data.texts.noMatches;
}

function focusNote(position: number, control: "input" | "button"): void {
  const items = element("notes").children;
  const item = items[position] ?? items[items.length - 1];
  (item?.querySelector<HTMLElement>(control) ?? note).focus();
}

function createNoteItem({ id, content }: PanelNote): HTMLLIElement {
  const item = document.createElement("li");
  const text = document.createElement("span");
  // Always as text: a note may come from an AI or from the clipboard.
  text.textContent = content;
  text.title = content;
  const archive = document.createElement("button");
  archive.textContent = data.texts.archive;
  archive.setAttribute("aria-label", `${data.texts.archive}: ${content}`);
  archive.addEventListener("click", () => void leaveList(archive, panel.archiveNote(id)));
  const done = document.createElement("input");
  done.type = "checkbox";
  done.setAttribute("aria-label", `${data.texts.done}: ${content}`);
  done.addEventListener("change", () => void leaveList(done, panel.markNoteDone(id)));
  item.append(done, text, archive);
  return item;

  async function leaveList(
    control: HTMLButtonElement | HTMLInputElement,
    action: Promise<Result>,
  ): Promise<void> {
    const position = [...element("notes").children].indexOf(item);
    const left = await run(control, action);
    await showNotes();
    if (left) focusNote(position, control === done ? "input" : "button");
  }
}

function listen(): void {
  onClick("close", () => panel.close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const views = [notesView, routinesView, historyView, retentionView, aiView];
    if (views.some((open) => open?.cancelEditing())) return;
    void leave();
  });

  note.addEventListener("input", () => void panel.saveDraft(note.value));
  onSubmit("note-form", async (button) => {
    if (note.value.trim() === "") return;
    if (!(await run(button, panel.createNote(note.value)))) return;
    note.value = "";
    showMessage(data.texts.noteSaved);
  });
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void showNotes(), SEARCH_DELAY_MS);
  });

  onSubmit("pomodoro-form", async (button) => {
    const task = element<HTMLInputElement>("task");
    const plannedMinutes = element<HTMLInputElement>("minutes").valueAsNumber;
    const chosen = element<HTMLSelectElement>("routine").value;
    const routine = data.routines.find(({ id }) => String(id) === chosen);
    const input = routine
      ? { task: task.value, routine: routine.name }
      : // An empty number is NaN: zero gets the same clear error.
        { task: task.value, plannedMinutes: plannedMinutes || 0 };
    if (!(await run(button, panel.startPomodoro(input)))) return;
    task.value = "";
    await reload();
    element("finish-pomodoro").focus();
  });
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
  element("routine").addEventListener("change", () => {
    toggle("free-minutes", element<HTMLSelectElement>("routine").value === "");
  });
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
  onSubmit("settings-form", async (button) => {
    if (!(await run(button, saveSettings()))) return;
    view = undefined;
    await reload();
  });
}

function saveSettings(): Promise<Result> {
  const wanted = element<HTMLInputElement>("track-workday").checked;
  const { enabled } = data.workday;
  if (wanted) {
    const schedule = scheduleForm.read();
    return enabled ? panel.saveSchedule(schedule) : panel.enableWorkday(schedule);
  }
  return enabled ? panel.disableWorkday() : panel.declineWorkday();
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
  else element("task").focus();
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
