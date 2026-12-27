import { expect, it } from "vitest";
import { describeDone, describeExpired, describeTotals, describeWeek } from "../../src/desktop/page/history-text.ts";
import { messagesFor } from "../../src/desktop/messages.ts";

const HOUR_MS = 3_600_000;
const EMPTY = { pomodoros: 0, focusMs: 0, workedMs: 0, normalOvertimeMs: 0, updateOvertimeMs: 0 };
const texts = messagesFor("es").panel;

it("has one line for each thing, and never mixes both kinds of overtime", () => {
  const totals = {
    pomodoros: 6,
    focusMs: 2.5 * HOUR_MS,
    workedMs: 25 * HOUR_MS,
    normalOvertimeMs: 1.5 * HOUR_MS,
    updateOvertimeMs: 4.5 * HOUR_MS,
  };
  expect(describeTotals(totals, texts)).toEqual([
    "6 pomodoros · 2 h 30 min de foco",
    "Jornada 25 h",
    "Extra normal 1 h 30 min",
    "Extra de actualización 4 h 30 min",
  ]);
});

it("leaves out what is empty, and knows one from many", () => {
  expect(describeTotals(EMPTY, texts)).toEqual([]);
  expect(describeTotals({ ...EMPTY, pomodoros: 1, focusMs: 600_000 }, texts)).toEqual([
    "1 pomodoro · 10 min de foco",
  ]);
});

it("says how many of the old pomodoros were cancelled", () => {
  const expired = {
    from: "2026-01-01",
    before: "2026-10-26",
    sessions: 12,
    pomodoros: 50,
    tasks: 8,
  };
  expect(describeExpired({ ...expired, cancelled: 2 }, texts)).toBe(
    "Jornadas: 12 · Pomodoros: 50 (2 cancelados) · Tareas hechas: 8",
  );
  expect(describeExpired({ ...expired, cancelled: 0 }, texts)).toBe(
    "Jornadas: 12 · Pomodoros: 50 · Tareas hechas: 8",
  );
});

it("counts the done tasks", () => {
  expect([1, 2].map((count) => describeDone(count, texts))).toEqual([
    "1 tarea hecha",
    "2 tareas hechas",
  ]);
});

// The dates are local: another time zone must not move them.
it("writes the week", () => {
  expect(describeWeek("2026-12-21", "2026-12-27", "es")).toMatch(/^21\D+27 dic 2026$/);
  expect(describeWeek("2026-12-28", "2027-01-03", "es")).toMatch(/^28 dic 2026\D+3 ene 2027$/);
});
