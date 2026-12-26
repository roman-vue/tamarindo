import { ignoreChanges, type OnChange } from "./changes.ts";
import type { Clock } from "./clock.ts";
import { NotFoundError, ValidationError } from "./errors.ts";

// All dates are UTC ISO 8601 strings.
export interface Note {
  id: number;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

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
  /** Non-archived notes, newest first. */
  listActive(): Note[];
  /** Like listActive, keeping only notes whose content contains the text. */
  searchActive(text: string): Note[];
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

  return {
    create(input: CreateNoteInput): Note {
      const timestamp = now();
      const note = repository.insert({
        content: normalizeContent(input.content),
        tags: normalizeTags(input.tags ?? []),
        createdAt: timestamp,
        updatedAt: timestamp,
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

    /** Non-archived notes between two UTC dates. The end is excluded. */
    createdBetween(start: string, end: string): Note[] {
      return repository.listActiveCreatedBetween(start, end);
    },

    update(id: number, input: UpdateNoteInput): Note {
      if (input.content === undefined && input.tags === undefined) {
        throw new ValidationError("Nothing to update");
      }
      const note = getExisting(id);
      const updated: Note = {
        ...note,
        content: input.content === undefined ? note.content : normalizeContent(input.content),
        tags: input.tags === undefined ? note.tags : normalizeTags(input.tags),
        updatedAt: now(),
      };
      repository.save(updated);
      onChange("notes");
      return updated;
    },

    archive(id: number): Note {
      const note = getExisting(id);
      if (note.archivedAt !== null) return note;
      const archived: Note = { ...note, archivedAt: now() };
      repository.save(archived);
      onChange("notes");
      return archived;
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
