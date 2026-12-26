import type { WorkSessionKind } from "../../core/workday.ts";
import type {
  PanelBridge,
  PanelData,
  PanelNote,
  PanelTexts,
  PanelView,
  Result,
} from "../panel-contract.ts";
import { createCountdown } from "./countdown.ts";
import { formatCountdown, formatDuration, toLocalInput } from "./format.ts";
import { createScheduleForm, type ScheduleForm } from "./schedule-form.ts";

declare global {
  interface Window {
    panel: PanelBridge;
  }
}

type View = PanelView | "settings";

const SEARCH_DELAY_MS = 150;
const VIEWS: readonly View[] = ["welcome", "finish", "settings", "main"];
const FIRST_FIELD: Record<View, string> = {
  welcome: "welcome-no",
  finish: "finish-time",
  settings: "track-workday",
  main: "note",
};

const { panel } = window;
let data: PanelData;
let view: View | undefined;
let scheduleForm: ScheduleForm;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let lastSearch = 0;

const note = element<HTMLInputElement>("note");
const search = element<HTMLInputElement>("search");
const countdown = createCountdown((seconds) => {
  element("time-left").textContent = formatCountdown(seconds);
  element("time-up").hidden = seconds > 0;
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
    note.value = data.draft;
    await showNotes();
    render();
  }
  const content = element("content");
  // The window has the height of its content, and appears with the first one.
  new ResizeObserver(() => void panel.fit(Math.ceil(content.offsetHeight))).observe(content);
  // The change may come from this panel, the AI or any other client.
  panel.onChange(() => void reload());
}

async function reload(): Promise<void> {
  const loaded = await panel.load();
  if (!loaded.ok) return showMessage(loaded.error);
  data = loaded.data;
  await showNotes();
  render();
}

function render(): void {
  // Settings stay open until the user leaves them.
  if (view !== "settings") show(data.view);
  renderPomodoro();
  renderWorkday();
}

function show(next: View): void {
  if (view === next) return;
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
  const { pomodoro } = data;
  toggle("pomodoro-form", pomodoro === null);
  toggle("pomodoro-active", pomodoro !== null);
  element("active-task").textContent = pomodoro?.task ?? "";
  if (pomodoro) countdown.start(pomodoro.remainingSeconds);
  else countdown.stop();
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
    const { totalMs, updateMs } = weekOvertime;
    const updates =
      updateMs >= 60_000 ? ` (${formatDuration(updateMs)} ${data.texts.ofUpdates})` : "";
    element("overtime").textContent = formatDuration(totalMs) + updates;
    element("overtime").parentElement!.classList.toggle("some", totalMs >= 60_000);
  }
}

async function showNotes(): Promise<void> {
  const id = ++lastSearch;
  const found = await panel.findNotes(search.value);
  if (id !== lastSearch) return;
  if (!found.ok) return showMessage(found.error);
  const focused = archiveButtons().findIndex((button) => button === document.activeElement);
  element("notes").replaceChildren(...found.data.map(createNoteItem));
  // The list may change while the keyboard is on it.
  if (focused !== -1) focusArchiveButton(focused);
  toggle("no-notes", found.data.length === 0);
  element("no-notes").textContent =
    search.value.trim() === "" ? data.texts.noNotes : data.texts.noMatches;
}

function archiveButtons(): HTMLButtonElement[] {
  return [...element("notes").querySelectorAll("button")];
}

function focusArchiveButton(position: number): void {
  const buttons = archiveButtons();
  (buttons[position] ?? buttons.at(-1) ?? note).focus();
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
  archive.addEventListener("click", async () => {
    const position = [...element("notes").children].indexOf(item);
    if (!(await run(archive, panel.archiveNote(id)))) return;
    await showNotes();
    focusArchiveButton(position);
  });
  item.append(text, archive);
  return item;
}

function listen(): void {
  onClick("close", () => panel.close());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") void leave();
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
    // An empty number is NaN: zero gets the same clear error.
    const input = { task: task.value, plannedMinutes: plannedMinutes || 0 };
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
      element("task").focus();
    });
  }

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

/** Leaving the first question without an answer means no. */
async function leave(): Promise<void> {
  if (data?.view === "welcome") await panel.declineWorkday();
  await panel.close();
}

/** Waits for an action and shows its error. Null if it failed. */
async function run<T>(button: HTMLButtonElement, action: Promise<Result<T>>) {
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
