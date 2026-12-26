import { DatabaseSync } from "node:sqlite";
import { foldText } from "../core/text.ts";
import { migrations } from "./schema.ts";

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  try {
    db.function("fold_text", { deterministic: true }, (value) => foldText(String(value)));
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: DatabaseSync): void {
  const current = Number(db.prepare("PRAGMA user_version").get()?.["user_version"]);
  if (current > migrations.length) {
    throw new Error(`Database version ${current} is newer than this app supports`);
  }

  migrations.slice(current).forEach((sql, index) => {
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${current + index + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });
}
