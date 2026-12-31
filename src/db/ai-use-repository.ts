import type { DatabaseSync } from "node:sqlite";

const LAST_USE_KEY = "ai_last_used_at";
const INVITED_KEY = "ai_invited";

export type AiUseRepository = ReturnType<typeof createAiUseRepository>;

/** Only when an AI used Tamarindo. Never which one, or what it asked. */
export function createAiUseRepository(db: DatabaseSync) {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const set = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);

  return {
    read: () => (get.get(LAST_USE_KEY)?.["value"] as string | undefined) ?? null,
    save: (usedAt: string) => void set.run(LAST_USE_KEY, usedAt),
    wasInvited: () => get.get(INVITED_KEY) !== undefined,
    saveInvited: () => void set.run(INVITED_KEY, "yes"),
  };
}
