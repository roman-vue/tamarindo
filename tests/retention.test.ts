import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ConflictError, ValidationError } from "../src/core/errors.ts";
import { createRetentionService } from "../src/core/retention.ts";
import { createRetentionRepository } from "../src/db/retention-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

// Sunday, December 27, at 12:00 in Bogota. With 8 weeks, everything from
// Monday, October 26, is kept.
const NOW = "2026-12-27T17:00:00.000Z";
const BEFORE = "2026-10-26";
const LAST_DELETED = "2026-10-26T04:59:59.999Z";
const FIRST_KEPT = "2026-10-26T05:00:00.000Z";
const VERY_OLD = "2020-01-01T12:00:00.000Z";

function setup({ timeZone = "America/Bogota", now = NOW } = {}) {
  let time = new Date(now);
  const database = createTempDatabase();
  const create = (db = database.db) =>
    createRetentionService(createRetentionRepository(db), timeZone, () => time);
  const { db } = database;
  return {
    ...database,
    retention: create(),
    restart: () => create(database.reopen()),
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    addSession: (endedAt: string | null, startedAt = VERY_OLD) =>
      db
        .prepare("INSERT INTO work_sessions (kind, started_at, ended_at) VALUES ('normal', ?, ?)")
        .run(startedAt, endedAt),
    addPomodoro: (endedAt: string | null, status = "finished") =>
      db
        .prepare(
          "INSERT INTO pomodoros (routine, planned_minutes, started_at, ended_at, status) VALUES ('free', 25, ?, ?, ?)",
        )
        .run(VERY_OLD, endedAt, status),
    addTask: (doneAt: string | null, content = "Focus") =>
      db
        .prepare("INSERT INTO tasks (content, created_at, done_at) VALUES (?, ?, ?)")
        .run(content, VERY_OLD, doneAt),
    /** How many are left of each kind. */
    left: () =>
      ["work_sessions", "pomodoros", "tasks"].map((table) =>
        Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!["n"]),
      ),
  };
}

function setupOld() {
  const context = setup();
  context.addSession(LAST_DELETED);
  context.addSession(FIRST_KEPT);
  context.addPomodoro(LAST_DELETED);
  context.addPomodoro(FIRST_KEPT);
  context.addPomodoro(LAST_DELETED, "cancelled");
  context.addPomodoro(FIRST_KEPT, "cancelled");
  context.addTask(LAST_DELETED);
  context.addTask(FIRST_KEPT);
  context.addTask(null);
  return context;
}

// The cancelled one is also one of the two pomodoros.
const SEEN = { before: BEFORE, sessions: 1, pomodoros: 2, cancelled: 1, tasks: 1 };

