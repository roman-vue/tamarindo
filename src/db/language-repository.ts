import type { DatabaseSync } from "node:sqlite";
import type { LanguageRepository } from "../core/language.ts";

const LANGUAGE_KEY = "language";

export function createLanguageRepository(db: DatabaseSync): LanguageRepository {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const set = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);

  return {
    read() {
      const value = get.get(LANGUAGE_KEY)?.["value"];
      return value === undefined ? null : String(value);
    },
    save(language) {
      set.run(LANGUAGE_KEY, language);
    },
  };
}
