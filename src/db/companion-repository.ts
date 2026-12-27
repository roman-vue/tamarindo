import type { DatabaseSync } from "node:sqlite";
import type { CompanionRepository, CompanionSizes } from "../core/companion.ts";

const SIZES_KEY = "companion_sizes";

export function createCompanionRepository(db: DatabaseSync): CompanionRepository {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const set = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);

  return {
    readSizes() {
      const value = get.get(SIZES_KEY)?.["value"];
      return value === undefined ? {} : (JSON.parse(String(value)) as CompanionSizes);
    },
    saveSizes(sizes) {
      set.run(SIZES_KEY, JSON.stringify(sizes));
    },
  };
}
