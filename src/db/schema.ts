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
];
