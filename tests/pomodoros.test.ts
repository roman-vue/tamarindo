import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../src/core/errors.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

// The clock only moves when a test moves it, so no test waits for real time.
function setup() {
  let time = new Date("2026-12-26T15:00:00.000Z");
  const clock = () => time;
  const database = createTempDatabase();
  return {
    pomodoros: createPomodorosService(createPomodorosRepository(database.db), clock),
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    reopen: () => createPomodorosService(createPomodorosRepository(database.reopen()), clock),
    // Reads the table directly, because the service only exposes the active one.
    storedRows: () =>
      database.db
        .prepare("SELECT task, status, ended_at FROM pomodoros ORDER BY id")
        .all()
        .map((row) => ({ ...row })),
  };
}

describe("starting a pomodoro", () => {
  it("trims the task and plans 25 minutes by default", () => {
    const { pomodoros } = setup();
    expect(pomodoros.start({ task: "  Write tests \n" })).toMatchObject({
      task: "Write tests",
      plannedMinutes: 25,
      endedAt: null,
      status: "active",
    });
  });

  // 20:00 in Bogota is already the next day in UTC.
  it("stores the start date in UTC", () => {
    const { pomodoros, setTime } = setup();
    setTime("2026-12-26T20:00:00-05:00");
    expect(pomodoros.start({ task: "Focus" }).startedAt).toBe("2026-12-27T01:00:00.000Z");
  });

  it.each([1, 180])("accepts %d minutes", (plannedMinutes) => {
    const { pomodoros } = setup();
    expect(pomodoros.start({ task: "Focus", plannedMinutes }).plannedMinutes).toBe(plannedMinutes);
  });

  it.each([0, -5, 181, 1.5, Number.NaN])(
    "rejects %d minutes and stores nothing",
    (plannedMinutes) => {
      const { pomodoros, storedRows } = setup();
      expect(() => pomodoros.start({ task: "Focus", plannedMinutes })).toThrow(ValidationError);
      expect(storedRows()).toEqual([]);
    },
  );

  it("rejects a blank task and stores nothing", () => {
    const { pomodoros, storedRows } = setup();
    expect(() => pomodoros.start({ task: " \n\t " })).toThrow(ValidationError);
    expect(storedRows()).toEqual([]);
  });
});

describe("only one active pomodoro", () => {
  it("rejects a second one with a clear error and keeps the first intact", () => {
    const { pomodoros, storedRows } = setup();
    const first = pomodoros.start({ task: "First" });
    const startSecond = () => pomodoros.start({ task: "Second" });
    expect(startSecond).toThrow(ConflictError);
    expect(startSecond).toThrow("There is already an active pomodoro");
    expect(pomodoros.current()).toMatchObject(first);
    expect(storedRows()).toHaveLength(1);
  });

  it.each(["finish", "cancel"] as const)("allows a new one after %s", (action) => {
    const { pomodoros } = setup();
    pomodoros.start({ task: "First" });
    pomodoros[action]();
    pomodoros.start({ task: "Second" });
    expect(pomodoros.current()?.task).toBe("Second");
  });
});

describe("ending a pomodoro", () => {
  it.each([
    ["finish", "finished"],
    ["cancel", "cancelled"],
  ] as const)("%s saves the end date and the status %s", (action, status) => {
    const { pomodoros, setTime, storedRows } = setup();
    const started = pomodoros.start({ task: "Focus" });
    setTime("2026-12-26T15:10:00Z");

    const endedAt = "2026-12-26T15:10:00.000Z";
    expect(pomodoros[action]()).toEqual({ ...started, status, endedAt });
    expect(storedRows()).toEqual([{ task: "Focus", status, ended_at: endedAt }]);
    expect(pomodoros.current()).toBeNull();
  });

  it.each(["finish", "cancel"] as const)("%s fails when none is active", (action) => {
    const { pomodoros } = setup();
    expect(() => pomodoros[action]()).toThrow(NotFoundError);
  });

  it("never turns a cancelled pomodoro into a finished one", () => {
    const { pomodoros, setTime, storedRows } = setup();
    pomodoros.start({ task: "Focus" });
    pomodoros.cancel();
    // Even after the planned time has passed.
    setTime("2026-12-26T16:00:00Z");
    expect(() => pomodoros.finish()).toThrow(NotFoundError);
    expect(storedRows()).toEqual([
      { task: "Focus", status: "cancelled", ended_at: "2026-12-26T15:00:00.000Z" },
    ]);
  });
});

describe("current pomodoro", () => {
  it("returns null when none is active", () => {
    const { pomodoros } = setup();
    expect(pomodoros.current()).toBeNull();
  });

  it.each([
    ["at the start", "2026-12-26T15:00:00.000Z", 1500],
    ["after 10 minutes", "2026-12-26T15:10:00.000Z", 900],
    ["one millisecond before the end", "2026-12-26T15:24:59.999Z", 1],
    ["exactly at the end", "2026-12-26T15:25:00.000Z", 0],
    ["after the end", "2026-12-26T15:26:00.000Z", 0],
  ])("calculates the time left %s", (_moment, now, expected) => {
    const { pomodoros, setTime } = setup();
    pomodoros.start({ task: "Focus" });
    setTime(now);
    expect(pomodoros.current()?.remainingSeconds).toBe(expected);
  });

  it("stays active when time runs out, until the user finishes it", () => {
    const { pomodoros, setTime } = setup();
    pomodoros.start({ task: "Focus" });
    setTime("2026-12-26T18:00:00Z");
    expect(pomodoros.current()).toMatchObject({ status: "active", endedAt: null });
    expect(pomodoros.finish()).toMatchObject({
      status: "finished",
      endedAt: "2026-12-26T18:00:00.000Z",
    });
  });

  it("keeps running after closing and reopening the database", () => {
    const { pomodoros, setTime, reopen } = setup();
    const started = pomodoros.start({ task: "Focus" });
    setTime("2026-12-26T15:10:00Z");
    expect(reopen().current()).toEqual({ ...started, remainingSeconds: 900 });
  });
});
