import type { Routine, RoutineInput } from "../../core/routines.ts";
import type { PanelBridge, PanelTexts, Result } from "../panel-contract.ts";
import { describeRoutine } from "./routine-text.ts";

export interface RoutinesViewOptions {
  elements: {
    list: HTMLElement;
    empty: HTMLElement;
    create: HTMLButtonElement;
    form: HTMLFormElement;
    formTitle: HTMLElement;
    cancel: HTMLButtonElement;
  };
  panel: PanelBridge;
  locale(): string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run(control: HTMLButtonElement, action: Promise<Result>): Promise<unknown>;
  /** Reads the data again, which calls write. */
  reload(): Promise<void>;
}

export type RoutinesView = ReturnType<typeof createRoutinesView>;

const NEW_ROUTINE: RoutineInput = {
  name: "",
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  rounds: 4,
};
const NUMBERS = ["focusMinutes", "shortBreakMinutes", "longBreakMinutes", "rounds"] as const;

/** The list of routines, or the form of one of them. */
export function createRoutinesView(options: RoutinesViewOptions) {
  const { panel, locale, texts, run, reload } = options;
  const { list, empty, create, form, formTitle, cancel } = options.elements;
  const save = form.querySelector<HTMLButtonElement>("button.primary")!;
  let routines: Routine[] = [];
  let shownLocale = "";
  let editedId: number | null = null;

  create.addEventListener("click", () => open(null));
  cancel.addEventListener("click", () => close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = read();
    const id = editedId;
    const action =
      id === null ? panel.createRoutine(input) : panel.updateRoutine({ id, ...input });
    if (!(await run(save, action))) return;
    await reload();
    close();
  });

  function field(name: keyof RoutineInput): HTMLInputElement {
    return form.elements.namedItem(name) as HTMLInputElement;
  }

  function read(): RoutineInput {
    // An empty number is NaN: -1 gets a clear error, and zero would mean no break.
    const [focusMinutes, shortBreakMinutes, longBreakMinutes, rounds] = NUMBERS.map((name) => {
      const value = field(name).valueAsNumber;
      return Number.isNaN(value) ? -1 : value;
    }) as [number, number, number, number];
    return { name: field("name").value, focusMinutes, shortBreakMinutes, longBreakMinutes, rounds };
  }

  function open(routine: Routine | null): void {
    editedId = routine?.id ?? null;
    const values = routine ?? NEW_ROUTINE;
    formTitle.textContent = routine ? texts.editRoutine : texts.newRoutine;
    field("name").value = values.name;
    for (const name of NUMBERS) field(name).valueAsNumber = values[name];
    showForm(true);
    field("name").focus();
  }

  /** Goes back to the routine that was open. */
  function close(): void {
    showForm(false);
    const position = routines.findIndex(({ id }) => id === editedId);
    const edit = list.children[position]?.querySelector<HTMLElement>("button");
    (edit ?? create).focus();
  }

  function showForm(visible: boolean): void {
    form.hidden = !visible;
    list.hidden = create.hidden = visible;
    empty.hidden = visible || routines.length > 0;
  }

  function createItem(routine: Routine): HTMLLIElement {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = routine.name;
    const details = document.createElement("span");
    details.className = "quiet";
    details.textContent = describeRoutine(routine, texts);
    const text = document.createElement("div");
    text.className = "body";
    text.append(name, details);

    const edit = createButton(texts.edit, routine);
    edit.addEventListener("click", () => open(routine));
    const remove = createButton(texts.delete, routine);
    remove.addEventListener("click", () => void askAndRemove(remove, routine));
    // Leaving the button takes the question back.
    remove.addEventListener("blur", () => label(remove, texts.delete, routine));
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(edit, remove);
    item.append(text, actions);
    return item;
  }

  async function askAndRemove(button: HTMLButtonElement, routine: Routine): Promise<void> {
    if (button.textContent !== texts.confirmDelete) {
      label(button, texts.confirmDelete, routine);
      return;
    }
    if (!(await run(button, panel.deleteRoutine(routine.id)))) return;
    await reload();
    create.focus();
  }

  function createButton(text: string, routine: Routine): HTMLButtonElement {
    const button = document.createElement("button");
    label(button, text, routine);
    return button;
  }

  function label(button: HTMLButtonElement, text: string, routine: Routine): void {
    button.textContent = text;
    button.setAttribute("aria-label", `${text}: ${routine.name}`);
  }

  return {
    write(next: Routine[]): void {
      // A pomodoro may start meanwhile: the list only changes with the routines.
      if (locale() !== shownLocale || JSON.stringify(next) !== JSON.stringify(routines)) {
        shownLocale = locale();
        routines = next;
        list.replaceChildren(...routines.map(createItem));
      }
      if (form.hidden) empty.hidden = routines.length > 0;
    },
    /** True if there was something to cancel. */
    cancelEditing(): boolean {
      if (form.hidden) return false;
      close();
      return true;
    },
  };
}
