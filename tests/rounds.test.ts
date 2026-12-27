import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../src/core/errors.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import type { SeenStep } from "../src/core/rounds.ts";
import { createRoutinesService } from "../src/core/routines.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createRoutinesRepository } from "../src/db/routines-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const START = Date.parse("2026-12-26T15:00:00.000Z");
const PROGRAMAR = {
  name: "Programar",
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  rounds: 4,
};

function setup() {
  let time = START;
  const clock = () => new Date(time);
  const database = createTempDatabase();
  const open = (db = database.db) => {
    const routines = createRoutinesService(createRoutinesRepository(db));
    const repository = createPomodorosRepository(db);
    const pomodoros = createPomodorosService(repository, clock, undefined, routines.findByName);
    return { routines, pomodoros };
  };
  let app = open();

  /** The step as the panel sends it back. */
  const seen = (): SeenStep => {
    const { round, step, waiting } = app.pomodoros.currentRoutine()!;
    return { round, step, waiting };
  };
  /** Like "short_break 2 waiting", or null without a routine. */
  const position = () => {
    if (!app.pomodoros.currentRoutine()) return null;
    const { round, step, waiting } = seen();
    return `${step} ${round}${waiting ? " waiting" : ""}`;
  };
  return {
    get pomodoros() {
      return app.pomodoros;
    },
    get routines() {
      return app.routines;
    },
    start: (routine = "Programar") => app.pomodoros.start({ task: "Focus", routine }),
    pass: (minutes: number) => {
      time += minutes * 60_000;
    },
    seen,
    position,
    next: () => {
      app.pomodoros.next(seen());
      return position();
    },
    skip: () => {
      app.pomodoros.skipBreak(seen());
      return position();
    },
    reopen: () => {
      app = open(database.reopen());
    },
    saved: () =>
      createPomodorosRepository(database.db)
        .listFinishedBetween("2026-01-01", "2028-01-01")
        .map(({ plannedMinutes }) => plannedMinutes),
    statuses: () =>
      database.db.prepare("SELECT status FROM pomodoros ORDER BY id").all().map((row) => row["status"]),
  };
}

describe("a whole routine", () => {
  it("has short breaks between the rounds, and a long one after the last", () => {
    const { start, next, pass, position, saved, pomodoros } = setup();
    start();
    const steps = [position()];
    for (let click = 1; click <= 8; click++) {
      pass(pomodoros.currentRoutine()!.plannedMinutes);
      steps.push(next());
    }
    expect(steps).toEqual([
      "focus 1",
      "short_break 1",
      "focus 2",
      "short_break 2",
      "focus 3",
      "short_break 3",
      "focus 4",
      "long_break 4",
      null,
    ]);
    // Only the focus is saved as a pomodoro.
    expect(saved()).toEqual([25, 25, 25, 25]);
    expect(pomodoros.current()).toBeNull();
  });

  it("goes from focus to focus without breaks, and ends after the last one", () => {
    const { routines, start, next, saved } = setup();
    routines.create({ ...PROGRAMAR, name: "Sprint", shortBreakMinutes: 0, longBreakMinutes: 0, rounds: 2 });
    start("Sprint");
    expect(next()).toBe("focus 2");
    expect(next()).toBeNull();
    expect(saved()).toEqual([25, 25]);
  });

  it("ends after its only focus in Rápido", () => {
    const { start, next, pomodoros } = setup();
    expect(start("rapido").plannedMinutes).toBe(15);
    expect(pomodoros.currentRoutine()!.next).toBeNull();
    expect(next()).toBeNull();
  });
});

