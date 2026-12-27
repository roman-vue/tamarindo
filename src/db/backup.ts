import { closeSync, fsyncSync, openSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MAX_BACKUPS = 3;

/** The upgrade did not start, so the database is as it was. */
export class BackupError extends Error {
  override name = "BackupError";
  readonly folder: string;

  constructor(folder: string, cause: unknown) {
    super(`The database was not upgraded, because its copy could not be saved in ${folder}`, {
      cause,
    });
    this.folder = folder;
  }
}

/**
 * Saves a copy next to the database, like tamarindo-v2-2026-12-26T21-06-00-123Z.db,
 * and keeps the last 3. The date is in UTC. Returns the path of the copy.
 */
export function backUpDatabase(
  db: DatabaseSync,
  path: string,
  version: number,
  now: Date,
): string {
  const folder = dirname(path);
  const date = now.toISOString().replace(/[:.]/g, "-");
  const copy = join(folder, `${basename(path, ".db")}-v${version}-${date}.db`);
  // Another name until it is complete, so half a copy never looks like a good one.
  const unfinished = `${copy}.tmp`;
  try {
    // SQLite would create it with the default permissions. It accepts an empty file.
    closeSync(openSync(unfinished, "wx", 0o600));
    db.prepare("VACUUM INTO ?").run(unfinished);
    checkCopy(unfinished, version);
    syncToDisk(unfinished);
    renameSync(unfinished, copy);
  } catch (error) {
    rmSync(unfinished, { force: true });
    throw new BackupError(folder, error);
  }
  removeOldBackups(path);
  return copy;
}

function checkCopy(path: string, version: number): void {
  const copy = new DatabaseSync(path, { readOnly: true });
  try {
    const check = copy.prepare("PRAGMA quick_check").get()?.["quick_check"];
    const copied = copy.prepare("PRAGMA user_version").get()?.["user_version"];
    if (check !== "ok" || copied !== version) throw new Error("The copy is damaged");
  } finally {
    copy.close();
  }
}

function syncToDisk(path: string): void {
  const file = openSync(path, "r+");
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}

function removeOldBackups(path: string): void {
  const folder = dirname(path);
  const prefix = `${basename(path, ".db")}-v`;
  const format = /^\d+-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.db(\.tmp)?$/;
  const copies = readdirSync(folder)
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) => {
      const [, date, unfinished] = format.exec(name.slice(prefix.length)) ?? [];
      return date ? [{ name, date, unfinished: unfinished !== undefined }] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const old = copies.filter((copy) => !copy.unfinished).slice(MAX_BACKUPS);
  // An unfinished one is left only if the computer went off during a copy.
  for (const { name } of [...old, ...copies.filter((copy) => copy.unfinished)]) {
    try {
      rmSync(join(folder, name));
    } catch {
      // One copy too many is no reason to stop the app.
    }
  }
}
