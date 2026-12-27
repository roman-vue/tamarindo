import { DatabaseSync } from "node:sqlite";
import type { Clock } from "../core/clock.ts";
import { foldText } from "../core/text.ts";
import { backUpDatabase } from "./backup.ts";
import { migrations } from "./schema.ts";

/** The schema creates the example routines in Spanish, and a released entry never changes. */
const ENGLISH_EXAMPLES = { Programar: "Coding", Estudiar: "Studying", Rápido: "Quick" };

/**
 * Upgrades an old database, after saving a copy of it in the same folder. The
 * language is only for the example routines of a new one.
 */
export function openDatabase(
  path: string,
  clock: Clock = () => new Date(),
  language: "es" | "en" = "es",
): DatabaseSync {
  const db = new DatabaseSync(path);
  try {
    db.function("fold_text", { deterministic: true }, (value) => foldText(String(value)));
    // Overwrites what is deleted. Without it, old text stays in the file.
    db.exec("PRAGMA secure_delete = ON");
    migrate(db, path, clock, language);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: DatabaseSync, path: string, clock: Clock, language: "es" | "en"): void {
  const current = Number(db.prepare("PRAGMA user_version").get()?.["user_version"]);
  if (current > migrations.length) {
    throw new Error(`Database version ${current} is newer than this app supports`);
  }
  // Version 0 is a new file: there is nothing to lose yet.
  if (current > 0 && current < migrations.length) backUpDatabase(db, path, current, clock());

  migrations.slice(current).forEach((sql, index) => {
    const version = current + index + 1;
    db.exec("BEGIN");
    try {
      db.exec(sql);
      if (current === 0 && version === migrations.length && language === "en") translateExamples(db);
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });
}

function translateExamples(db: DatabaseSync): void {
  const rename = db.prepare("UPDATE routines SET name = ? WHERE name = ?");
  for (const [spanish, english] of Object.entries(ENGLISH_EXAMPLES)) rename.run(english, spanish);
}
