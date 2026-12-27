import type { Task, TaskStatus } from "../../core/tasks.ts";
import type { PanelBridge, PanelTexts, Result } from "../panel-contract.ts";
import { createPaging } from "./paging.ts";
import { describeTask } from "./task-text.ts";

type Control = HTMLButtonElement | HTMLInputElement;

export interface TasksViewOptions {
  elements: {
    /** The short list of the panel. */
    short: HTMLElement;
    all: HTMLElement;
    /** The buttons of the two lists, with their status in data-status. */
    tabs: HTMLElement;
    back: HTMLButtonElement;
    list: HTMLElement;
    /** Draws the next tasks of a long list. */
    more: HTMLButtonElement;
    empty: HTMLElement;
  };
  panel: PanelBridge;
  /** The language may change while the panel is open. */
  locale(): string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run(control: Control, action: Promise<Result>): Promise<unknown>;
  showMessage(text: string): void;
}

export type TasksView = ReturnType<typeof createTasksView>;

/** The short list of the panel, and the view with every task. */
export function createTasksView(options: TasksViewOptions) {
  const { panel, locale, texts, run, showMessage } = options;
  const { short, all, tabs, back, list, more, empty } = options.elements;
  const tabButtons = [...tabs.querySelectorAll<HTMLButtonElement>("button")];
  /** What the user marked in the short list. It stays there until the panel closes. */
  const touched = new Set<number>();
  const paging = createPaging();
  let status: TaskStatus = "pending";
  let stopEditing: (() => void) | undefined;
  let lastShort = 0;
  let lastRead = 0;

  for (const tab of tabButtons) {
    tab.addEventListener("click", () => {
      status = tab.dataset["status"] as TaskStatus;
      paging.reset();
      void refresh();
    });
  }
  more.addEventListener("click", async () => {
    const position = paging.more();
    await refresh();
    // The button may be gone, and the keyboard goes on from the new ones.
    focusControl(position, "done");
  });

  async function refreshShort(): Promise<void> {
    const id = ++lastShort;
    const loaded = await panel.loadTasks([...touched]);
    if (id !== lastShort) return;
    if (!loaded.ok) return showMessage(loaded.error);
    const { tasks, pending } = loaded.data;
    const focused = short.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset["id"]
      : undefined;
    short.replaceChildren(...tasks.map(createShortItem));
    short.hidden = tasks.length === 0;
    if (focused !== undefined) {
      short.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();
    }
    const shownPending = tasks.filter(({ doneAt }) => doneAt === null).length;
    all.textContent = pending > shownPending ? `${texts.allTasks} (${pending})` : texts.allTasks;
  }

  function createShortItem(task: Task): HTMLLIElement {
    const item = document.createElement("li");
    const label = document.createElement("label");
    const box = createDoneBox(task, async () => {
      touched.add(task.id);
      await run(box, setDone(task, box));
      await refreshShort();
    });
    box.dataset["id"] = String(task.id);
    const text = document.createElement("span");
    // Always as text: a task may come from an AI.
    text.textContent = task.content;
    text.title = task.content;
    label.classList.toggle("crossed", task.doneAt !== null);
    label.append(box, text);
    item.append(label);
    return item;
  }

  async function refresh(): Promise<void> {
    // A change from the AI must not take away what the user is writing.
    if (stopEditing) return;
    const id = ++lastRead;
    for (const tab of tabButtons) {
      tab.setAttribute("aria-pressed", String(tab.dataset["status"] === status));
    }
    const found = await panel.listTasks(status);
    if (id !== lastRead || stopEditing) return;
    if (!found.ok) return showMessage(found.error);
    const active = document.activeElement as HTMLElement | null;
    const position = [...list.children].findIndex((item) => item.contains(active));
    list.replaceChildren(...paging.cut(found.data).map(createItem));
    const label = paging.label(found.data.length, texts);
    more.hidden = label === null;
    more.textContent = label;
    if (position !== -1) focusControl(position, active?.dataset["control"]);
    empty.hidden = found.data.length > 0;
  }

  /** The list may have changed: the same place, or the last one. */
  function focusControl(position: number, name: string | undefined): void {
    const item = list.children[position] ?? list.lastElementChild;
    (item?.querySelector<HTMLElement>(`[data-control="${name}"]`) ?? back).focus();
  }

  async function act(control: Control, item: HTMLElement, action: Promise<Result>) {
    const position = [...list.children].indexOf(item);
    const done = await run(control, action);
    // Also after an error: the box must show what is saved.
    await refresh();
    if (done) focusControl(position, control.dataset["control"]);
  }

  function createItem(task: Task): HTMLLIElement {
    const item = document.createElement("li");
    const text = document.createElement("p");
    text.textContent = task.content;
    const details = document.createElement("div");
    details.className = "quiet";
    details.append(
      ...describeTask(task, locale(), texts).map((line) => {
        const node = document.createElement("div");
        node.className = "details";
        node.textContent = line;
        node.title = line;
        return node;
      }),
    );
    const edit = createButton("edit", texts.edit, task);
    edit.addEventListener("click", () => startEditing(task, item, body));
    const remove = createButton("delete", texts.delete, task);
    remove.addEventListener("click", () => {
      if (remove.textContent === texts.confirmDelete) {
        void act(remove, item, panel.deleteTask(task.id));
      } else {
        label(remove, texts.confirmDelete, task);
      }
    });
    // Leaving the button takes the question back.
    remove.addEventListener("blur", () => label(remove, texts.delete, task));
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(edit, remove);
    const body = document.createElement("div");
    body.className = "body";
    body.append(text, details, actions);
    const box = createDoneBox(task, () => act(box, item, setDone(task, box)));
    item.append(box, body);
    return item;
  }

  function startEditing(task: Task, item: HTMLElement, body: HTMLElement): void {
    const field = document.createElement("textarea");
    field.maxLength = 10_000;
    field.rows = 2;
    field.value = task.content;
    field.setAttribute("aria-label", texts.edit);
    const save = createButton("save", texts.save);
    save.className = "primary";
    const cancel = createButton("cancel", texts.cancel);
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(save, cancel);
    const editor = document.createElement("div");
    editor.className = "body";
    editor.append(field, actions);

    const position = [...list.children].indexOf(item);
    const rest = [tabs, back, more, ...list.children].filter((other) => other !== item) as HTMLElement[];
    for (const other of rest) other.inert = true;
    item.querySelector<HTMLInputElement>("input")!.disabled = true;
    body.replaceWith(editor);
    field.focus();

    const close = () => {
      if (stopEditing !== close) return;
      stopEditing = undefined;
      for (const other of rest) other.inert = false;
      void refresh().then(() => focusControl(position, "edit"));
    };
    stopEditing = close;
    cancel.addEventListener("click", close);
    save.addEventListener("click", async () => {
      if (await run(save, panel.editTask({ id: task.id, content: field.value }))) close();
    });
    field.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey) return;
      event.preventDefault();
      save.click();
    });
  }

  function setDone(task: Task, box: HTMLInputElement): Promise<Result> {
    return box.checked ? panel.markTaskDone(task.id) : panel.markTaskPending(task.id);
  }

  function createDoneBox(task: Task, onChange: () => unknown): HTMLInputElement {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = task.doneAt !== null;
    box.dataset["control"] = "done";
    box.setAttribute("aria-label", `${texts.done}: ${task.content}`);
    box.addEventListener("change", () => void onChange());
    return box;
  }

  function createButton(name: string, text: string, task?: Task): HTMLButtonElement {
    const button = document.createElement("button");
    button.dataset["control"] = name;
    label(button, text, task);
    return button;
  }

  function label(button: HTMLButtonElement, text: string, task?: Task): void {
    button.textContent = text;
    if (task) button.setAttribute("aria-label", `${text}: ${task.content}`);
  }

  return {
    refreshShort,
    refresh,
    /** Always starts with the pending ones. */
    async open(): Promise<void> {
      status = "pending";
      paging.reset();
      await refresh();
    },
    /** True if there was something to cancel. */
    cancelEditing(): boolean {
      if (!stopEditing) return false;
      stopEditing();
      return true;
    },
  };
}
