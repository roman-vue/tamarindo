import type { History } from "./history.ts";
import { FREE_POMODORO } from "./pomodoros.ts";
import type { TaskPlace } from "./tasks.ts";
import { localDateOf, localTimeOf, offsetOf } from "./time-zone.ts";

/** What depends on the language of the user. */
export interface CsvFormat {
  /** Excel expects ";" where the decimal mark is a comma. */
  separator: ";" | ",";
  headers: {
    date: string;
    type: string;
    detail: string;
    start: string;
    end: string;
    minutes: string;
    normalOvertime: string;
    updateOvertime: string;
    edited: string;
    timeZone: string;
    createdIn: string;
    doneIn: string;
  };
  pomodoro: string;
  task: string;
  /** A pomodoro without a routine. */
  free: string;
  session: string;
  update: string;
  yes: string;
  no: string;
}

/** Excel only reads accents well with this mark at the start. */
const BYTE_ORDER_MARK = "\uFEFF";

/**
 * One row for each pomodoro, for each day of a session, so every day adds up,
 * and for each task, without minutes: they are already in the others. Only what
 * is finished. Null when there is nothing to write.
 */
export function historyToCsv(history: History, format: CsvFormat): string | null {
  const { timeZone } = history;
  const rows = history.days.flatMap(({ date, pomodoros, sessions, tasks }) =>
    [
      ...pomodoros.map(({ routine, startedAt, endedAt, focusMs }) => ({
        start: startedAt,
        cells: [
          date,
          format.pomodoro,
          asPlainText(describeRoutine(routine)),
          ...timesOf(startedAt, endedAt),
          minutes(focusMs),
          "",
          "",
          "",
          describeZone(startedAt, endedAt, timeZone),
          "",
          "",
        ],
      })),
      ...sessions
        .filter(({ endedAt }) => endedAt !== null)
        .map(({ kind, partStart, partEnd, workedMs, overtimeMs, edited }) => ({
          start: partStart,
          cells: [
            date,
            kind === "update" ? format.update : format.session,
            "",
            ...timesOf(partStart, partEnd),
            minutes(workedMs),
            minutes(kind === "update" ? 0 : overtimeMs),
            minutes(kind === "update" ? overtimeMs : 0),
            edited ? format.yes : format.no,
            describeZone(partStart, partEnd, timeZone),
            "",
            "",
          ],
        })),
      ...tasks.map(({ content, createdAt, createdIn, doneAt, doneIn }) => ({
        start: doneAt!,
        cells: [
          date,
          format.task,
          asPlainText(content),
          ...timesOf(createdAt, doneAt!),
          "",
          "",
          "",
          "",
          describeZone(createdAt, doneAt!, timeZone),
          asPlainText(describePlace(createdIn)),
          asPlainText(describePlace(doneIn!)),
        ],
      })),
    ].sort((a, b) => a.start.localeCompare(b.start)),
  );
  if (rows.length === 0) return null;

  const lines = [Object.values(format.headers), ...rows.map(({ cells }) => cells)].map((cells) =>
    cells.map((cell) => quote(cell, format.separator)).join(format.separator),
  );
  return `${BYTE_ORDER_MARK}${lines.join("\r\n")}\r\n`;

  function describeRoutine(routine: string | null): string {
    return routine === FREE_POMODORO ? format.free : (routine ?? "");
  }

  function describePlace({ routine, workday }: TaskPlace): string {
    const name = workday?.kind === "update" ? format.update : format.session;
    const start = workday && timesOf(workday.startedAt, workday.startedAt)[0];
    return [describeRoutine(routine), workday && `${name} ${start}`].filter(Boolean).join(" · ");
  }

  function timesOf(start: string, end: string): string[] {
    return [start, end].map((date) => {
      const instant = Date.parse(date);
      return `${localDateOf(instant, timeZone)} ${localTimeOf(instant, timeZone)}`;
    });
  }
}

/** With the offset, because one local hour happens twice when the clocks go back. */
function describeZone(start: string, end: string, timeZone: string): string {
  const [first, last] = [start, end].map((date) => offsetOf(Date.parse(date), timeZone));
  return `${timeZone} (${first === last ? first : `${first} → ${last}`})`;
}

function minutes(ms: number): string {
  return String(Math.floor(ms / 60_000));
}

/** A spreadsheet would run a task like "=1+1". An AI can write the tasks. */
function asPlainText(text: string): string {
  return /^\s*[=+\-@＝＋－＠]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text;
}

function quote(cell: string, separator: string): string {
  if (!cell.includes(separator) && !/["\r\n]/.test(cell)) return cell;
  return `"${cell.replaceAll('"', '""')}"`;
}
