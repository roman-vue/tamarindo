import { describe, expect, it } from "vitest";
import { historyToCsv } from "../src/core/history-csv.ts";
import type { History, HistoryDay, HistoryPomodoro, HistorySession } from "../src/core/history.ts";
import type { Task } from "../src/core/tasks.ts";
import { messagesFor } from "../src/desktop/messages.ts";

const NO_TOTALS = {
  pomodoros: 0,
  focusMs: 0,
  workedMs: 0,
  normalOvertimeMs: 0,
  updateOvertimeMs: 0,
};
const es = messagesFor("es-CO").csv;
const ZONE = "America/Bogota (UTC-05:00)";

const createDay = (date: string, day: Partial<HistoryDay>): HistoryDay => ({
  date,
  pomodoros: [],
  sessions: [],
  tasks: [],
  totals: NO_TOTALS,
  ...day,
});

const createPomodoro = (changes: Partial<HistoryPomodoro> = {}): HistoryPomodoro => ({
  id: 1,
  routine: "Programar",
  startedAt: "2026-12-21T14:10:00.000Z",
  endedAt: "2026-12-21T14:35:00.000Z",
  focusMs: 25 * 60_000,
  ...changes,
});

const NOWHERE = { routine: null, workday: null };
const createTask = (changes: Partial<Task> = {}): Task => ({
  id: 1,
  content: "Revisar API",
  createdAt: "2026-12-20T14:10:00.000Z",
  createdIn: NOWHERE,
  doneAt: "2026-12-21T14:35:00.000Z",
  doneIn: NOWHERE,
  ...changes,
});

function createSession(start: string, end: string, changes: Partial<HistorySession> = {}) {
  const [partStart, partEnd] = [start, end].map((date) => new Date(date).toISOString()) as [
    string,
    string,
  ];
  const workedMs = Date.parse(partEnd) - Date.parse(partStart);
  return {
    id: 1,
    kind: "normal" as const,
    startedAt: partStart,
    endedAt: partEnd,
    edited: false,
    partStart,
    partEnd,
    workedMs,
    overtimeMs: 0,
    ...changes,
  };
}

const write = (days: HistoryDay[], timeZone = "America/Bogota", format = es) => {
  const history: History = {
    from: "2026-12-21",
    to: "2026-12-27",
    timeZone,
    days,
    totals: NO_TOTALS,
  };
  return historyToCsv(history, format);
};
/** Only the rows, without the mark, the headers or the last line break. */
const rowsOf = (days: HistoryDay[], timeZone?: string) =>
  write(days, timeZone)!.split("\r\n").slice(1, -1);
const taskCell = (task: string) =>
  rowsOf([createDay("2026-12-21", { tasks: [createTask({ content: task })] })])
    .join("\r\n")
    .split(";2026-12-20 09:10")[0]!
    .replace("2026-12-21;Tarea;", "");

