import type { DatabaseSync } from "node:sqlite";
import type { SoundRepository } from "../core/sound.ts";

const SOUND_KEY = "sound";

export function createSoundRepository(db: DatabaseSync): SoundRepository {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const set = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);

  return {
    read() {
      const value = get.get(SOUND_KEY)?.["value"];
      return value === undefined ? null : value === "on";
    },
    save(enabled) {
      set.run(SOUND_KEY, enabled ? "on" : "off");
    },
  };
}
