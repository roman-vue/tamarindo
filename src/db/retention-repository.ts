import type { DatabaseSync } from "node:sqlite";
import type { RetentionRepository, RetentionWeeks } from "../core/retention.ts";

const WEEKS_KEY = "retention_weeks";
const CONFIRMED_KEY = "retention_confirmed";
const DELETED_KEY = "retention_deleted_before";
const POSTPONED_KEY = "retention_postponed_on";

// The same condition to count and to delete, so the user sees what will go.
// An active one has no end, so it is never here. A cancelled pomodoro is.
const OLD_SESSIONS = "FROM work_sessions WHERE ended_at IS NOT NULL AND ended_at < ?";
const OLD_POMODOROS = "FROM pomodoros WHERE ended_at IS NOT NULL AND ended_at < ?";
const OLD_TASKS = "FROM tasks WHERE done_at IS NOT NULL AND done_at < ?";

const parseWeeks = (text: string) =>
  text === "forever" ? null : (Number(text) as RetentionWeeks);

export function createRetentionRepository(db: DatabaseSync): RetentionRepository {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const set = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);
  const countSessions = db.prepare(`SELECT count(*) AS total, min(started_at) AS first ${OLD_SESSIONS}`);
  const countPomodoros = db.prepare(`
    SELECT count(*) AS total, min(ended_at) AS first,
      count(*) FILTER (WHERE status = 'cancelled') AS cancelled
    ${OLD_POMODOROS}
  `);
  const countTasks = db.prepare(`SELECT count(*) AS total, min(done_at) AS first ${OLD_TASKS}`);
  const deleteSessions = db.prepare(`DELETE ${OLD_SESSIONS}`);
  const deletePomodoros = db.prepare(`DELETE ${OLD_POMODOROS}`);
  const deleteTasks = db.prepare(`DELETE ${OLD_TASKS}`);
  const read = (key: string) => get.get(key)?.["value"] as string | undefined;

  return {
    read() {
      const weeks = read(WEEKS_KEY);
      const confirmed = read(CONFIRMED_KEY);
      return {
        weeks: weeks === undefined ? undefined : parseWeeks(weeks),
        confirmed: confirmed === undefined ? undefined : confirmed === "yes",
        deletedBefore: read(DELETED_KEY),
        postponedOn: read(POSTPONED_KEY),
      };
    },

    countEndedBefore(end) {
      const sessions = countSessions.get(end)!;
      const pomodoros = countPomodoros.get(end)!;
      const tasks = countTasks.get(end)!;
      const dates = [sessions, pomodoros, tasks]
        .map((found) => found["first"])
        .filter((date) => date !== null);
      return {
        sessions: Number(sessions["total"]),
        pomodoros: Number(pomodoros["total"]),
        cancelled: Number(pomodoros["cancelled"]),
        tasks: Number(tasks["total"]),
        firstDate: (dates as string[]).sort()[0] ?? null,
      };
    },

    save({ weeks, confirmed, deletedBefore, postponedOn }, deleteBefore) {
      db.exec("BEGIN");
      try {
        if (weeks !== undefined) set.run(WEEKS_KEY, weeks === null ? "forever" : String(weeks));
        if (confirmed !== undefined) set.run(CONFIRMED_KEY, confirmed ? "yes" : "no");
        if (deletedBefore) set.run(DELETED_KEY, deletedBefore);
        if (postponedOn) set.run(POSTPONED_KEY, postponedOn);
        if (deleteBefore !== undefined) {
          deleteSessions.run(deleteBefore);
          deletePomodoros.run(deleteBefore);
          deleteTasks.run(deleteBefore);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
