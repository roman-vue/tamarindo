import type { ExpiredHistory, RetentionStatus, RetentionWeeks } from "../../core/retention.ts";
import type { PanelBridge, PanelTexts, Result } from "../panel-contract.ts";
import { describeDate, describeExpired } from "./history-text.ts";

export interface RetentionViewOptions {
  elements: {
    choice: HTMLSelectElement;
    /** Where the copies of the database are. */
    folders: NodeListOf<HTMLElement>;
    before: HTMLElement;
    counts: HTMLElement;
    exportFirst: HTMLButtonElement;
    accept: HTMLButtonElement;
    later: HTMLButtonElement;
  };
  panel: PanelBridge;
  /** The language may change while the panel is open. */
  locale(): string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run<T>(
    control: HTMLButtonElement | HTMLSelectElement,
    action: Promise<Result<T>>,
  ): Promise<{ ok: true; data: T } | null>;
  showMessage(text: string): void;
  /** Shows the question, or leaves it. */
  showQuestion(visible: boolean): void;
  reload(): Promise<void>;
}

export type RetentionView = ReturnType<typeof createRetentionView>;

const FOREVER = "forever";

/** The choice in the settings, and the question before anything is deleted. */
export function createRetentionView(options: RetentionViewOptions) {
  const { panel, locale, texts, run, showMessage, showQuestion, reload } = options;
  const { choice, folders, before, counts, exportFirst, accept, later } = options.elements;
  let saved: RetentionStatus;
  /** A shorter time that still waits for the yes. Null for the question at the start. */
  let proposal: { weeks: RetentionWeeks } | null = null;
  let expired: ExpiredHistory | null = null;

  choice.addEventListener("change", () => void choose());
  accept.addEventListener("click", () => void confirm());
  later.addEventListener("click", () => void postpone());
  exportFirst.addEventListener("click", async () => {
    const range = { kind: "expiring", weeks: chosenWeeks() } as const;
    const result = await run(exportFirst, panel.exportHistory(range));
    if (result?.data === "saved") showMessage(texts.exported);
  });

  const chosenWeeks = () => (proposal ? proposal.weeks : saved.weeks);

  async function choose(): Promise<void> {
    const weeks = (choice.value === FOREVER ? null : Number(choice.value)) as RetentionWeeks;
    const preview = await run(choice, panel.previewRetention(weeks));
    if (!preview) return writeChoice();
    if (preview.data && (weeks ?? Infinity) < (saved.weeks ?? Infinity)) {
      proposal = { weeks };
      writeQuestion(preview.data);
      showQuestion(true);
      return;
    }
    if (await run(choice, panel.chooseRetention({ weeks }))) showMessage(texts.saved);
    await reload();
  }

  async function confirm(): Promise<void> {
    if (!expired) return;
    const { from: _from, ...seen } = expired;
    const weeks = chosenWeeks();
    const done = await run(accept, panel.chooseRetention({ weeks, seen }));
    if (!done) {
      // It changed meanwhile: the user has to see the new numbers.
      const preview = await panel.previewRetention(weeks);
      if (preview.ok && preview.data) writeQuestion(preview.data);
      return;
    }
    await leave();
    showMessage(texts.historyDeleted);
  }

  async function postpone(): Promise<void> {
    // Without a yes, a shorter time is not saved.
    if (!proposal && !(await run(later, panel.postponeRetention()))) return;
    await leave();
  }

  async function leave(): Promise<void> {
    const wasProposal = proposal !== null;
    proposal = null;
    if (wasProposal) showQuestion(false);
    await reload();
    if (wasProposal) choice.focus();
  }

  function writeChoice(): void {
    if (choice.lang !== locale()) {
      choice.replaceChildren(
        ...[4, 8, 26].map((weeks) => new Option(`${weeks} ${texts.weeks}`, String(weeks))),
        new Option(texts.forever, FOREVER),
      );
      choice.lang = locale();
    }
    choice.value = saved.weeks === null ? FOREVER : String(saved.weeks);
  }

  function writeQuestion(next: ExpiredHistory): void {
    expired = next;
    before.textContent = describeDate(next.before, locale(), { dateStyle: "medium" });
    counts.textContent = describeExpired(next, texts);
  }

  return {
    write(status: RetentionStatus, folder: string): void {
      saved = status;
      for (const node of folders) node.textContent = folder;
      if (proposal) return;
      writeChoice();
      if (status.waiting) writeQuestion(status.waiting);
    },
    /** The question must stay open when something else changes. */
    isAsking: () => proposal !== null,
    /** Leaves the question without a yes. True if there was one. */
    cancelEditing(): boolean {
      if (!proposal) return false;
      void leave();
      return true;
    },
  };
}
