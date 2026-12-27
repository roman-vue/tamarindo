// Each entry upgrades the database by one version. Never edit a released entry:
// append a new one.
export const migrations: readonly string[] = [
  `
  CREATE TABLE notes (
    id          INTEGER PRIMARY KEY,
    content     TEXT NOT NULL,
    tags        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    archived_at TEXT
  ) STRICT;

  CREATE TABLE pomodoros (
    id              INTEGER PRIMARY KEY,
    task            TEXT NOT NULL,
    planned_minutes INTEGER NOT NULL CHECK (planned_minutes > 0),
    started_at      TEXT NOT NULL,
    ended_at        TEXT,
    status          TEXT NOT NULL CHECK (status IN ('active', 'finished', 'cancelled')),
    CHECK ((status = 'active') = (ended_at IS NULL))
  ) STRICT;

  CREATE UNIQUE INDEX one_active_pomodoro ON pomodoros (status) WHERE status = 'active';

  CREATE TABLE work_sessions (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('normal', 'update')),
    started_at TEXT NOT NULL,
    ended_at   TEXT
  ) STRICT;

  -- NULLs never collide in a unique index, so index the expression instead.
  CREATE UNIQUE INDEX one_active_work_session ON work_sessions ((ended_at IS NULL))
    WHERE ended_at IS NULL;

  -- weekday follows Date.getDay(): 0 is Sunday. Times are local, as HH:MM.
  CREATE TABLE work_schedule (
    weekday    INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
    start_time TEXT NOT NULL,
    end_time   TEXT NOT NULL,
    CHECK (start_time < end_time)
  ) STRICT;
  `,
  `
  CREATE TABLE settings (
    key   TEXT NOT NULL PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
  `,
  `
  ALTER TABLE notes ADD COLUMN done_at TEXT;
  `,
  `
  CREATE TABLE routines (
    id                  INTEGER PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,
    focus_minutes       INTEGER NOT NULL CHECK (focus_minutes > 0),
    short_break_minutes INTEGER NOT NULL CHECK (short_break_minutes >= 0),
    long_break_minutes  INTEGER NOT NULL CHECK (long_break_minutes >= 0),
    rounds              INTEGER NOT NULL CHECK (rounds > 0)
  ) STRICT;

  -- Added here and not at every start, so a deleted one does not come back.
  INSERT INTO routines
    (name, focus_minutes, short_break_minutes, long_break_minutes, rounds)
  VALUES
    ('Programar', 25, 5, 15, 4),
    ('Estudiar', 50, 10, 20, 2),
    ('Rápido', 15, 0, 0, 1);

  -- A copy of the routine in progress, with its step. The id allows only one row.
  CREATE TABLE active_routine (
    id                  INTEGER PRIMARY KEY CHECK (id = 1),
    name                TEXT NOT NULL,
    focus_minutes       INTEGER NOT NULL CHECK (focus_minutes > 0),
    short_break_minutes INTEGER NOT NULL CHECK (short_break_minutes >= 0),
    long_break_minutes  INTEGER NOT NULL CHECK (long_break_minutes >= 0),
    rounds              INTEGER NOT NULL,
    task                TEXT NOT NULL,
    round               INTEGER NOT NULL CHECK (round BETWEEN 1 AND rounds),
    step                TEXT NOT NULL CHECK (step IN ('focus', 'short_break', 'long_break')),
    break_started_at    TEXT,
    CHECK (step <> 'focus' OR break_started_at IS NULL)
  ) STRICT;
  `,
  `
  ALTER TABLE work_sessions ADD COLUMN edited_at TEXT;
  `,
  `
  -- What was running when a task was created and when it was done. The routine is
  -- a copy of its name, so it stays when the routine is deleted.
  CREATE TABLE tasks (
    id                 INTEGER PRIMARY KEY,
    content            TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    created_routine    TEXT,
    created_session_id INTEGER REFERENCES work_sessions (id) ON DELETE SET NULL,
    done_at            TEXT,
    done_routine       TEXT,
    done_session_id    INTEGER REFERENCES work_sessions (id) ON DELETE SET NULL,
    CHECK (done_at IS NOT NULL OR (done_routine IS NULL AND done_session_id IS NULL))
  ) STRICT;

  -- The task of the old pomodoros. Rounds in a row with the same text, less than
  -- 3 hours apart, were one task. It is done if one of them was finished, unless
  -- it is still running.
  WITH steps AS (
    SELECT *, task IS lag(task) OVER in_time
      AND unixepoch(started_at)
        - unixepoch(coalesce(lag(ended_at) OVER in_time, started_at)) < 3 * 3600 AS goes_on
    FROM pomodoros
    WINDOW in_time AS (ORDER BY started_at, id)
  ),
  grouped AS (
    SELECT *, sum(NOT goes_on) OVER (ORDER BY started_at, id) AS number FROM steps
  ),
  old_tasks AS (
    SELECT
      task,
      min(started_at) AS created_at,
      max(ended_at) FILTER (WHERE status = 'finished') AS finished_at,
      max(status = 'active') OR (
        number = (SELECT max(number) FROM grouped)
        AND task IS (SELECT task FROM active_routine)
      ) AS is_running
    FROM grouped
    GROUP BY number
  )
  INSERT INTO tasks (content, created_at, created_routine, done_at)
  SELECT
    task,
    created_at,
    CASE WHEN is_running THEN coalesce((SELECT name FROM active_routine), 'free') END,
    CASE WHEN is_running THEN NULL ELSE finished_at END
  FROM old_tasks
  ORDER BY created_at;

  -- The pomodoros of a routine that waits since long ago may be deleted already.
  INSERT INTO tasks (content, created_at, created_routine)
  SELECT task, coalesce(break_started_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), name
  FROM active_routine
  WHERE NOT EXISTS (
    SELECT 1 FROM tasks WHERE content = active_routine.task AND done_at IS NULL
  );

  -- The same task cancelled many times is only pending once.
  DELETE FROM tasks WHERE done_at IS NULL AND EXISTS (
    SELECT 1 FROM tasks AS other
    WHERE other.content = tasks.content AND other.done_at IS NULL
      AND (other.created_routine IS NOT NULL, other.id) > (tasks.created_routine IS NOT NULL, tasks.id)
  );

  UPDATE tasks SET
    created_session_id = (
      SELECT id FROM work_sessions
      WHERE started_at <= tasks.created_at AND coalesce(ended_at, tasks.created_at) >= tasks.created_at
      ORDER BY started_at DESC LIMIT 1
    ),
    done_session_id = (
      SELECT id FROM work_sessions
      WHERE started_at <= tasks.done_at AND coalesce(ended_at, tasks.done_at) >= tasks.done_at
      ORDER BY started_at DESC LIMIT 1
    );

  -- The name of the routine, 'free', or NULL for the old ones, which did not save it.
  ALTER TABLE pomodoros ADD COLUMN routine TEXT;
  UPDATE pomodoros SET routine = coalesce((SELECT name FROM active_routine), 'free')
  WHERE status = 'active';
  ALTER TABLE pomodoros DROP COLUMN task;
  ALTER TABLE active_routine DROP COLUMN task;

  -- The yes of the user did not include any task, so the app asks again.
  DELETE FROM settings WHERE key = 'retention_confirmed';
  `,
];