describe("nothing is deleted without a yes", () => {
  it("keeps 8 weeks by default, and only says what is old", () => {
    const { retention, left } = setupOld();
    retention.deleteOld();
    expect(retention.status()).toEqual({
      weeks: 8,
      waiting: { from: "2020-01-01", ...SEEN },
      ask: true,
      deletedBefore: null,
    });
    expect(left()).toEqual([2, 4, 3]);
  });

  it("deletes after the yes, and then by itself", () => {
    const { retention, addPomodoro, left, setTime } = setupOld();
    const after = retention.choose({ weeks: 8, seen: SEEN });
    expect(after).toEqual({ weeks: 8, waiting: null, ask: false, deletedBefore: BEFORE });
    expect(left()).toEqual([1, 2, 2]);

    addPomodoro("2026-12-20T12:00:00.000Z");
    retention.deleteOld();
    expect(left()).toEqual([1, 3, 2]);
    // One week later, one more week is old.
    setTime("2027-01-04T17:00:00.000Z");
    retention.deleteOld();
    expect(left()).toEqual([0, 1, 1]);
    expect(retention.status().deletedBefore).toBe("2026-11-09");
  });

  it.each([
    ["the date", { before: "2026-10-19" }],
    ["the sessions", { sessions: 2 }],
    ["the pomodoros", { pomodoros: 0 }],
    ["the cancelled ones", { cancelled: 0 }],
    ["the tasks", { tasks: 0 }],
  ])("does not accept a yes when %s changed", (_case, change) => {
    const { retention, left } = setupOld();
    expect(() => retention.choose({ weeks: 8, seen: { ...SEEN, ...change } })).toThrow(
      ConflictError,
    );
    expect(left()).toEqual([2, 4, 3]);
    expect(retention.status().waiting).not.toBeNull();
  });

  it("asks again before a shorter time deletes something", () => {
    const { retention, left } = setupOld();
    retention.choose({ weeks: 8, seen: SEEN });
    expect(() => retention.choose({ weeks: 4 })).toThrow(ConflictError);
    expect(retention.status().weeks).toBe(8);
    expect(left()).toEqual([1, 2, 2]);

    const { from: _from, ...seen } = retention.preview(4)!;
    expect(seen).toEqual({ before: "2026-11-23", sessions: 1, pomodoros: 2, cancelled: 1, tasks: 1 });
    expect(retention.choose({ weeks: 4, seen }).weeks).toBe(4);
    expect(left()).toEqual([0, 0, 1]);
  });

  // The old yes was for more weeks. Nobody has said yes to these.
  it("forgets the yes when a shorter time had nothing to delete yet", () => {
    const { retention, addPomodoro, left, setTime } = setup();
    addPomodoro(LAST_DELETED);
    retention.choose({ weeks: 8, seen: { ...SEEN, sessions: 0, pomodoros: 1, cancelled: 0, tasks: 0 } });
    addPomodoro("2026-12-01T12:00:00.000Z");
    expect(retention.choose({ weeks: 4 }).weeks).toBe(4);
    setTime("2027-01-11T17:00:00.000Z");
    retention.deleteOld();
    expect(left()).toEqual([0, 1, 0]);
    expect(retention.status()).toMatchObject({ ask: true, waiting: { pomodoros: 1 } });
  });

  it("also asks when it goes from forever to 26 weeks", () => {
    const { retention, addSession, left } = setup();
    retention.choose({ weeks: null });
    addSession(VERY_OLD, "2019-12-31T12:00:00.000Z");
    expect(() => retention.choose({ weeks: 26 })).toThrow(ConflictError);
    expect(left()).toEqual([1, 0, 0]);
  });

  it("never deletes with forever, even after a yes", () => {
    const { retention, addPomodoro, left } = setupOld();
    retention.choose({ weeks: 8, seen: SEEN });
    retention.choose({ weeks: null });
    addPomodoro(VERY_OLD);
    retention.deleteOld();
    expect(left()).toEqual([1, 3, 2]);
    expect(retention.status()).toMatchObject({ weeks: null, waiting: null, ask: false });
    expect(() => retention.choose({ weeks: null, seen: SEEN })).toThrow(ConflictError);
  });

  it("a longer time needs no question", () => {
    const { retention, left } = setupOld();
    expect(retention.choose({ weeks: 26 }).weeks).toBe(26);
    expect(left()).toEqual([2, 4, 3]);
  });

  it("asks when only a cancelled pomodoro is old, and deletes it after the yes", () => {
    const { retention, addPomodoro, left } = setup();
    addPomodoro(LAST_DELETED, "cancelled");
    retention.deleteOld();
    expect(left()).toEqual([0, 1, 0]);
    const seen = { before: BEFORE, sessions: 0, pomodoros: 1, cancelled: 1, tasks: 0 };
    expect(retention.status()).toMatchObject({ ask: true, waiting: seen });
    retention.choose({ weeks: 8, seen });
    expect(left()).toEqual([0, 0, 0]);
  });

  it("asks when only a done task is old, and never deletes a pending one", () => {
    const { retention, addTask, left } = setup();
    addTask(null);
    expect(retention.preview(8)).toBeNull();
    addTask(LAST_DELETED);
    retention.deleteOld();
    expect(left()).toEqual([0, 0, 2]);
    const seen = { before: BEFORE, sessions: 0, pomodoros: 0, cancelled: 0, tasks: 1 };
    expect(retention.status()).toMatchObject({ ask: true, waiting: seen });
    retention.choose({ weeks: 8, seen });
    expect(left()).toEqual([0, 0, 1]);
  });

  it("asks again another day after a not now, also after a restart", () => {
    const { retention, restart, setTime, left } = setupOld();
    expect(retention.postpone()).toMatchObject({ ask: false, waiting: SEEN });
    const again = restart();
    // 23:00 in Bogota is still the same day.
    setTime("2026-12-28T04:00:00.000Z");
    expect(again.status().ask).toBe(false);
    again.deleteOld();
    setTime("2026-12-28T17:00:00.000Z");
    expect(again.status().ask).toBe(true);
  });

  it("remembers the choice and the yes after a restart", () => {
    const { retention, restart } = setupOld();
    retention.choose({ weeks: 8, seen: SEEN });
    const status = retention.status();
    expect(restart().status()).toEqual(status);
  });

  it.each([0, 1, 5, 8.5, -4, 52])("rejects %d weeks", (weeks) => {
    const { retention } = setup();
    expect(() => retention.choose({ weeks })).toThrow(ValidationError);
    expect(() => retention.preview(weeks)).toThrow(ValidationError);
  });
});