describe("time", () => {
  it("never starts the next step by itself", () => {
    const { start, next, pass, position, pomodoros } = setup();
    start();
    pass(600);
    expect(position()).toBe("focus 1");
    expect(pomodoros.currentRoutine()!.remainingSeconds).toBe(0);
    next();
    pass(600);
    expect(position()).toBe("short_break 1");
    expect(pomodoros.currentRoutine()!.remainingSeconds).toBe(0);
  });

  it("counts each step from its own start", () => {
    const { start, next, pass, pomodoros } = setup();
    start();
    pass(30);
    next();
    pass(2);
    expect(pomodoros.currentRoutine()).toEqual({
      name: "Programar",
      task: "Focus",
      round: 1,
      step: "short_break",
      rounds: 4,
      waiting: false,
      plannedMinutes: 5,
      startedAt: "2026-12-26T15:30:00.000Z",
      remainingSeconds: 180,
      next: { round: 2, step: "focus" },
    });
  });
});

describe("finishing only the focus", () => {
  it("leaves the break waiting, with its time complete", () => {
    const { start, next, pass, pomodoros, position, saved } = setup();
    start();
    pass(10);
    expect(pomodoros.finish().status).toBe("finished");
    pass(60);
    expect(position()).toBe("short_break 1 waiting");
    expect(pomodoros.currentRoutine()).toMatchObject({ startedAt: null, remainingSeconds: 300 });
    expect(saved()).toEqual([25]);
    expect(() => pomodoros.finish()).toThrow(NotFoundError);
    expect(next()).toBe("short_break 1");
  });

  it("leaves the next focus waiting when there is no break", () => {
    const { routines, start, next, pomodoros, position } = setup();
    routines.create({ ...PROGRAMAR, name: "Sprint", shortBreakMinutes: 0 });
    start("Sprint");
    pomodoros.finish();
    expect(position()).toBe("focus 2 waiting");
    expect(pomodoros.current()).toBeNull();
    expect(next()).toBe("focus 2");
    expect(pomodoros.current()?.task).toBe("Focus");
  });
});

describe("skipping a break", () => {
  it.each(["when the focus ends", "while it waits", "while it runs"])("works %s", (moment) => {
    const { start, skip, next, pass, pomodoros, saved } = setup();
    start();
    pass(25);
    if (moment === "while it waits") pomodoros.finish();
    if (moment === "while it runs") next();
    expect(skip()).toBe("focus 2");
    expect(saved()).toEqual([25]);
    expect(pomodoros.current()?.remainingSeconds).toBe(1500);
  });

  it("completes the routine if it is the long one", () => {
    const { start, skip, next, saved } = setup();
    start("Estudiar");
    skip();
    expect(next()).toBe("long_break 2");
    expect(skip()).toBeNull();
    expect(saved()).toEqual([50, 50]);
  });

  it("fails when there is none, and changes nothing", () => {
    const { start, skip, position, statuses } = setup();
    start("Rápido");
    expect(skip).toThrow(ConflictError);
    expect(position()).toBe("focus 1");
    expect(statuses()).toEqual(["active"]);
  });
});

it("ignores a second click on the same button", () => {
  const { start, pomodoros, seen, position, statuses } = setup();
  start();
  const focus = seen();
  pomodoros.next(focus);
  expect(() => pomodoros.next(focus)).toThrow(ConflictError);
  expect(() => pomodoros.skipBreak(focus)).toThrow(ConflictError);
  expect(position()).toBe("short_break 1");

  pomodoros.next(seen());
  pomodoros.finish();
  // Here only "waiting" changes from one click to the other.
  const waiting = seen();
  pomodoros.next(waiting);
  expect(() => pomodoros.next(waiting)).toThrow(ConflictError);
  expect(position()).toBe("short_break 2");
  expect(statuses()).toEqual(["finished", "finished"]);
});

