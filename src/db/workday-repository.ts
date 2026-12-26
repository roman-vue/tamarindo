import type { DatabaseSync } from "node:sqlite";
import type {
  ScheduleDay,
  WorkdayRepository,
  WorkSession,
  WorkSessionKind,
} from "../core/workday.ts";

const TRACKING_KEY = "workday_tracking";

interface WorkSessionRow {
  id: number;
  kind: WorkSessionKind;
  started_at: string;
  ended_at: string | null;
}

interface ScheduleRow {
  weekday: number;
  start_time: string;
  end_time: string;
}

export function createWorkdayRepository(db: DatabaseSync): WorkdayRepository {
  const getSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
  const setSetting = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value
  `);
  const getSchedule = db.prepare("SELECT * FROM work_schedule ORDER BY weekday");
  const clearSchedule = db.prepare("DELETE FROM work_schedule");
  const insertDay = db.prepare(
    "INSERT INTO work_schedule (weekday, start_time, end_time) VALUES (?, ?, ?)",
  );
  const insertSession = db.prepare(
    "INSERT INTO work_sessions (kind, started_at, ended_at) VALUES (?, ?, ?)",
  );
  const findActiveSession = db.prepare("SELECT * FROM work_sessions WHERE ended_at IS NULL");
  // Every date has the same UTC format, so text order is time order.
  const listSessionsBetween = db.prepare(`
    SELECT * FROM work_sessions
    WHERE (ended_at IS NULL OR ended_at > ?) AND started_at < ?
    ORDER BY started_at, id
  `);
  const saveSession = db.prepare("UPDATE work_sessions SET ended_at = ? WHERE id = ?");

  function transaction(action: () => void): void {
    db.exec("BEGIN");
    try {
      action();
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function writeSchedule(schedule: ScheduleDay[]): void {
    clearSchedule.run();
    for (const day of schedule) insertDay.run(day.weekday, day.startTime, day.endTime);
  }

  return {
    isEnabled() {
      return getSetting.get(TRACKING_KEY)?.["value"] === "on";
    },

    // No row means that the user never decided.
    isAnswered() {
      return getSetting.get(TRACKING_KEY) !== undefined;
    },

    enable(schedule) {
      transaction(() => {
        writeSchedule(schedule);
        setSetting.run(TRACKING_KEY, "on");
      });
    },

    disable() {
      setSetting.run(TRACKING_KEY, "off");
    },

    getSchedule() {
      return getSchedule.all().map(toScheduleDay);
    },

    replaceSchedule(schedule) {
      transaction(() => writeSchedule(schedule));
    },

    insertSession(session) {
      const { lastInsertRowid } = insertSession.run(
        session.kind,
        session.startedAt,
        session.endedAt,
      );
      return { ...session, id: Number(lastInsertRowid) };
    },

    findActiveSession() {
      const row = findActiveSession.get();
      return row ? toWorkSession(row) : null;
    },

    listSessionsBetween(start, end) {
      return listSessionsBetween.all(start, end).map(toWorkSession);
    },

    saveSession(session) {
      saveSession.run(session.endedAt, session.id);
    },
  };
}

function toWorkSession(value: unknown): WorkSession {
  const row = value as WorkSessionRow;
  return { id: row.id, kind: row.kind, startedAt: row.started_at, endedAt: row.ended_at };
}

function toScheduleDay(value: unknown): ScheduleDay {
  const row = value as ScheduleRow;
  return { weekday: row.weekday, startTime: row.start_time, endTime: row.end_time };
}
