import type { DatabaseSync } from "node:sqlite";
import type { Note, NotesRepository, NoteStatus } from "../core/notes.ts";

interface NoteRow {
  id: number;
  content: string;
  tags: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  done_at: string | null;
}

const BY_STATUS: Record<NoteStatus, { where: string; newest: string }> = {
  pending: { where: "archived_at IS NULL AND done_at IS NULL", newest: "created_at" },
  done: { where: "archived_at IS NULL AND done_at IS NOT NULL", newest: "done_at" },
  archived: { where: "archived_at IS NOT NULL", newest: "archived_at" },
};

export function createNotesRepository(db: DatabaseSync): NotesRepository {
  const insert = db.prepare(`
    INSERT INTO notes (content, tags, created_at, updated_at, done_at, archived_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const findById = db.prepare("SELECT * FROM notes WHERE id = ?");
  const listActive = db.prepare(`
    SELECT * FROM notes WHERE archived_at IS NULL
    ORDER BY created_at DESC, id DESC
  `);
  // instr instead of LIKE, so "%" and "_" are plain text.
  const searchActive = db.prepare(`
    SELECT * FROM notes
    WHERE archived_at IS NULL AND instr(fold_text(content), fold_text(?)) > 0
    ORDER BY created_at DESC, id DESC
  `);
  const prepareStatus = (status: NoteStatus) =>
    db.prepare(`
      SELECT * FROM notes
      WHERE ${BY_STATUS[status].where} AND instr(fold_text(content), fold_text(?)) > 0
      ORDER BY ${BY_STATUS[status].newest} DESC, id DESC
    `);
  const listByStatus = {
    pending: prepareStatus("pending"),
    done: prepareStatus("done"),
    archived: prepareStatus("archived"),
  };
  const listActiveCreatedBetween = db.prepare(`
    SELECT * FROM notes
    WHERE archived_at IS NULL AND created_at >= ? AND created_at < ?
    ORDER BY created_at DESC, id DESC
  `);
  const save = db.prepare(`
    UPDATE notes SET content = ?, tags = ?, updated_at = ?, done_at = ?, archived_at = ?
    WHERE id = ?
  `);

  return {
    insert(note) {
      const { lastInsertRowid } = insert.run(
        note.content,
        JSON.stringify(note.tags),
        note.createdAt,
        note.updatedAt,
        note.doneAt,
        note.archivedAt,
      );
      return { ...note, id: Number(lastInsertRowid) };
    },

    findById(id) {
      const row = findById.get(id);
      return row ? toNote(row) : null;
    },

    listActive() {
      return listActive.all().map(toNote);
    },

    searchActive(text) {
      return searchActive.all(text).map(toNote);
    },

    listByStatus(status, text) {
      return listByStatus[status].all(text).map(toNote);
    },

    listActiveCreatedBetween(start, end) {
      return listActiveCreatedBetween.all(start, end).map(toNote);
    },

    save(note) {
      save.run(
        note.content,
        JSON.stringify(note.tags),
        note.updatedAt,
        note.doneAt,
        note.archivedAt,
        note.id,
      );
    },
  };
}

function toNote(value: unknown): Note {
  const row = value as NoteRow;
  return {
    id: row.id,
    content: row.content,
    tags: JSON.parse(row.tags) as string[],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    doneAt: row.done_at,
    archivedAt: row.archived_at,
  };
}
