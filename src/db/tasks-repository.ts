import type { DatabaseSync } from "node:sqlite";
import type { Task, TaskPlace, TasksRepository } from "../core/tasks.ts";
import type { WorkSessionKind } from "../core/workday.ts";

interface TaskRow {
  id: number;
  content: string;
  created_at: string;
  created_routine: string | null;
  created_session_id: number | null;
  created_kind: WorkSessionKind | null;
  created_start: string | null;
  done_at: string | null;
  done_routine: string | null;
  done_session_id: number | null;
  done_kind: WorkSessionKind | null;
  done_start: string | null;
}

const SELECT = `
  SELECT tasks.*,
    created.kind AS created_kind, created.started_at AS created_start,
    done.kind AS done_kind, done.started_at AS done_start
  FROM tasks
  LEFT JOIN work_sessions AS created ON created.id = created_session_id
  LEFT JOIN work_sessions AS done ON done.id = done_session_id
`;

export function createTasksRepository(db: DatabaseSync): TasksRepository {
  // Between two rounds there is no pomodoro, but the routine is still running.
  const findRoutine = db.prepare(`
    SELECT coalesce(
      (SELECT name FROM active_routine),
      (SELECT routine FROM pomodoros WHERE status = 'active')
    ) AS name
  `);
  const findSession = db.prepare(
    "SELECT id, kind, started_at FROM work_sessions WHERE ended_at IS NULL",
  );
  const insert = db.prepare(`
    INSERT INTO tasks (
      content, created_at, created_routine, created_session_id,
      done_at, done_routine, done_session_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const findById = db.prepare(`${SELECT} WHERE tasks.id = ?`);
  const list = {
    pending: db.prepare(`${SELECT} WHERE done_at IS NULL ORDER BY created_at DESC, tasks.id DESC`),
    done: db.prepare(`${SELECT} WHERE done_at IS NOT NULL ORDER BY done_at DESC, tasks.id DESC`),
  };
  const listDoneBetween = db.prepare(
    `${SELECT} WHERE done_at >= ? AND done_at < ? ORDER BY done_at, tasks.id`,
  );
  const lastDoneBefore = db.prepare("SELECT max(done_at) AS date FROM tasks WHERE done_at < ?");
  const firstDoneFrom = db.prepare("SELECT min(done_at) AS date FROM tasks WHERE done_at >= ?");
  const save = db.prepare(`
    UPDATE tasks SET content = ?, done_at = ?, done_routine = ?, done_session_id = ? WHERE id = ?
  `);
  const remove = db.prepare("DELETE FROM tasks WHERE id = ?");

  return {
    currentPlace() {
      const session = findSession.get();
      return {
        routine: findRoutine.get()!["name"] as string | null,
        workday: session
          ? toWorkday(
              Number(session["id"]),
              session["kind"] as WorkSessionKind,
              String(session["started_at"]),
            )
          : null,
      };
    },

    insert(task) {
      const { content, createdAt, createdIn, doneAt, doneIn } = task;
      const { lastInsertRowid } = insert.run(
        content,
        createdAt,
        createdIn.routine,
        createdIn.workday?.id ?? null,
        doneAt,
        doneIn?.routine ?? null,
        doneIn?.workday?.id ?? null,
      );
      return { ...task, id: Number(lastInsertRowid) };
    },

    findById(id) {
      const row = findById.get(id);
      return row ? toTask(row) : null;
    },

    list: (status) => list[status].all().map(toTask),
    listDoneBetween: (start, end) => listDoneBetween.all(start, end).map(toTask),
    lastDoneBefore: (date) => lastDoneBefore.get(date)!["date"] as string | null,
    firstDoneFrom: (date) => firstDoneFrom.get(date)!["date"] as string | null,

    save({ id, content, doneAt, doneIn }) {
      save.run(content, doneAt, doneIn?.routine ?? null, doneIn?.workday?.id ?? null, id);
    },

    remove(id) {
      remove.run(id);
    },
  };
}

function toTask(value: unknown): Task {
  const row = value as TaskRow;
  return {
    id: row.id,
    content: row.content,
    createdAt: row.created_at,
    createdIn: {
      routine: row.created_routine,
      workday: toWorkday(row.created_session_id, row.created_kind, row.created_start),
    },
    doneAt: row.done_at,
    doneIn:
      row.done_at === null
        ? null
        : {
            routine: row.done_routine,
            workday: toWorkday(row.done_session_id, row.done_kind, row.done_start),
          },
  };
}

function toWorkday(
  id: number | null,
  kind: WorkSessionKind | null,
  startedAt: string | null,
): TaskPlace["workday"] {
  return id === null || kind === null || startedAt === null ? null : { id, kind, startedAt };
}