describe("cancelling", () => {
  it("stops the routine in a focus, and keeps the rounds before it", () => {
    const { start, next, pass, pomodoros, position, statuses } = setup();
    start();
    pass(25);
    next();
    next();
    pass(24);
    expect(pomodoros.cancel()?.status).toBe("cancelled");
    expect(position()).toBeNull();
    expect(statuses()).toEqual(["finished", "cancelled"]);
  });

  it.each(["running", "waiting"])("stops the routine in a %s break", (state) => {
    const { start, next, pomodoros, position, statuses } = setup();
    start();
    if (state === "running") next();
    else pomodoros.finish();
    expect(pomodoros.cancel()).toBeNull();
    expect(position()).toBeNull();
    expect(statuses()).toEqual(["finished"]);
    expect(() => pomodoros.cancel()).toThrow(NotFoundError);
  });

  it("keeps a round whose time is over, but not a pomodoro without a routine", () => {
    const { start, pass, pomodoros, statuses } = setup();
    start();
    pass(25);
    expect(pomodoros.cancel()?.status).toBe("finished");
    pomodoros.start({ task: "Free" });
    pass(25);
    expect(pomodoros.cancel()?.status).toBe("cancelled");
    expect(statuses()).toEqual(["finished", "cancelled"]);
  });
});

describe("only one at a time", () => {
  it.each(["a focus", "a break", "a waiting break"])("rejects another during %s", (moment) => {
    const { start, next, pomodoros, position } = setup();
    start();
    if (moment === "a break") next();
    if (moment === "a waiting break") pomodoros.finish();
    const before = position();
    expect(() => pomodoros.start({ task: "Free" })).toThrow(ConflictError);
    expect(() => start("Rápido")).toThrow(ConflictError);
    expect(position()).toBe(before);
    pomodoros.cancel();
    expect(start("Rápido").status).toBe("active");
  });

  it("rejects a routine during a pomodoro without one", () => {
    const { start, pomodoros, position } = setup();
    pomodoros.start({ task: "Free", plannedMinutes: 7 });
    expect(start).toThrow(ConflictError);
    expect(position()).toBeNull();
  });
});

it("rejects a routine with minutes, and an unknown one", () => {
  const { pomodoros, statuses } = setup();
  expect(() => pomodoros.start({ task: "A", routine: "Programar", plannedMinutes: 5 })).toThrow(
    ValidationError,
  );
  expect(() => pomodoros.start({ task: "A", routine: "Missing" })).toThrow(NotFoundError);
  expect(statuses()).toEqual([]);
});

it("fails to move without a routine, also during a pomodoro", () => {
  const { pomodoros } = setup();
  pomodoros.start({ task: "Free" });
  const step: SeenStep = { round: 1, step: "focus", waiting: false };
  expect(() => pomodoros.next(step)).toThrow(NotFoundError);
  expect(() => pomodoros.skipBreak(step)).toThrow(NotFoundError);
  expect(pomodoros.current()?.status).toBe("active");
});

it.each(["edited", "deleted"])("does not change the active or past rounds if it is %s", (how) => {
  const { start, next, pass, routines, pomodoros, saved } = setup();
  start();
  pass(25);
  next();
  const before = pomodoros.currentRoutine();
  if (how === "edited") {
    routines.update(1, { name: "Other", focusMinutes: 1, shortBreakMinutes: 0, longBreakMinutes: 0, rounds: 1 });
  } else {
    routines.remove(1);
  }
  expect(pomodoros.currentRoutine()).toEqual(before);
  expect(next()).toBe("focus 2");
  expect(pomodoros.current()?.plannedMinutes).toBe(25);
  expect(saved()).toEqual([25]);
});

it("survives closing and opening the app in every step", () => {
  const app = setup();
  app.start();
  const steps: (string | null)[] = [];
  while (app.position() !== null) {
    for (const finishFirst of [false, true]) {
      if (finishFirst && app.pomodoros.current()) app.pomodoros.finish();
      app.pass(1);
      const before = app.pomodoros.currentRoutine();
      app.reopen();
      expect(app.pomodoros.currentRoutine()).toEqual(before);
      steps.push(app.position());
    }
    app.next();
  }
  expect(steps.slice(0, 4)).toEqual([
    "focus 1",
    "short_break 1 waiting",
    "short_break 1",
    "short_break 1",
  ]);
  expect(steps.at(-1)).toBe("long_break 4");
});
