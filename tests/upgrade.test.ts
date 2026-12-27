import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createRetentionService } from "../src/core/retention.ts";
import { createRoutinesService } from "../src/core/routines.ts";
import { createTasksService } from "../src/core/tasks.ts";
import { openDatabase } from "../src/db/database.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createRetentionRepository } from "../src/db/retention-repository.ts";
import { createRoutinesRepository } from "../src/db/routines-repository.ts";
import { migrations } from "../src/db/schema.ts";
import { createTasksRepository } from "../src/db/tasks-repository.ts";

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

const VERSIONS = [1, 2, 3, 4, 5];

/** The tasks as the app reads them. */
const openTasks = (db: DatabaseSync) => createTasksService(createTasksRepository(db));

describe.each(VERSIONS)("upgrading a version %d database", (version) => {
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
    expect(after.version).toBe(6);
    const notes = before.rows["notes"]!.map((note) => ({ done_at: null, ...note }));
    // Nobody corrected the old sessions.
    const work_sessions = before.rows["work_sessions"]!.map((row) => ({ ...row, edited_at: null }));
    // Their text is in the tasks, and the old ones did not save the routine.
    const pomodoros = before.rows["pomodoros"]!.map(({ task: _task, ...row }) => ({
      ...row,
      routine: row["status"] === "active" ? "free" : null,
    }));
    expect(after.rows).toEqual({ ...before.rows, notes, work_sessions, pomodoros });

    const copies = readdirSync(folder).filter((name) => name.startsWith(`tamarindo-v${version}-`));
    expect(copies).toHaveLength(1);
    expect(readAll(join(folder, copies[0]!))).toEqual(before);
  });

  it("turns the text of every pomodoro into a task", () => {
    const { db } = upgrade();
    const session = { id: 1, kind: "normal", startedAt: START };
    const tasks = openTasks(db);
    expect(tasks.list("done")).toMatchObject([
      { content: "Finished", createdAt: START, createdIn: { workday: session }, doneAt: END },
    ]);
    expect(tasks.list("pending")).toMatchObject([
      { content: "Active", createdAt: END, createdIn: { routine: "free", workday: { id: 2 } } },
      { content: "Cancelled", createdAt: START, createdIn: { routine: null, workday: session } },
    ]);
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
    expect(pomodoros.current()).toMatchObject({ id: 5, routine: "free", remainingSeconds: 2400 });
    // It was started without a routine, so it does not get one.
    expect(pomodoros.currentRoutine()).toBeNull();
    pomodoros.finish();
    expect(pomodoros.start({ routine: "Programar" }).id).toBe(6);
    expect(pomodoros.lastFinished()?.id).toBe(5);
  });

  it("never renames a routine that exists, also with the app in English", () => {
    const { path } = createOldDatabase(version);
    const db = openDatabase(path, undefined, "en");
    const names = createRoutinesRepository(db).list().map(({ name }) => name);
    db.close();
    expect(names).toEqual(["Programar", "Estudiar", "Rápido"]);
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

describe.each(VERSIONS)("the old tasks of version %d", (version) => {
  type Row = [task: string, start: string, end: string | null, status?: string];
  function upgradeWith(rows: Row[], extra = "") {
    const { path } = createOldDatabase(version);
    const old = new DatabaseSync(path);
    old.exec("DELETE FROM pomodoros; DELETE FROM work_sessions;");
    const insert = old.prepare(
      "INSERT INTO pomodoros (task, planned_minutes, started_at, ended_at, status) VALUES (?, 25, ?, ?, ?)",
    );
    const at = (time: string) => `2026-12-${time}:00.000Z`;
    for (const [task, start, end, status = "finished"] of rows) {
      insert.run(task, at(start), end && at(end), status);
    }
    old.exec(extra);
    old.close();
    const db = openDatabase(path);
    onTestFinished(() => db.close());
    const tasks = openTasks(db);
    /** Like "Text 21T09:00 21T10:00", without the end while it is pending. */
    const short = (status: "pending" | "done") =>
      tasks
        .list(status)
        .map(({ content, createdAt, doneAt }) =>
          [content, createdAt.slice(8, 16), doneAt?.slice(8, 16)].filter(Boolean).join(" "),
        )
        .reverse();
    return { db, tasks, pending: () => short("pending"), done: () => short("done") };
  }

  it("joins the rounds of one task, up to 3 hours apart", () => {
    const { pending, done } = upgradeWith([
      ["Tests", "21T09:00", "21T09:25"],
      ["Tests", "21T09:30", "21T09:55"],
      ["Tests", "21T12:54", "21T13:20"],
      // Exactly 3 hours later it is another one.
      ["Tests", "21T16:20", "21T16:45"],
      ["Docs", "21T16:50", "21T17:15"],
      ["Tests", "21T17:20", "21T17:45"],
    ]);
    expect(done()).toEqual([
      "Tests 21T09:00 21T13:20",
      "Tests 21T16:20 21T16:45",
      "Docs 21T16:50 21T17:15",
      "Tests 21T17:20 21T17:45",
    ]);
    expect(pending()).toEqual([]);
  });

  it("keeps a cancelled one as pending, only once, and knows when it was finished later", () => {
    const { pending, done } = upgradeWith([
      ["Call", "21T09:00", "21T09:05", "cancelled"],
      ["Call", "22T09:00", "22T09:05", "cancelled"],
      ["Retry", "22T10:00", "22T10:05", "cancelled"],
      ["Retry", "22T10:06", "22T10:31"],
      ["Retry", "22T10:35", "22T10:40", "cancelled"],
    ]);
    expect(pending()).toEqual(["Call 22T09:00"]);
    expect(done()).toEqual(["Retry 22T10:00 22T10:31"]);
  });

  it("does not finish the task of a pomodoro that is still running", () => {
    const { pending, done } = upgradeWith([
      ["Now", "21T09:00", "21T09:25"],
      ["Now", "21T09:30", null, "active"],
    ]);
    expect([pending(), done()]).toEqual([["Now 21T09:00"], []]);
  });

  it("loses no text", () => {
    const texts = ["Reunión ñ", "=1+1", "two\nlines", "it's; \"quoted\"", "Árbol", "árbol", " x "];
    const statuses = ["finished", "cancelled"];
    const rows = Array.from({ length: 60 }, (_, i): Row => {
      const hour = String(i % 24).padStart(2, "0");
      const day = 10 + Math.floor(i / 24);
      return [texts[(i * 5) % 7]!, `${day}T${hour}:00`, `${day}T${hour}:25`, statuses[(i * 3) % 2]!];
    });
    const { tasks } = upgradeWith(rows);
    const saved = [...tasks.list("pending"), ...tasks.list("done")].map(({ content }) => content);
    expect(new Set(saved)).toEqual(new Set(texts));
  });

  if (version < 4) return;

  const routine = (task: string, step = "short_break") =>
    `INSERT INTO active_routine VALUES (1, 'Estudiar', 25, 5, 15, 4, '${task}', 2, '${step}', NULL)`;

  it("keeps the task of a routine between two rounds as pending", () => {
    const rows: Row[] = [
      ["Read", "20T09:00", "20T09:25"],
      ["Read", "21T09:00", "21T09:25"],
      ["Read", "21T09:30", "21T09:55"],
    ];
    const { db, tasks, pending, done } = upgradeWith(rows, routine("Read"));
    expect([pending(), done()]).toEqual([["Read 21T09:00"], ["Read 20T09:00 20T09:25"]]);
    expect(tasks.list("pending")[0]!.createdIn.routine).toBe("Estudiar");
    const pomodoros = createPomodorosService(createPomodorosRepository(db));
    const { round, step, waiting } = pomodoros.currentRoutine()!;
    expect([round, step, waiting]).toEqual([2, "short_break", true]);
    pomodoros.skipBreak({ round, step, waiting });
    expect(pomodoros.current()?.routine).toBe("Estudiar");
  });

  // The retention could delete the pomodoros while the routine waited.
  it("keeps the task of a routine whose pomodoros are gone", () => {
    const { tasks } = upgradeWith([], routine("Orphan"));
    expect(tasks.list("pending")).toMatchObject([
      { content: "Orphan", createdIn: { routine: "Estudiar" } },
    ]);
  });
});

// The old question did not count the tasks.
it("forgets the yes of the retention, but not the chosen weeks", () => {
  const { path } = createOldDatabase(5);
  const old = new DatabaseSync(path);
  old.exec("INSERT INTO settings VALUES ('retention_confirmed', 'yes'), ('retention_weeks', '4')");
  old.close();
  const db = openDatabase(path);
  onTestFinished(() => db.close());
  const now = () => new Date("2027-06-30T15:00:00.000Z");
  const retention = createRetentionService(createRetentionRepository(db), "America/Bogota", now);
  retention.deleteOld();
  expect(openTasks(db).list("done")).toHaveLength(1);
  expect(retention.status()).toMatchObject({ weeks: 4, ask: true, waiting: { tasks: 1 } });
});

it.each(VERSIONS)("asks before deleting old history from version %d", (version) => {
  const { path } = createOldDatabase(version);
  const db = openDatabase(path);
  onTestFinished(() => db.close());
  // Half a year later, everything that is not active is old.
  const retention = createRetentionService(
    createRetentionRepository(db),
    "America/Bogota",
    () => new Date("2027-06-30T15:00:00.000Z"),
  );
  const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!["n"];
  retention.deleteOld();
  expect([count("work_sessions"), count("pomodoros")]).toEqual([2, 3]);
  const { waiting } = retention.status();
  expect(waiting).toMatchObject({ sessions: 1, pomodoros: 2, cancelled: 1, tasks: 1 });

  const { from: _from, ...seen } = waiting!;
  retention.choose({ weeks: 8, seen });
  // The active ones are still there, and the pending tasks.
  expect([count("work_sessions"), count("pomodoros"), count("notes")]).toEqual([1, 1, 2]);
  expect(count("tasks")).toBe(2);
});

it("rejects a second routine in progress in the database itself", () => {
  const { path } = createOldDatabase(3);
  const db = openDatabase(path);
  onTestFinished(() => db.close());
  const insert = (id: number) =>
    db.exec(`INSERT INTO active_routine VALUES (${id}, 'A', 25, 5, 15, 4, 1, 'focus', NULL)`);
  insert(1);
  expect(() => insert(1)).toThrow(/UNIQUE/);
  expect(() => insert(2)).toThrow(/CHECK/);
});
