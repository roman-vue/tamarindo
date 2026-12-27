import type { DatabaseSync } from "node:sqlite";
import {
  FREE_POMODORO,
  type Pomodoro,
  type PomodorosRepository,
  type PomodoroStatus,
} from "../core/pomodoros.ts";
import type { ActiveRoutine, Step } from "../core/rounds.ts";

interface PomodoroRow {
  id: number;
  routine: string | null;
  planned_minutes: number;
  started_at: string;
  ended_at: string | null;
  status: PomodoroStatus;
}

interface ActiveRoutineRow {
  name: string;
  focus_minutes: number;
  short_break_minutes: number;
  long_break_minutes: number;
  rounds: number;
  round: number;
  step: Step;
  break_started_at: string | null;
}

export function createPomodorosRepository(db: DatabaseSync): PomodorosRepository {
  const insert = db.prepare(`
    INSERT INTO pomodoros (routine, planned_minutes, started_at, ended_at, status)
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
  const lastFinishedBefore = db.prepare(
    "SELECT max(ended_at) AS date FROM pomodoros WHERE status = 'finished' AND ended_at < ?",
  );
  const firstFinishedFrom = db.prepare(
    "SELECT min(ended_at) AS date FROM pomodoros WHERE status = 'finished' AND ended_at >= ?",
  );
  const end = db.prepare("UPDATE pomodoros SET ended_at = ?, status = ? WHERE id = ?");
  const findRoutine = db.prepare("SELECT * FROM active_routine");
  const lastRoutineName = db.prepare(`
    SELECT routine FROM pomodoros WHERE routine <> ? ORDER BY started_at DESC, id DESC LIMIT 1
  `);
  const removeRoutine = db.prepare("DELETE FROM active_routine");
  const saveRoutine = db.prepare(`
    INSERT OR REPLACE INTO active_routine (
      id, name, focus_minutes, short_break_minutes, long_break_minutes, rounds,
      round, step, break_started_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  function insertPomodoro(pomodoro: Omit<Pomodoro, "id">): Pomodoro {
    const { routine, plannedMinutes, startedAt, endedAt, status } = pomodoro;
    const { lastInsertRowid } = insert.run(routine, plannedMinutes, startedAt, endedAt, status);
    return { ...pomodoro, id: Number(lastInsertRowid) };
  }

  function replaceRoutine(routine: ActiveRoutine | null): void {
    if (!routine) {
      removeRoutine.run();
      return;
    }
    saveRoutine.run(
      routine.name,
      routine.focusMinutes,
      routine.shortBreakMinutes,
      routine.longBreakMinutes,
      routine.rounds,
      routine.round,
      routine.step,
      routine.breakStartedAt,
    );
  }

  return {
    save({ ended, started, routine }) {
      db.exec("BEGIN");
      try {
        // First, because only one can be active.
        if (ended) end.run(ended.endedAt, ended.status, ended.id);
        const inserted = started ? insertPomodoro(started) : null;
        if (routine !== undefined) replaceRoutine(routine);
        db.exec("COMMIT");
        return inserted;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    findRoutine() {
      const row = findRoutine.get();
      return row ? toActiveRoutine(row) : null;
    },

    lastRoutineName() {
      return (lastRoutineName.get(FREE_POMODORO)?.["routine"] as string | undefined) ?? null;
    },

    findActive() {
      const row = findActive.get();
      return row ? toPomodoro(row) : null;
    },

    findLastFinished() {
      const row = findLastFinished.get();
      return row ? toPomodoro(row) : null;
    },

    lastFinishedBefore: (date) => lastFinishedBefore.get(date)!["date"] as string | null,
    firstFinishedFrom: (date) => firstFinishedFrom.get(date)!["date"] as string | null,

    listFinishedBetween(start, end) {
      return listFinishedBetween.all(start, end).map(toPomodoro);
    },
  };
}

function toPomodoro(value: unknown): Pomodoro {
  const row = value as PomodoroRow;
  return {
    id: row.id,
    routine: row.routine,
    plannedMinutes: row.planned_minutes,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status,
  };
}

function toActiveRoutine(value: unknown): ActiveRoutine {
  const row = value as ActiveRoutineRow;
  return {
    name: row.name,
    focusMinutes: row.focus_minutes,
    shortBreakMinutes: row.short_break_minutes,
    longBreakMinutes: row.long_break_minutes,
    rounds: row.rounds,
    round: row.round,
    step: row.step,
    breakStartedAt: row.break_started_at,
  };
}
