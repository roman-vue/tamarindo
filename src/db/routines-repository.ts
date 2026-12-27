import type { DatabaseSync } from "node:sqlite";
import type { Routine, RoutineInput, RoutinesRepository } from "../core/routines.ts";

interface RoutineRow {
  id: number;
  name: string;
  focus_minutes: number;
  short_break_minutes: number;
  long_break_minutes: number;
  rounds: number;
}

export function createRoutinesRepository(db: DatabaseSync): RoutinesRepository {
  const list = db.prepare("SELECT * FROM routines ORDER BY id");
  const insert = db.prepare(`
    INSERT INTO routines (name, focus_minutes, short_break_minutes, long_break_minutes, rounds)
    VALUES (?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE routines
    SET name = ?, focus_minutes = ?, short_break_minutes = ?, long_break_minutes = ?, rounds = ?
    WHERE id = ?
  `);
  const remove = db.prepare("DELETE FROM routines WHERE id = ?");
  const valuesOf = (routine: RoutineInput) =>
    [
      routine.name,
      routine.focusMinutes,
      routine.shortBreakMinutes,
      routine.longBreakMinutes,
      routine.rounds,
    ] as const;

  return {
    list: () => list.all().map(toRoutine),
    insert(routine) {
      return { ...routine, id: Number(insert.run(...valuesOf(routine)).lastInsertRowid) };
    },
    update(routine) {
      update.run(...valuesOf(routine), routine.id);
    },
    remove(id) {
      remove.run(id);
    },
  };
}

function toRoutine(value: unknown): Routine {
  const row = value as RoutineRow;
  return {
    id: row.id,
    name: row.name,
    focusMinutes: row.focus_minutes,
    shortBreakMinutes: row.short_break_minutes,
    longBreakMinutes: row.long_break_minutes,
    rounds: row.rounds,
  };
}
