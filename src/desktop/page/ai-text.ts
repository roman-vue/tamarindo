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
  connected: "aiTestConnected",
  failed: "aiTestFailed",
  missing: "aiTestMissing",
  unchecked: "aiTestUnchecked",
} as const;

/** Says what was really checked, not more. */
export function describeTest({ tools, client }: AiTest, name: string, texts: PanelTexts): string {
  if (tools === null) return texts.aiTestNoAnswer;
  return texts[RESULTS[client]]
    .replace("{client}", () => name)
    .replace("{tools}", () => String(tools));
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
