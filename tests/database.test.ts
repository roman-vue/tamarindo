import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/database.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const START = "2026-12-26T12:30:00.000Z";
const END = "2026-12-26T13:00:00.000Z";

describe("database schema", () => {
  it("creates the four tables of the plan", () => {
    const { db } = createTempDatabase();
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row["name"]);
    expect(tables).toEqual(["notes", "pomodoros", "work_schedule", "work_sessions"]);
  });

  // An old app must not write to a database whose structure it does not know.
  it("refuses a database created by a newer version", () => {
    const { db, path } = createTempDatabase();
    db.exec("PRAGMA user_version = 999");
    db.close();
    expect(() => openDatabase(path)).toThrow(/newer/);
  });
});

// The services will check this too. The database is the last line of defense.
describe("only one active record", () => {
  it("rejects a second active pomodoro, but allows one after finishing", () => {
    const { db } = createTempDatabase();
    const start = db.prepare(
      "INSERT INTO pomodoros (task, planned_minutes, started_at, status) VALUES ('Focus', 25, ?, 'active')",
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
