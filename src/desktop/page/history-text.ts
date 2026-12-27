import type { HistoryTotals } from "../../core/history.ts";
import type { ExpiredHistory } from "../../core/retention.ts";
import type { PanelTexts } from "../panel-contract.ts";
import { formatDuration } from "./format.ts";

type Texts = Pick<
  PanelTexts,
  "pomodoroOne" | "pomodoroMany" | "ofFocus" | "workedTime" | "normalOvertime" | "updateOvertime"
>;

/** One line for each thing that has time. */
export function describeTotals(totals: HistoryTotals, texts: Texts): string[] {
  const { workedMs, normalOvertimeMs, updateOvertimeMs } = totals;
  const lines = [];
  if (totals.pomodoros > 0) lines.push(describePomodoros(totals, texts));
  if (workedMs > 0) lines.push(`${texts.workedTime} ${formatDuration(workedMs)}`);
  if (normalOvertimeMs > 0) {
    lines.push(`${texts.normalOvertime} ${formatDuration(normalOvertimeMs)}`);
  }
  if (updateOvertimeMs > 0) {
    lines.push(`${texts.updateOvertime} ${formatDuration(updateOvertimeMs)}`);
  }
  return lines;
}

export function describePomodoros({ pomodoros, focusMs }: HistoryTotals, texts: Texts): string {
  const name = pomodoros === 1 ? texts.pomodoroOne : texts.pomodoroMany;
  return `${pomodoros} ${name} · ${formatDuration(focusMs)} ${texts.ofFocus}`;
}

/** What the retention is about to delete. */
export function describeExpired(
  { sessions, pomodoros, cancelled, tasks }: ExpiredHistory,
  texts: Pick<PanelTexts, "sessionsCount" | "pomodorosCount" | "ofCancelled" | "tasksCount">,
): string {
  const note = cancelled > 0 ? ` (${cancelled} ${texts.ofCancelled})` : "";
  return [
    `${texts.sessionsCount}: ${sessions}`,
    `${texts.pomodorosCount}: ${pomodoros}${note}`,
    `${texts.tasksCount}: ${tasks}`,
  ].join(" · ");
}

export function describeDone(count: number, texts: Pick<PanelTexts, "taskOne" | "taskMany">): string {
  return `${count} ${count === 1 ? texts.taskOne : texts.taskMany}`;
}

/** "21 – 27 dic 2026". The dates are local, so they are read as UTC to not move. */
export function describeWeek(from: string, to: string, locale: string): string {
  const format = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return format.formatRange(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`));
}

export function describeDate(date: string, locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
