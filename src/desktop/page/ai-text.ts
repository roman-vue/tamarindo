import type { AiClient, AiTest, PanelTexts } from "../panel-contract.ts";

const STATES = {
  none: "aiNotConnected",
  found: "aiFound",
  working: "aiWorking",
  other: "aiOther",
  unknown: "aiUnknown",
} as const;

export function describeClient({ installed, connection }: AiClient, texts: PanelTexts): string {
  return installed ? texts[STATES[connection]] : texts.aiNotInstalled;
}

const RESULTS = {
  connected: ["aiWorks", "aiWorksText"],
  unchecked: ["aiUnchecked", "aiUncheckedText"],
  failed: ["aiFailed", "aiFailedText"],
  missing: ["aiMissing", "aiMissingText"],
  noAnswer: ["aiNoAnswer", "aiNoAnswerText"],
} as const;

export interface TestResult {
  title: string;
  text: string;
  /** What to ask the AI. Null when it would not work. */
  tryIt: string | null;
}

/** Says what was really checked, not more, and what to do next. */
export function describeTest(
  { tools, client }: AiTest,
  name: string,
  texts: PanelTexts,
): TestResult {
  const result = tools === null ? "noAnswer" : client;
  const write = (key: keyof PanelTexts) =>
    texts[key].replaceAll("{client}", () => name).replaceAll("{tools}", () => String(tools));
  const [title, text] = RESULTS[result];
  // Asking the AI is also the way to check what the app cannot.
  const canTry = result === "connected" || result === "unchecked";
  return { title: write(title), text: write(text), tryIt: canTry ? write("aiTry") : null };
}

/** "Hoy, 10:42" on the same day, and the date on any other. */
export function describeLastUse(
  usedAt: string | null,
  now: Date,
  locale: string,
  texts: PanelTexts,
): string {
  if (usedAt === null) return `${texts.aiLastUsed} ${texts.never}`;
  const date = new Date(usedAt);
  const time = date.toLocaleTimeString(locale, { timeStyle: "short" });
  const sameDay = date.toDateString() === now.toDateString();
  const day = sameDay ? texts.today : date.toLocaleDateString(locale, { dateStyle: "medium" });
  return `${texts.aiLastUsed} ${day}, ${time}`;
}
