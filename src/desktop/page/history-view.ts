import type { HistoryDay, HistoryPomodoro, HistorySession, HistoryWeek } from "../../core/history.ts";
import type { Task } from "../../core/tasks.ts";
import type { ExportRange, PanelBridge, PanelTexts, Result } from "../panel-contract.ts";
import { toLocalInput } from "./format.ts";
import {
  describeDate,
  describeDone,
  describePomodoros,
  describeTotals,
  describeWeek,
} from "./history-text.ts";
import { describeRoutineName, describeTask } from "./task-text.ts";

export interface HistoryViewOptions {
  elements: {
    week: HTMLElement;
    title: HTMLElement;
    previous: HTMLButtonElement;
    next: HTMLButtonElement;
    totals: HTMLElement;
    days: HTMLElement;
    empty: HTMLElement;
    openExport: HTMLButtonElement;
    correctForm: HTMLFormElement;
    exportForm: HTMLFormElement;
    timeZone: HTMLElement;
  };
  panel: PanelBridge;
  /** The language may change while the panel is open. */
  locale(): string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run<T>(
    control: HTMLButtonElement,
    action: Promise<Result<T>>,
  ): Promise<{ ok: true; data: T } | null>;
  showMessage(text: string): void;
}

export type HistoryView = ReturnType<typeof createHistoryView>;

