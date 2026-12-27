import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { ConflictError, NotFoundError, ValidationError } from "./errors.ts";

// All dates are UTC ISO 8601 strings.
export interface Note {
  id: number;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  /** Independent of archivedAt: a restored note is done or pending, as it was. */
  doneAt: string | null;
  archivedAt: string | null;
}

export const NOTE_STATUSES = ["pending", "done", "archived"] as const;

/** Archived wins: a done note that is archived is only in "archived". */
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export interface CreateNoteInput {
  content: string;
  tags?: string[];
}

export interface UpdateNoteInput {
  content?: string;
  tags?: string[];
}

export interface NotesRepository {
  insert(note: Omit<Note, "id">): Note;
  findById(id: number): Note | null;
  /** Non-archived notes, done or not, newest first. */
  listActive(): Note[];
  /** Like listActive, keeping only notes whose content contains the text. */
  searchActive(text: string): Note[];
  /** The last to get that status first. A blank text matches every note. */
  listByStatus(status: NoteStatus, text: string): Note[];
  /** Like listActive, from the start (included) to the end (excluded). */
  listActiveCreatedBetween(start: string, end: string): Note[];
  save(note: Note): void;
}

export type NotesService = ReturnType<typeof createNotesService>;

export function createNotesService(
  repository: NotesRepository,
  clock: Clock = () => new Date(),
  onChange: OnChange = ignoreChanges,
) {
  const now = () => clock().toISOString();

  function getExisting(id: number): Note {
    const note = repository.findById(id);
    if (!note) throw new NotFoundError(`Note ${id} not found`);
    return note;
  }

  function getEditable(id: number): Note {
    const note = getExisting(id);
    if (note.archivedAt !== null) {
      throw new ConflictError(`Note ${id} is archived. Restore it first`);
    }
    return note;
  }

  function save(note: Note): Note {
    repository.save(note);
    onChange("notes");
    return note;
  }

  return {
    create(input: CreateNoteInput): Note {
      const timestamp = now();
      const note = repository.insert({
        content: normalizeContent(input.content),
        tags: normalizeTags(input.tags ?? []),
        createdAt: timestamp,
        updatedAt: timestamp,
        doneAt: null,
        archivedAt: null,
      });
      onChange("notes");
      return note;
    },

    list(): Note[] {
      return repository.listActive();
    },

    search(query: string): Note[] {
      const text = query.trim();
      return text === "" ? repository.listActive() : repository.searchActive(text);
    },

    withStatus(status: NoteStatus, query = ""): Note[] {
      return repository.listByStatus(status, query.trim());
    },

    /** Non-archived notes between two UTC dates. The end is excluded. */
    createdBetween(start: string, end: string): Note[] {
      return repository.listActiveCreatedBetween(start, end);
    },

    update(id: number, input: UpdateNoteInput): Note {
      if (input.content === undefined && input.tags === undefined) {
        throw new ValidationError("Nothing to update");
      }
      const note = getEditable(id);
      return save({
        ...note,
        content: input.content === undefined ? note.content : normalizeContent(input.content),
        tags: input.tags === undefined ? note.tags : normalizeTags(input.tags),
        updatedAt: now(),
      });
    },

    markDone(id: number): Note {
      const note = getEditable(id);
      return note.doneAt === null ? save({ ...note, doneAt: now() }) : note;
    },

    markPending(id: number): Note {
      const note = getEditable(id);
      return note.doneAt === null ? note : save({ ...note, doneAt: null });
    },

    archive(id: number): Note {
      const note = getExisting(id);
      return note.archivedAt === null ? save({ ...note, archivedAt: now() }) : note;
    },

    restore(id: number): Note {
      const note = getExisting(id);
      return note.archivedAt === null ? note : save({ ...note, archivedAt: null });
    },
  };
}

function normalizeContent(content: string): string {
  const trimmed = content.trim();
  if (trimmed === "") throw new ValidationError("Note content cannot be empty");
  return trimmed;
}

function normalizeTags(tags: string[]): string[] {
  const cleaned = tags.map((tag) => tag.trim().toLowerCase()).filter((tag) => tag !== "");
  return [...new Set(cleaned)];
}
