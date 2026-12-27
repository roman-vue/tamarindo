import type { NoteStatus } from "../../core/notes.ts";
import type { EditDraft, ListedNote, PanelBridge, PanelTexts, Result } from "../panel-contract.ts";

const SEARCH_DELAY_MS = 150;
// Written here because the page only takes types from the core.
const NOTE_STATUSES: readonly NoteStatus[] = ["pending", "done", "archived"];

type Control = HTMLButtonElement | HTMLInputElement;

export interface NotesViewOptions {
  elements: {
    /** The buttons of the three lists, with their status in data-status. */
    tabs: HTMLElement;
    back: HTMLButtonElement;
    search: HTMLInputElement;
    list: HTMLElement;
    empty: HTMLElement;
  };
  panel: PanelBridge;
  locale: string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run(control: Control, action: Promise<Result>): Promise<unknown>;
  showMessage(text: string): void;
}

export type NotesView = ReturnType<typeof createNotesView>;

/** Every note, in three lists. While one is being edited, the rest waits. */
export function createNotesView(options: NotesViewOptions) {
  const { panel, texts, run, showMessage } = options;
  const { tabs, back, search, list, empty } = options.elements;
  const tabButtons = [...tabs.querySelectorAll<HTMLButtonElement>("button")];
  const day = new Intl.DateTimeFormat(options.locale, { dateStyle: "medium" });
  let status: NoteStatus = "pending";
  let stopEditing: (() => void) | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRead = 0;
  let shown: ListedNote[] = [];

  for (const tab of tabButtons) {
    tab.addEventListener("click", () => {
      status = tab.dataset["status"] as NoteStatus;
      void refresh();
    });
  }
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void refresh(), SEARCH_DELAY_MS);
  });

  async function refresh(): Promise<void> {
    // A change from the AI must not take away what the user is writing.
    if (stopEditing) return;
    const id = ++lastRead;
    for (const tab of tabButtons) {
      tab.setAttribute("aria-pressed", String(tab.dataset["status"] === status));
    }
    const found = await panel.listNotes({ status, text: search.value });
    if (id !== lastRead || stopEditing) return;
    if (!found.ok) return showMessage(found.error);
    const focused = focusedControl();
    shown = found.data;
    list.replaceChildren(...shown.map(createItem));
    if (focused) focusControl(focused.position, focused.name);
    empty.hidden = found.data.length > 0;
    empty.textContent = search.value.trim() === "" ? texts.emptyList : texts.noMatches;
  }

  function focusedControl() {
    const control = document.activeElement as HTMLElement | null;
    const position = [...list.children].findIndex((item) => item.contains(control));
    return position === -1 ? null : { position, name: control?.dataset["control"] };
  }

  /** The list may have changed: the same place, or the last one. */
  function focusControl(position: number, name: string | undefined): void {
    const item = list.children[position] ?? list.lastElementChild;
    (item?.querySelector<HTMLElement>(`[data-control="${name}"]`) ?? search).focus();
  }

  function createItem(note: ListedNote): HTMLLIElement {
    const item = document.createElement("li");
    const text = document.createElement("p");
    // Always as text: a note may come from an AI or from the clipboard.
    text.textContent = note.content;
    const details = document.createElement("span");
    details.className = "quiet details";
    details.textContent = [day.format(new Date(note.date)), ...note.tags].join(" · ");

    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(details);
    const body = document.createElement("div");
    body.className = "body";
    body.append(text, actions);

    if (status === "archived") {
      actions.append(createAction("restore", texts.restore, panel.restoreNote));
      item.append(body);
      return item;
    }
    const edit = createButton("edit", texts.edit, note);
    edit.addEventListener("click", () => startEditing(note, item, body));
    actions.append(edit, createAction("archive", texts.archive, panel.archiveNote));
    item.append(createDoneBox(note, status === "done", (box) => act(box, item, setDone(box))), body);
    return item;

    function setDone(box: HTMLInputElement): Promise<Result> {
      return box.checked ? panel.markNoteDone(note.id) : panel.markNotePending(note.id);
    }

    function createAction(name: string, label: string, action: (id: number) => Promise<Result>) {
      const button = createButton(name, label, note);
      button.addEventListener("click", () => void act(button, item, action(note.id)));
      return button;
    }
  }

  async function act(control: Control, item: HTMLElement, action: Promise<Result>) {
    const position = [...list.children].indexOf(item);
    const done = await run(control, action);
    // Also after an error: the box must show what is saved.
    await refresh();
    if (done) focusControl(position, control.dataset["control"]);
  }

  function startEditing(
    note: ListedNote,
    item: HTMLElement,
    body: HTMLElement,
    content = note.content,
  ): void {
    const field = document.createElement("textarea");
    field.maxLength = 10_000;
    field.rows = 4;
    field.value = content;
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
    const rest = [tabs, back, search, ...list.children].filter((other) => other !== item);
    const box = item.querySelector<HTMLInputElement>("input");
    for (const other of rest) (other as HTMLElement).inert = true;
    if (box) box.disabled = true;
    body.replaceWith(editor);
    field.focus();
    // The window may close at any moment, so every change is kept.
    field.addEventListener("input", () => {
      void panel.saveEditDraft({ id: note.id, status, content: field.value });
    });

    const stop = async () => {
      if (stopEditing !== close) return;
      stopEditing = undefined;
      void panel.saveEditDraft(null);
      for (const other of rest) (other as HTMLElement).inert = false;
      await refresh();
      focusControl(position, "edit");
    };
    const close = () => void stop();
    stopEditing = close;
    cancel.addEventListener("click", close);
    save.addEventListener("click", async () => {
      if (await run(save, panel.updateNote({ id: note.id, content: field.value }))) await stop();
    });
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) save.click();
    });
  }

  function createButton(name: string, label: string, note?: ListedNote): HTMLButtonElement {
    const button = document.createElement("button");
    button.dataset["control"] = name;
    button.textContent = label;
    if (note) button.setAttribute("aria-label", `${label}: ${note.content}`);
    return button;
  }

  function createDoneBox(
    note: ListedNote,
    checked: boolean,
    onChange: (box: HTMLInputElement) => unknown,
  ): HTMLInputElement {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = checked;
    box.dataset["control"] = "done";
    box.setAttribute("aria-label", `${texts.done}: ${note.content}`);
    box.addEventListener("change", () => void onChange(box));
    return box;
  }

  return {
    refresh,
    /** Opens the editor again with what the user wrote before closing the panel. */
    async resume(draft: EditDraft): Promise<void> {
      const others = NOTE_STATUSES.filter((other) => other !== draft.status);
      search.value = "";
      // Another client may have moved the note to another list.
      for (status of [draft.status, ...others]) {
        await refresh();
        const position = shown.findIndex(({ id }) => id === draft.id);
        const item = list.children[position] as HTMLElement | undefined;
        const body = item?.querySelector<HTMLElement>(".body");
        if (item && body) return startEditing(shown[position]!, item, body, draft.content);
      }
    },
    /** True if there was something to cancel. */
    cancelEditing(): boolean {
      if (!stopEditing) return false;
      stopEditing();
      return true;
    },
  };
}
