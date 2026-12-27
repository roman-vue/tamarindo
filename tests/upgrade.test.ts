import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createRetentionService } from "../src/core/retention.ts";
import { createRoutinesService } from "../src/core/routines.ts";
import { openDatabase } from "../src/db/database.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createRetentionRepository } from "../src/db/retention-repository.ts";
import { createRoutinesRepository } from "../src/db/routines-repository.ts";
import { migrations } from "../src/db/schema.ts";

const START = "2026-12-21T12:30:00.000Z";
const END = "2026-12-21T13:00:00.000Z";

/** Every row and the definition of every table, so nothing can change in silence. */
function readAll(path: string, only?: string[]) {
  const db = new DatabaseSync(path, { readOnly: true });
  const tables = db
    .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => ({ name: String(row["name"]), sql: String(row["sql"]) }))
    .filter(({ name }) => !only || only.includes(name));
  const rows = Object.fromEntries(
    tables.map(({ name }) => [
      name,
      db.prepare(`SELECT * FROM ${name}`).all().map((row) => ({ ...row })),
    ]),
  );
  const version = db.prepare("PRAGMA user_version").get()!["user_version"];
  db.close();
  return { version, rows, sql: Object.fromEntries(tables.map(({ name, sql }) => [name, sql])) };
}

/** A database with data in every table that existed in that version. */
function createOldDatabase(version: number) {
  const folder = mkdtempSync(join(tmpdir(), "tamarindo-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, "tamarindo.db");
  const old = new DatabaseSync(path);
  old.exec(migrations.slice(0, version).join("\n"));
  old.exec(`
    PRAGMA user_version = ${version};
    INSERT INTO notes (id, content, tags, created_at, updated_at, archived_at) VALUES
      (3, 'Reunión ñ', '["work"]', '${START}', '${START}', NULL),
      (7, 'Archived', '[]', '${START}', '${END}', '${END}');
    INSERT INTO pomodoros (id, task, planned_minutes, started_at, ended_at, status) VALUES
      (1, 'Finished', 25, '${START}', '${END}', 'finished'),
      (2, 'Cancelled', 90, '${START}', '${END}', 'cancelled'),
      (5, 'Active', 50, '${END}', NULL, 'active');
    INSERT INTO work_sessions (kind, started_at, ended_at) VALUES
      ('normal', '${START}', '${END}'), ('update', '${END}', NULL);
    INSERT INTO work_schedule VALUES (1, '07:30', '17:00');
  `);
  if (version >= 2) old.exec("INSERT INTO settings VALUES ('workday_tracking', 'on')");
  if (version >= 3) old.exec(`UPDATE notes SET done_at = '${END}' WHERE id = 3`);
  if (version >= 4) old.exec("UPDATE routines SET rounds = 6 WHERE name = 'Programar'");
  old.close();
  return { folder, path };
}

describe.each([1, 2, 3, 4])("upgrading a version %d database", (version) => {
  function upgrade() {
    const { folder, path } = createOldDatabase(version);
    const before = readAll(path);
    const db = openDatabase(path);
    onTestFinished(() => {
      if (db.isOpen) db.close();
    });
    return { folder, path, before, db };
  }

  it("keeps every row, and saves a copy of the old one first", () => {
    const { folder, path, before } = upgrade();
    const after = readAll(path, Object.keys(before.rows));
    expect(after.version).toBe(5);
    const notes = before.rows["notes"]!.map((note) => ({ done_at: null, ...note }));
    // Nobody corrected the old sessions.
    const work_sessions = before.rows["work_sessions"]!.map((row) => ({ ...row, edited_at: null }));
    expect(after.rows).toEqual({ ...before.rows, notes, work_sessions });
    expect(after.sql["pomodoros"]).toBe(before.sql["pomodoros"]);

    const copies = readdirSync(folder).filter((name) => name.startsWith(`tamarindo-v${version}-`));
    expect(copies).toHaveLength(1);
    expect(readAll(join(folder, copies[0]!))).toEqual(before);
  });

  it("adds the three routines, and the old active pomodoro still works", () => {
    const { db } = upgrade();
    const routines = createRoutinesService(createRoutinesRepository(db));
    expect(routines.list().map(({ name }) => name)).toEqual(["Programar", "Estudiar", "Rápido"]);
    const clock = () => new Date("2026-12-21T13:10:00.000Z");
    const pomodoros = createPomodorosService(
      createPomodorosRepository(db),
      clock,
      undefined,
      routines.findByName,
    );
    expect(pomodoros.current()).toMatchObject({ id: 5, task: "Active", remainingSeconds: 2400 });
    // It was started without a routine, so it does not get one.
    expect(pomodoros.currentRoutine()).toBeNull();
    pomodoros.finish();
    expect(pomodoros.start({ task: "New", routine: "Programar" }).id).toBe(6);
    expect(pomodoros.lastFinished()?.task).toBe("Active");
  });

  it("upgrades once: a deleted routine does not come back", () => {
    const { folder, path, db } = upgrade();
    createRoutinesService(createRoutinesRepository(db)).remove(1);
    db.close();
    const again = openDatabase(path);
    const names = createRoutinesRepository(again).list().map(({ name }) => name);
    again.close();
    expect(names).toEqual(["Estudiar", "Rápido"]);
    expect(readdirSync(folder)).toHaveLength(2);
  });
});

it.each([1, 2, 3, 4])("asks before deleting old history from version %d", (version) => {
  const { path } = createOldDatabase(version);
  const db = openDatabase(path);
  onTestFinished(() => db.close());
  // Half a year later, everything that is finished is old.
  const retention = createRetentionService(
    createRetentionRepository(db),
    "America/Bogota",
    () => new Date("2027-06-30T15:00:00.000Z"),
  );
  const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!["n"];
  retention.deleteOld();
  expect([count("work_sessions"), count("pomodoros")]).toEqual([2, 3]);
  const { waiting } = retention.status();
  expect(waiting).toMatchObject({ sessions: 1, pomodoros: 1 });

  const { from: _from, ...seen } = waiting!;
  retention.choose({ weeks: 8, seen });
  // The active ones and the cancelled one are still there.
  expect([count("work_sessions"), count("pomodoros"), count("notes")]).toEqual([1, 2, 2]);
});

it("rejects a second routine in progress in the database itself", () => {
  const { path } = createOldDatabase(3);
  const db = openDatabase(path);
  onTestFinished(() => db.close());
  const insert = (id: number) =>
    db.exec(`INSERT INTO active_routine VALUES (${id}, 'A', 25, 5, 15, 4, 'Task', 1, 'focus', NULL)`);
  insert(1);
  expect(() => insert(1)).toThrow(/UNIQUE/);
  expect(() => insert(2)).toThrow(/CHECK/);
});