describe("what is never deleted", () => {
  it("keeps notes, routines, everything active and the settings", () => {
    const { db, retention, addSession, addPomodoro } = setupOld();
    // All of it is as old as possible.
    addSession(null);
    addPomodoro(null, "active");
    db.exec(`
      INSERT INTO notes (content, created_at, updated_at, done_at, archived_at) VALUES
        ('Pending', '${VERY_OLD}', '${VERY_OLD}', NULL, NULL),
        ('Done', '${VERY_OLD}', '${VERY_OLD}', '${VERY_OLD}', NULL),
        ('Archived', '${VERY_OLD}', '${VERY_OLD}', NULL, '${VERY_OLD}');
      INSERT INTO active_routine VALUES
        (1, 'Old', 25, 5, 15, 4, 1, 'short_break', '${VERY_OLD}');
      INSERT INTO work_schedule VALUES (1, '07:30', '17:00');
      INSERT INTO settings VALUES ('workday_tracking', 'on');
    `);
    const read = (sql: string) => db.prepare(sql).all().map((row) => ({ ...row }));
    const others = () => ({
      notes: read("SELECT * FROM notes"),
      routines: read("SELECT * FROM routines"),
      activeRoutine: read("SELECT * FROM active_routine"),
      schedule: read("SELECT * FROM work_schedule"),
      tracking: read("SELECT * FROM settings WHERE key = 'workday_tracking'"),
      sessions: read(`SELECT * FROM work_sessions WHERE ended_at IS NULL OR ended_at >= '${FIRST_KEPT}'`),
      tasks: read(`SELECT * FROM tasks WHERE done_at IS NULL OR done_at >= '${FIRST_KEPT}'`),
      pomodoros: read(
        `SELECT * FROM pomodoros WHERE ended_at IS NULL OR ended_at >= '${FIRST_KEPT}'`,
      ),
    });
    const before = others();
    expect(Object.values(before).every((rows) => rows.length > 0)).toBe(true);

    retention.choose({ weeks: 8, seen: SEEN });
    retention.deleteOld();
    expect(others()).toEqual(before);
    expect(read("SELECT * FROM work_sessions")).toHaveLength(2);
    expect(read("SELECT * FROM pomodoros")).toHaveLength(3);
    expect(read("SELECT * FROM tasks")).toHaveLength(2);
  });

  it.each(["pomodoros", "work_sessions", "tasks"])("deletes nothing if the %s fail", (table) => {
    const { db, retention, left } = setupOld();
    db.exec(`CREATE TRIGGER broken BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'broken'); END`);
    expect(() => retention.choose({ weeks: 8, seen: SEEN })).toThrow("broken");
    expect(left()).toEqual([2, 4, 3]);
    expect(retention.status()).toMatchObject({ waiting: SEEN, deletedBefore: null });
  });
});

describe("the limit is a local Monday", () => {
  // The same moment, but not the same day or offset in each place.
  it.each([
    ["America/Bogota", BEFORE, "2026-10-26T05:00:00.000Z"],
    ["UTC", BEFORE, "2026-10-26T00:00:00.000Z"],
    // The clocks change on November 1: in October the offset is another one.
    ["America/New_York", BEFORE, "2026-10-26T04:00:00.000Z"],
    // There it is already Monday, so one more week is old.
    ["Asia/Tokyo", "2026-11-02", "2026-11-01T15:00:00.000Z"],
  ])("in %s it is %s, at %s", (timeZone, before, firstKept) => {
    const { retention, addPomodoro } = setup({ timeZone });
    addPomodoro(firstKept);
    expect(retention.preview(8)).toBeNull();
    addPomodoro(new Date(Date.parse(firstKept) - 1).toISOString());
    expect(retention.preview(8)).toMatchObject({ before, pomodoros: 1 });
  });

  it("moves at the local midnight between Sunday and Monday", () => {
    const { retention, addPomodoro, setTime } = setup();
    addPomodoro(VERY_OLD);
    setTime("2026-12-28T04:59:59.999Z");
    expect(retention.preview(8)?.before).toBe("2026-10-26");
    setTime("2026-12-28T05:00:00.000Z");
    expect(retention.preview(8)?.before).toBe("2026-11-02");
  });
});

it("does not leave the deleted text inside the file", () => {
  const { path, db, retention, addTask } = setup();
  const secret = "very-private-task";
  addTask(VERY_OLD, secret);
  expect(readFileSync(path).includes(secret)).toBe(true);
  retention.choose({ weeks: 8, seen: { before: BEFORE, sessions: 0, pomodoros: 0, cancelled: 0, tasks: 1 } });
  db.close();
  expect(readFileSync(path).includes(secret)).toBe(false);
});
