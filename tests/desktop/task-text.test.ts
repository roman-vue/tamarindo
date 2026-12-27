import { expect, it } from "vitest";
import type { Task } from "../../src/core/tasks.ts";
import { messagesFor } from "../../src/desktop/messages.ts";
import { describeRoutineName, describeTask } from "../../src/desktop/page/task-text.ts";

const texts = messagesFor("es").panel;
// Noon in UTC, so it is the same day in every computer that runs the tests.
const task: Task = {
  id: 1,
  content: "Revisar API",
  createdAt: "2026-12-21T12:00:00.000Z",
  createdIn: { routine: null, workday: null },
  doneAt: null,
  doneIn: null,
};
const session = { id: 1, startedAt: "2026-12-21T12:00:00.000Z" };

it("says when a pending task was created", () => {
  expect(describeTask(task, "es", texts)).toEqual(["Creada 21 dic 2026"]);
});

it("says where it was created and done", () => {
  const done: Task = {
    ...task,
    createdIn: { routine: "free", workday: { ...session, kind: "update" } },
    doneAt: "2026-12-22T12:00:00.000Z",
    doneIn: { routine: "Programar", workday: { ...session, kind: "normal" } },
  };
  expect(describeTask(done, "es", texts)).toEqual([
    "Hecha 22 dic 2026 · Programar · Jornada",
    "Creada 21 dic 2026 · Libre · Actualización",
  ]);
});

it.each([
  ["Programar", "Programar"],
  ["free", "Libre"],
  [null, "Pomodoro"],
])("names the pomodoro of the routine %j", (routine, name) => {
  expect(describeRoutineName(routine, texts)).toBe(name);
});