/** One week, or one of its two forms. */
export function createHistoryView(options: HistoryViewOptions) {
  const { panel, locale, texts, run, showMessage } = options;
  const { week, title, previous, next, totals, days, empty, openExport } = options.elements;
  const { correctForm, exportForm, timeZone } = options.elements;
  const openDays = new Set<string>();
  let shown: HistoryWeek | undefined;
  let shownLocale = "";
  let canCorrect = false;
  let date: string | null = null;
  let lastRead = 0;
  let corrected: HistorySession | null = null;
  /** The button that opened the form gets the focus back. */
  let returnTo: HTMLElement = openExport;

  previous.addEventListener("click", () => void move(shown?.previous ?? null, previous));
  next.addEventListener("click", () => void move(shown?.next ?? null, next));
  openExport.addEventListener("click", () => openForm(exportForm, openExport));
  for (const form of [correctForm, exportForm]) {
    form.querySelector("[data-cancel]")!.addEventListener("click", () => closeForm());
  }
  exportForm.addEventListener("change", showDates);
  correctForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveCorrection();
  });
  exportForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveExport();
  });

  async function move(to: string | null, button: HTMLButtonElement): Promise<void> {
    if (to === null) return;
    date = to;
    await refresh();
    (button.disabled ? [previous, next].find((other) => !other.disabled) : button)?.focus();
  }

  async function refresh(): Promise<void> {
    const id = ++lastRead;
    const loaded = await panel.loadHistory(date);
    if (id !== lastRead) return;
    if (!loaded.ok) return showMessage(loaded.error);
    // A change from the AI must not take the focus away for nothing.
    const { week: read, canCorrect: allowed } = loaded.data;
    const isSame = allowed === canCorrect && locale() === shownLocale;
    if (isSame && JSON.stringify(read) === JSON.stringify(shown)) return;
    shownLocale = locale();
    shown = read;
    canCorrect = allowed;
    title.textContent = describeWeek(read.from, read.to, locale());
    previous.disabled = read.previous === null;
    next.disabled = read.next === null;
    const done = read.days.reduce((sum, day) => sum + day.tasks.length, 0);
    totals.replaceChildren(
      ...describeTotals(read.totals, texts).map((line) => createText("li", line)),
      ...(done > 0 ? [createText("li", describeDone(done, texts))] : []),
    );
    days.replaceChildren(...read.days.map(createDay));
    empty.hidden = read.days.length > 0;
    timeZone.textContent = `${texts.timeZone} ${read.timeZone}`;
  }

  function createDay(day: HistoryDay): HTMLElement {
    const box = document.createElement("details");
    box.open = openDays.has(day.date);
    box.addEventListener("toggle", () => {
      if (box.open) openDays.add(day.date);
      else openDays.delete(day.date);
    });
    const summary = document.createElement("summary");
    const name = describeDate(day.date, locale(), { weekday: "short", day: "numeric" });
    summary.append(createText("strong", name));
    if (day.totals.pomodoros > 0) {
      summary.append(` · ${describePomodoros(day.totals, texts)}`);
    }
    if (day.tasks.length > 0) summary.append(` · ${describeDone(day.tasks.length, texts)}`);
    for (const line of describeTotals({ ...day.totals, pomodoros: 0 }, texts)) {
      summary.append(createText("span", line, "day-time"));
    }
    const list = document.createElement("ul");
    // The tasks go first: they are what the user did.
    list.append(
      ...day.tasks.map(createTask),
      ...day.sessions.map(createSession),
      ...day.pomodoros.map(createPomodoro),
    );
    box.append(summary, list);
    return box;
  }

  function createSession(session: HistorySession): HTMLLIElement {
    const { id, kind, partStart, partEnd, endedAt, edited } = session;
    const item = document.createElement("li");
    const end = endedAt === null ? texts.now : timeOf(partEnd);
    const name = [
      kind === "update" ? texts.updateSession : texts.workdayTitle,
      ...(edited ? [texts.edited] : []),
    ].join(" · ");
    const text = `${timeOf(partStart)}–${end} ${name}`;
    item.append(createText("span", text, "what"));
    // An active one ends in the main view.
    if (endedAt === null || !canCorrect) return item;

    const correct = createButton(texts.correct, text);
    correct.addEventListener("click", () => {
      corrected = session;
      field("start").value = toLocalInput(new Date(session.startedAt));
      field("end").value = toLocalInput(new Date(endedAt));
      openForm(correctForm, correct);
    });
    const remove = createButton(texts.delete, text);
    remove.addEventListener("click", async () => {
      if (remove.textContent !== texts.confirmDelete) {
        label(remove, texts.confirmDelete, text);
        return;
      }
      if (!(await run(remove, panel.deleteSession(id)))) return;
      await refresh();
      openExport.focus();
    });
    // Leaving the button takes the question back.
    remove.addEventListener("blur", () => label(remove, texts.delete, text));
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(correct, remove);
    item.append(actions);
    return item;
  }

  function createPomodoro({ startedAt, endedAt, routine }: HistoryPomodoro): HTMLLIElement {
    const item = document.createElement("li");
    const name = describeRoutineName(routine, texts);
    item.append(createText("span", `${timeOf(startedAt)}–${timeOf(endedAt)} ${name}`, "what"));
    return item;
  }

  function createTask(task: Task): HTMLLIElement {
    const item = document.createElement("li");
    const text = createText("span", `✓ ${timeOf(task.doneAt!)} ${task.content}`, "what");
    text.title = [task.content, ...describeTask(task, locale(), texts)].join("\n");
    item.append(text);
    return item;
  }

  function timeOf(iso: string): string {
    return new Date(iso).toLocaleTimeString(locale(), {
      timeStyle: "short",
      timeZone: shown!.timeZone,
    });
  }

  function field(name: "start" | "end"): HTMLInputElement {
    return correctForm.elements.namedItem(name) as HTMLInputElement;
  }

  async function saveCorrection(): Promise<void> {
    const { id, startedAt, endedAt } = corrected!;
    // The field has no seconds, and one local hour may happen twice: what the
    // user did not touch is not sent, so it cannot change.
    const changed = (name: "start" | "end", saved: string) => {
      const { value } = field(name);
      if (value === toLocalInput(new Date(saved))) return undefined;
      return value === "" ? "" : new Date(value).toISOString();
    };
    const [start, end] = [changed("start", startedAt), changed("end", endedAt!)];
    if (start === undefined && end === undefined) return closeForm();
    const input = {
      id,
      ...(start !== undefined && { startedAt: start }),
      ...(end !== undefined && { endedAt: end }),
    };
    const save = correctForm.querySelector<HTMLButtonElement>("button.primary")!;
    if (!(await run(save, panel.correctSession(input)))) return;
    closeForm();
    await refresh();
    openExport.focus();
  }

  function readRange(): ExportRange {
    const values = new FormData(exportForm);
    const kind = String(values.get("range"));
    if (kind === "this-week" || kind === "last-week") return { kind };
    return { kind: "dates", from: String(values.get("from")), to: String(values.get("to")) };
  }

  function showDates(): void {
    // Not disabled fields: FormData would leave them out.
    exportForm.querySelector<HTMLElement>("[data-dates]")!.hidden = readRange().kind !== "dates";
  }

  async function saveExport(): Promise<void> {
    const save = exportForm.querySelector<HTMLButtonElement>("button.primary")!;
    const result = await run(save, panel.exportHistory(readRange()));
    if (!result || result.data === "cancelled") return;
    if (result.data === "saved") closeForm();
    showMessage(result.data === "saved" ? texts.exported : texts.nothingToExport);
  }

  function openForm(form: HTMLFormElement, button: HTMLElement): void {
    returnTo = button;
    showMessage("");
    week.hidden = true;
    form.hidden = false;
    if (form === exportForm && shown) {
      for (const name of ["from", "to"] as const) {
        (exportForm.elements.namedItem(name) as HTMLInputElement).value = shown[name];
      }
      showDates();
    }
    form.querySelector<HTMLElement>("input:checked, input:not([type=radio])")!.focus();
  }

  function closeForm(): void {
    // An error of the form means nothing without it.
    showMessage("");
    correctForm.hidden = exportForm.hidden = true;
    week.hidden = false;
    returnTo.focus();
  }

  function createButton(text: string, name: string): HTMLButtonElement {
    const button = document.createElement("button");
    label(button, text, name);
    return button;
  }

  function label(button: HTMLButtonElement, text: string, name: string): void {
    button.textContent = text;
    button.setAttribute("aria-label", `${text}: ${name}`);
  }

  // Always as text: a task may come from an AI.
  function createText(tag: string, text: string, className = ""): HTMLElement {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  }

  return {
    refresh,
    /** Starts at the current week. */
    async open(): Promise<void> {
      date = null;
      await refresh();
    },
    /** True if there was something to cancel. */
    cancelEditing(): boolean {
      if (correctForm.hidden && exportForm.hidden) return false;
      closeForm();
      return true;
    },
  };
}
