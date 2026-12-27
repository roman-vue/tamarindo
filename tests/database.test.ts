import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { createNotesService } from "../src/core/notes.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createTasksService } from "../src/core/tasks.ts";
import { createWorkdayService } from "../src/core/workday.ts";
import { openDatabase } from "../src/db/database.ts";
import { createNotesRepository } from "../src/db/notes-repository.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { migrations } from "../src/db/schema.ts";
import { createTasksRepository } from "../src/db/tasks-repository.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const START = "2026-12-26T12:30:00.000Z";
const END = "2026-12-26T13:00:00.000Z";

describe("database schema", () => {
  it("creates the eight tables of the design", () => {
    const { db } = createTempDatabase();
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row["name"]);
    expect(tables).toEqual([
      "active_routine",
      "notes",
      "pomodoros",
      "routines",
      "settings",
      "tasks",
      "work_schedule",
      "work_sessions",
    ]);
  });

  // An old app must not write to a database whose structure it does not know.
  it("refuses a database created by a newer version", () => {
    const { db, path } = createTempDatabase();
    db.exec("PRAGMA user_version = 999");
    db.close();
    expect(() => openDatabase(path)).toThrow(/newer/);
  });
});

describe("upgrading a version 1 database", () => {
  it("keeps notes and pomodoros, and leaves workday tracking off", () => {
    const { db: newest, path } = createTempDatabase();
    newest.close();

    // Builds the old file with the first migration only, in a separate path.
    const oldPath = `${path}.v1`;
    const old = new DatabaseSync(oldPath);
    old.exec(migrations[0]!);
    old.exec("PRAGMA user_version = 1");
    old.exec(`
      INSERT INTO notes (content, tags, created_at, updated_at, archived_at) VALUES
        ('Kept note', '["work"]', '${START}', '${START}', NULL),
        ('Archived note', '[]', '${START}', '${END}', '${END}');
      INSERT INTO pomodoros (task, planned_minutes, started_at, ended_at, status) VALUES
        ('Finished', 25, '${START}', '${END}', 'finished'),
        ('Still active', 50, '${END}', NULL, 'active');
    `);
    const read = (db: DatabaseSync) => ({
      notes: db.prepare("SELECT * FROM notes ORDER BY id").all(),
      pomodoros: db.prepare("SELECT * FROM pomodoros ORDER BY id").all(),
    });
    const before = read(old);
    expect(before.notes).toHaveLength(2);
    expect(before.pomodoros).toHaveLength(2);
    old.close();

    const upgraded = openDatabase(oldPath);
    onTestFinished(() => upgraded.close());
    expect(upgraded.prepare("PRAGMA user_version").get()).toEqual({
      user_version: migrations.length,
    });
    // Everything is the same, plus the empty column of version 3. The text of
    // each pomodoro is a task since version 6.
    const notes = before.notes.map((note) => ({ ...note, done_at: null }));
    const pomodorosNow = before.pomodoros.map(({ task: _task, ...row }) => ({
      ...row,
      routine: row["status"] === "active" ? "free" : null,
    }));
    expect(read(upgraded)).toEqual({ notes, pomodoros: pomodorosNow });
    const tasks = createTasksService(createTasksRepository(upgraded));
    expect(tasks.list("done")).toMatchObject([{ content: "Finished", doneAt: END }]);
    expect(tasks.list("pending")).toMatchObject([{ content: "Still active" }]);

    // The services must work on the upgraded file, not only the tables.
    expect(createNotesService(createNotesRepository(upgraded)).list()).toHaveLength(1);
    const pomodoros = createPomodorosService(createPomodorosRepository(upgraded));
    expect(pomodoros.current()).toMatchObject({ plannedMinutes: 50, startedAt: END });
    const workday = createWorkdayService(createWorkdayRepository(upgraded), "America/Bogota");
    expect(workday.status()).toEqual({ enabled: false, schedule: [] });
  });
});

// The services will check this too. The database is the last line of defense.
describe("only one active record", () => {
  it("rejects a second active pomodoro, but allows one after finishing", () => {
    const { db } = createTempDatabase();
    const start = db.prepare(
      "INSERT INTO pomodoros (routine, planned_minutes, started_at, status) VALUES ('free', 25, ?, 'active')",
    );
    const finish = db.prepare(
      "UPDATE pomodoros SET status = 'finished', ended_at = ? WHERE status = 'active'",
    );

    start.run(START);
    expect(() => start.run(START)).toThrow(/UNIQUE/);

    // Two finished rows prove that the limit applies only to active ones.
    finish.run(END);
    start.run(START);
    finish.run(END);
    expect(() => start.run(START)).not.toThrow();
  });

  it("rejects a second active work session, but allows one after finishing", () => {
    const { db } = createTempDatabase();
    const start = db.prepare("INSERT INTO work_sessions (kind, started_at) VALUES (?, ?)");
    const finish = db.prepare("UPDATE work_sessions SET ended_at = ? WHERE ended_at IS NULL");

    start.run("normal", START);
    // A different kind still counts as a second active session.
    expect(() => start.run("update", START)).toThrow(/UNIQUE/);

    finish.run(END);
    start.run("update", START);
    finish.run(END);
    expect(() => start.run("normal", START)).not.toThrow();
  });
});
