import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { createNotesService } from "../src/core/notes.ts";
import { BackupError } from "../src/db/backup.ts";
import { openDatabase } from "../src/db/database.ts";
import { createNotesRepository } from "../src/db/notes-repository.ts";
import { migrations } from "../src/db/schema.ts";

const TABLES = ["notes", "pomodoros", "work_sessions", "work_schedule", "settings"];
const NOW = "2026-12-26T21:06:00.123Z";
const COPY = "tamarindo-v2-2026-12-26T21-06-00-123Z.db";

/** A data folder with a version 2 database, as the first release left it. */
function setup() {
  const folder = mkdtempSync(join(tmpdir(), "tamarindo-test-"));
  onTestFinished(() => {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true, force: true });
  });
  const path = join(folder, "tamarindo.db");
  const old = new DatabaseSync(path);
  old.exec(migrations[0]! + migrations[1]!);
  old.exec(`
    PRAGMA user_version = 2;
    INSERT INTO notes (id, content, tags, created_at, updated_at, archived_at) VALUES
      (3, 'Reunión ñ', '["work"]', '${NOW}', '${NOW}', NULL),
      (7, 'Archived', '[]', '${NOW}', '${NOW}', '${NOW}');
    INSERT INTO pomodoros (task, planned_minutes, started_at, ended_at, status)
      VALUES ('Active', 50, '${NOW}', NULL, 'active');
    INSERT INTO work_sessions (kind, started_at, ended_at) VALUES ('update', '${NOW}', NULL);
    INSERT INTO work_schedule VALUES (1, '07:30', '17:00');
    INSERT INTO settings VALUES ('workday_tracking', 'on');
  `);
  old.close();

  const inspect = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = TABLES.map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const version = db.prepare("PRAGMA user_version").get()!["user_version"];
    db.close();
    return { version, rows };
  };
  return {
    folder,
    path,
    inspect,
    files: () => readdirSync(folder).sort(),
    open: (now = NOW) => {
      const db = openDatabase(path, () => new Date(now));
      onTestFinished(() => {
        if (db.isOpen) db.close();
      });
      return db;
    },
  };
}

describe("upgrading a version 2 database", () => {
  it("keeps every row, and the new note actions work on the old notes", () => {
    const { path, inspect, open } = setup();
    const before = inspect(path);
    const db = open();
    const after = inspect(path);
    expect(after.version).toBe(migrations.length);
    const newColumns: Record<string, object> = {
      notes: { done_at: null },
      work_sessions: { edited_at: null },
      pomodoros: { routine: "free" },
    };
    // The text of a pomodoro is a task since version 6.
    const expected = before.rows.map((rows, i) =>
      rows.map(({ task: _task, ...row }) => ({ ...row, ...newColumns[TABLES[i]!] })),
    );
    expect(after.rows).toEqual(expected);
    expect(db.prepare("SELECT content FROM tasks").all()).toEqual([{ content: "Active" }]);

    const service = createNotesService(createNotesRepository(db));
    expect(service.markDone(3).doneAt).not.toBeNull();
    expect(service.restore(7).archivedAt).toBeNull();
  });
});

describe("the copy before an upgrade", () => {
  it("has the old version with all its data, and the version and date in its name", () => {
    const { folder, path, inspect, files, open } = setup();
    const before = inspect(path);
    open();
    expect(files()).toEqual([COPY, "tamarindo.db"]);
    expect(inspect(join(folder, COPY))).toEqual(before);
  });

  it.skipIf(process.platform === "win32")("can only be read by the user", () => {
    const { folder, path, open } = setup();
    // Not even if the database itself was open to others.
    chmodSync(path, 0o644);
    open();
    expect(statSync(join(folder, COPY)).mode & 0o777).toBe(0o600);
  });

  it("is not made for a new database, or for one that is up to date", () => {
    const { path, files, open } = setup();
    open().close();
    open("2026-12-27T21:06:00.000Z").close();
    expect(files()).toEqual([COPY, "tamarindo.db"]);

    rmSync(path);
    open("2026-12-28T21:06:00.000Z");
    expect(files()).toEqual([COPY, "tamarindo.db"]);
  });

  it("keeps the last 3 by date, not by version, and no other file is touched", () => {
    const { folder, files, open } = setup();
    const others = ["tamarindo-v2-mine.db", "notes-v1-2026-01-01T00-00-00-000Z.db", "token"];
    const copies = [
      "tamarindo-v10-2026-01-01T00-00-00-000Z.db",
      "tamarindo-v9-2026-02-01T00-00-00-000Z.db",
      "tamarindo-v1-2026-03-01T00-00-00-000Z.db",
      "tamarindo-v1-2026-04-01T00-00-00-000Z.db",
    ];
    const unfinished = "tamarindo-v1-2026-12-01T00-00-00-000Z.db.tmp";
    for (const name of [...others, ...copies, unfinished]) writeFileSync(join(folder, name), "");
    open();
    expect(files()).toEqual([...others, ...copies.slice(2), COPY, "tamarindo.db"].sort());
  });
});

describe("when the copy fails", () => {
  // Root can write anywhere, so the folder would not be read-only for it.
  it.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
    "does not upgrade a database in a read-only folder",
    () => {
      const { folder, path, files, open } = setup();
      const before = readFileSync(path);
      chmodSync(folder, 0o500);
      expect(() => open()).toThrow(BackupError);
      expect(readFileSync(path)).toEqual(before);
      expect(files()).toEqual(["tamarindo.db"]);

      chmodSync(folder, 0o700);
      expect(() => open()).not.toThrow();
    },
  );

  it("leaves no half copy, and keeps the older ones", () => {
    const { folder, path, files, open } = setup();
    const older = ["2026-01", "2026-02", "2026-03"].map(
      (month) => `tamarindo-v1-${month}-01T00-00-00-000Z.db`,
    );
    for (const name of older) writeFileSync(join(folder, name), "");
    // Breaks the first page of the notes table, so the copy fails half way.
    const db = new DatabaseSync(path);
    const page = Number(
      db.prepare("SELECT rootpage FROM sqlite_schema WHERE name = 'notes'").get()!["rootpage"],
    );
    const size = Number(db.prepare("PRAGMA page_size").get()!["page_size"]);
    db.close();
    const bytes = readFileSync(path);
    bytes.fill(0xff, (page - 1) * size, page * size);
    writeFileSync(path, bytes);

    expect(() => open()).toThrow(BackupError);
    expect(readFileSync(path)).toEqual(bytes);
    expect(files()).toEqual([...older, "tamarindo.db"].sort());
  });
});
