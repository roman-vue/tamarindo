import type { DatabaseSync } from "node:sqlite";
import type { Pomodoro, PomodorosRepository, PomodoroStatus } from "../core/pomodoros.ts";

interface PomodoroRow {
  id: number;
  task: string;
  planned_minutes: number;
  started_at: string;
  ended_at: string | null;
  status: PomodoroStatus;
}

export function createPomodorosRepository(db: DatabaseSync): PomodorosRepository {
  const insert = db.prepare(`
    INSERT INTO pomodoros (task, planned_minutes, started_at, ended_at, status)
    VALUES (?, ?, ?, ?, ?)
  `);
  const findActive = db.prepare("SELECT * FROM pomodoros WHERE status = 'active'");
  const findLastFinished = db.prepare(`
    SELECT * FROM pomodoros WHERE status = 'finished'
    ORDER BY ended_at DESC, id DESC LIMIT 1
  `);
  const listFinishedBetween = db.prepare(`
    SELECT * FROM pomodoros
    WHERE status = 'finished' AND ended_at >= ? AND ended_at < ?
    ORDER BY ended_at, id
  `);
  const save = db.prepare("UPDATE pomodoros SET ended_at = ?, status = ? WHERE id = ?");

  return {
    insert(pomodoro) {
      const { lastInsertRowid } = insert.run(
        pomodoro.task,
        pomodoro.plannedMinutes,
        pomodoro.startedAt,
        pomodoro.endedAt,
        pomodoro.status,
      );
      return { ...pomodoro, id: Number(lastInsertRowid) };
    },

    findActive() {
      const row = findActive.get();
      return row ? toPomodoro(row) : null;
    },

    findLastFinished() {
      const row = findLastFinished.get();
      return row ? toPomodoro(row) : null;
    },

    listFinishedBetween(start, end) {
      return listFinishedBetween.all(start, end).map(toPomodoro);
    },

    save(pomodoro) {
      save.run(pomodoro.endedAt, pomodoro.status, pomodoro.id);
    },
  };
}

function toPomodoro(value: unknown): Pomodoro {
  const row = value as PomodoroRow;
  return {
    id: row.id,
    task: row.task,
    plannedMinutes: row.planned_minutes,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status,
  };
}
