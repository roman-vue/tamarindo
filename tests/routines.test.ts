import { describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../src/core/errors.ts";
import { createRoutinesService } from "../src/core/routines.ts";
import { createRoutinesRepository } from "../src/db/routines-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const READ = {
  name: "Leer",
  focusMinutes: 30,
  shortBreakMinutes: 0,
  longBreakMinutes: 10,
  rounds: 3,
};

function setup() {
  const database = createTempDatabase();
  const onChange = vi.fn();
  const routines = createRoutinesService(createRoutinesRepository(database.db), onChange);
  return {
    routines,
    onChange,
    names: () => routines.list().map(({ name }) => name),
    reopen: () => createRoutinesService(createRoutinesRepository(database.reopen())),
  };
}

it("starts with the three routines of the design", () => {
  const values = setup().routines.list().map((routine) => Object.values(routine).slice(1));
  // Name, focus, short break, long break and rounds.
  expect(values).toEqual([
    ["Programar", 25, 5, 15, 4],
    ["Estudiar", 50, 10, 20, 2],
    ["Rápido", 15, 0, 0, 1],
  ]);
});

it("creates, edits and deletes, also after opening the app again", () => {
  const { routines, reopen } = setup();
  const created = routines.create({ ...READ, name: "  Leer " });
  expect(created).toEqual({ id: 4, ...READ });
  expect(routines.update(4, { ...READ, rounds: 1 }).rounds).toBe(1);
  routines.remove(1);
  const reopened = reopen().list();
  expect(reopened.map(({ name }) => name)).toEqual(["Estudiar", "Rápido", "Leer"]);
  expect(reopened.at(-1)).toEqual({ id: 4, ...READ, rounds: 1 });
});

it("can delete every routine, and they do not come back", () => {
  const { routines, reopen } = setup();
  for (const { id } of routines.list()) routines.remove(id);
  expect(reopen().list()).toEqual([]);
});

describe("limits", () => {
  it.each([
    { focusMinutes: 1, shortBreakMinutes: 0, longBreakMinutes: 0, rounds: 1 },
    { focusMinutes: 180, shortBreakMinutes: 60, longBreakMinutes: 60, rounds: 12 },
  ])("accepts %j", (values) => {
    expect(setup().routines.create({ ...READ, ...values })).toMatchObject(values);
  });

  it.each([
    { name: "  " },
    { name: "x".repeat(41) },
    { focusMinutes: 0 },
    { focusMinutes: 181 },
    { focusMinutes: 1.5 },
    { shortBreakMinutes: -1 },
    { longBreakMinutes: 61 },
    { rounds: 0 },
    { rounds: 13 },
    { rounds: Number.NaN },
  ])("rejects %j when creating and editing, and changes nothing", (values) => {
    const { routines, onChange } = setup();
    const before = routines.list();
    expect(() => routines.create({ ...READ, ...values })).toThrow(ValidationError);
    expect(() => routines.update(1, { ...READ, ...values })).toThrow(ValidationError);
    expect(routines.list()).toEqual(before);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("names", () => {
  // "Libre" is how the panel calls a pomodoro without a routine.
  it.each(["Programar", " rapido ", "ESTUDIAR", "Libre", "free"])("does not repeat %o", (name) => {
    const { routines, names } = setup();
    expect(() => routines.create({ ...READ, name })).toThrow(ConflictError);
    expect(names()).toHaveLength(3);
  });

  it("can keep its own name when it is edited, but not take another one", () => {
    const { routines } = setup();
    expect(routines.update(1, { ...READ, name: "programar" }).name).toBe("programar");
    expect(() => routines.update(1, { ...READ, name: "Estudiar" })).toThrow(ConflictError);
  });

  it("are found without case or accents", () => {
    const { routines } = setup();
    expect(routines.findByName(" RAPIDO ").name).toBe("Rápido");
    expect(() => routines.findByName("Leer")).toThrow(NotFoundError);
  });
});

it("fails with a routine that does not exist", () => {
  const { routines, onChange } = setup();
  expect(() => routines.update(9, READ)).toThrow(NotFoundError);
  expect(() => routines.remove(9)).toThrow(NotFoundError);
  expect(onChange).not.toHaveBeenCalled();
});