describe("history as CSV", () => {
  it("writes the example of the design", () => {
    const rows = rowsOf([
      createDay("2026-12-21", {
        pomodoros: [createPomodoro()],
        sessions: [
          createSession("2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00", {
            overtimeMs: 3_600_000,
          }),
          createSession("2026-12-21T20:00-05:00", "2026-12-21T22:00-05:00", {
            kind: "update",
            overtimeMs: 7_200_000,
            edited: true,
          }),
        ],
      }),
    ]);
    expect(rows).toEqual([
      `2026-12-21;Jornada;;2026-12-21 07:30;2026-12-21 18:00;630;60;0;No;${ZONE};;`,
      `2026-12-21;Pomodoro;Programar;2026-12-21 09:10;2026-12-21 09:35;25;;;;${ZONE};;`,
      `2026-12-21;Actualización;;2026-12-21 20:00;2026-12-21 22:00;120;0;120;Sí;${ZONE};;`,
    ]);
  });

  it("writes a task with where it was created and done, and without minutes", () => {
    const session = { id: 1, startedAt: "2026-12-21T12:30:00.000Z" };
    const task = createTask({
      createdIn: { routine: null, workday: { ...session, kind: "update" } },
      doneIn: { routine: "Programar", workday: { ...session, kind: "normal" } },
    });
    const free = createTask({ doneIn: { routine: "free", workday: null } });
    const row = `2026-12-21;Tarea;Revisar API;2026-12-20 09:10;2026-12-21 09:35;;;;;${ZONE}`;
    expect(rowsOf([createDay("2026-12-21", { tasks: [task, free] })])).toEqual([
      `${row};Actualización 2026-12-21 07:30;Programar · Jornada 2026-12-21 07:30`,
      `${row};;Libre`,
    ]);
  });

  // The user writes that name.
  it("writes the name of a routine as plain text too", () => {
    const place = { routine: "=1+1", workday: null };
    const [pomodoro, task] = rowsOf([
      createDay("2026-12-21", {
        pomodoros: [createPomodoro({ routine: "=1+1" })],
        tasks: [createTask({ createdIn: place, doneIn: place })],
      }),
    ]);
    expect(pomodoro).toContain(";Pomodoro;'=1+1;");
    expect(task!.endsWith(";'=1+1;'=1+1")).toBe(true);
  });

  it.each([
    ["free", "Libre"],
    // The old ones did not save it.
    [null, ""],
  ])("writes a pomodoro of the routine %j", (routine, cell) => {
    const [row] = rowsOf([createDay("2026-12-21", { pomodoros: [createPomodoro({ routine })] })]);
    expect(row!.startsWith(`2026-12-21;Pomodoro;${cell};2026-12-21 09:10`)).toBe(true);
  });

  it("starts with the mark that Excel needs for the accents, and the headers", () => {
    const csv = write([createDay("2026-12-21", { pomodoros: [createPomodoro()] })])!;
    expect(csv.startsWith("\uFEFFFecha;Tipo;Detalle;Inicio;Fin;Minutos;Extra normal (min);")).toBe(
      true,
    );
    // The new columns are the last ones, so an old spreadsheet still works.
    expect(csv.split("\r\n")[0]!.endsWith(";Creada en;Hecha en")).toBe(true);
  });

  it("uses commas in English", () => {
    const days = [createDay("2026-12-21", { tasks: [createTask({ content: "a;b, c" })] })];
    const csv = write(days, "America/Bogota", messagesFor("en-US").csv)!;
    expect(csv).toContain('2026-12-21,Task,"a;b, c",2026-12-20 09:10');
  });

  it.each([
    ["=SUMA(A1:A9)", "'=SUMA(A1:A9)"],
    ["+1", "'+1"],
    ["-1", "'-1"],
    ["@cmd", "'@cmd"],
    ["  =1+1", "'  =1+1"],
    ["＝1+1", "'＝1+1"],
    ['=HYPERLINK("x";"y")', `"'=HYPERLINK(""x"";""y"")"`],
    ["a = b", "a = b"],
    ["a;b", '"a;b"'],
    ['say "hi"', '"say ""hi"""'],
    ["two\nlines", '"two\nlines"'],
  ])("writes the task %j as plain text", (task, cell) => {
    expect(taskCell(task)).toBe(cell);
  });

  it("leaves out what is still active, and is null when nothing is left", () => {
    const active = createSession("2026-12-21T07:30-05:00", "2026-12-21T08:00-05:00", {
      endedAt: null,
    });
    expect(write([createDay("2026-12-21", { sessions: [active] })])).toBeNull();
    expect(write([])).toBeNull();
  });

  // 01:30 happens twice that night: only the offset tells which one it is.
  it("shows the change of offset", () => {
    const session = createSession("2026-11-01T01:30-04:00", "2026-11-01T01:30-05:00");
    const [row] = rowsOf([createDay("2026-11-01", { sessions: [session] })], "America/New_York");
    expect(row).toContain("2026-11-01 01:30;2026-11-01 01:30;60;");
    expect(row).toContain("America/New_York (UTC-04:00 → UTC-05:00)");
  });

  it.each([
    ["UTC", "UTC (UTC+00:00)"],
    ["Asia/Kolkata", "Asia/Kolkata (UTC+05:30)"],
  ])("writes the offset of %s", (timeZone, text) => {
    const days = [createDay("2026-12-21", { pomodoros: [createPomodoro()] })];
    expect(rowsOf(days, timeZone)[0]!.endsWith(`;${text};;`)).toBe(true);
  });
});
