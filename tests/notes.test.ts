import { describe, expect, it } from "vitest";
import { NotFoundError, ValidationError } from "../src/core/errors.ts";
import { createNotesService } from "../src/core/notes.ts";
import { createNotesRepository } from "../src/db/notes-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

// The clock only moves when a test moves it, so dates are predictable.
function setup() {
  let time = new Date("2026-12-26T15:00:00.000Z");
  const clock = () => time;
  const database = createTempDatabase();
  return {
    notes: createNotesService(createNotesRepository(database.db), clock),
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    reopen: () => createNotesService(createNotesRepository(database.reopen()), clock),
  };
}

const contents = (notes: { content: string }[]) => notes.map((note) => note.content);

describe("creating notes", () => {
  it("trims the content", () => {
    const { notes } = setup();
    expect(notes.create({ content: "  Buy coffee \n" }).content).toBe("Buy coffee");
  });

  it("rejects blank content and stores nothing", () => {
    const { notes } = setup();
    expect(() => notes.create({ content: " \n\t " })).toThrow(ValidationError);
    expect(notes.list()).toEqual([]);
  });

  it("cleans tags: lowercase, no blanks, no duplicates", () => {
    const { notes } = setup();
    const note = notes.create({ content: "Note", tags: [" Work ", "work", "", "  ", "IDEAS"] });
    expect(note.tags).toEqual(["work", "ideas"]);
  });

  // 20:00 in Bogota is already the next day in UTC. Storing local time would
  // give the 26th here. The first check proves the tests run in Bogota time.
  // Skipped in UTC, where local time and UTC are the same.
  it.skipIf(process.env["TZ"] === "UTC")("stores dates in UTC", () => {
    expect(new Date().getTimezoneOffset()).toBe(300);
    const { notes, setTime } = setup();
    setTime("2026-12-26T20:00:00-05:00");
    expect(notes.create({ content: "Night note" })).toMatchObject({
      createdAt: "2026-12-27T01:00:00.000Z",
      updatedAt: "2026-12-27T01:00:00.000Z",
      archivedAt: null,
    });
  });

  it("keeps notes after closing and reopening the database", () => {
    const { notes, reopen } = setup();
    const note = notes.create({ content: "Persistent", tags: ["work"] });
    expect(reopen().list()).toEqual([note]);
  });
});

describe("listing notes", () => {
  it("returns the newest first and uses the id to break ties", () => {
    const { notes, setTime } = setup();
    notes.create({ content: "middle" });
    notes.create({ content: "middle, created later" });
    setTime("2026-12-26T14:00:00Z");
    notes.create({ content: "oldest" });
    setTime("2026-12-26T16:00:00Z");
    notes.create({ content: "newest" });
    expect(contents(notes.list())).toEqual(["newest", "middle, created later", "middle", "oldest"]);
  });
});

describe("searching notes", () => {
  it("ignores accents and case in both directions", () => {
    const { notes } = setup();
    notes.create({ content: "Reunión con el equipo" });
    notes.create({ content: "Otra reunion" });
    expect(notes.search("reunion")).toHaveLength(2);
    expect(notes.search("REUNIÓN")).toHaveLength(2);
  });

  it('keeps "ñ" different from "n"', () => {
    const { notes } = setup();
    notes.create({ content: "Plan del año" });
    expect(notes.search("ano")).toEqual([]);
    // The "ñ" must be kept, not dropped.
    expect(notes.search("ao")).toEqual([]);
    expect(contents(notes.search("año"))).toEqual(["Plan del año"]);
    expect(contents(notes.search("AÑO"))).toEqual(["Plan del año"]);
  });

  // Some systems, like macOS, may send "ñ" as "n" plus a combining tilde.
  it('treats both Unicode forms of "ñ" as the same letter', () => {
    const { notes } = setup();
    notes.create({ content: "Plan del an\u0303o" });
    expect(notes.search("a\u00f1o")).toHaveLength(1);
    expect(notes.search("ano")).toEqual([]);
  });

  // In SQL, "%" and "_" are wildcards and "'" ends a string.
  it.each([
    ["100%", "Battery at 100%"],
    ["a_b", "Rename a_b"],
    ["' OR 1=1 --", "Try ' OR 1=1 -- here"],
  ])("treats %j as plain text", (query, expected) => {
    const { notes } = setup();
    notes.create({ content: expected });
    notes.create({ content: "Battery at 1000, rename axb" });
    expect(contents(notes.search(query))).toEqual([expected]);
  });

  it("returns every active note when the query is blank", () => {
    const { notes } = setup();
    notes.create({ content: "One" });
    notes.create({ content: "Two" });
    expect(notes.search("  ")).toEqual(notes.list());
  });
});

describe("editing notes", () => {
  it("changes only the given fields and moves updatedAt", () => {
    const { notes, setTime } = setup();
    const note = notes.create({ content: "Draft", tags: ["work"] });
    setTime("2026-12-26T16:00:00Z");

    const edited = notes.update(note.id, { content: " Final " });
    expect(edited).toEqual({ ...note, content: "Final", updatedAt: "2026-12-26T16:00:00.000Z" });

    const retagged = notes.update(note.id, { tags: ["Home"] });
    expect(retagged).toEqual({ ...edited, tags: ["home"] });
    // Read again to prove that the change reached the database.
    expect(notes.list()).toEqual([retagged]);
  });

  it("rejects blank content or an empty change and keeps the note intact", () => {
    const { notes } = setup();
    const note = notes.create({ content: "Original" });
    expect(() => notes.update(note.id, { content: "  " })).toThrow(ValidationError);
    expect(() => notes.update(note.id, {})).toThrow(ValidationError);
    expect(notes.list()).toEqual([note]);
  });

  it("fails when the note does not exist", () => {
    const { notes } = setup();
    expect(() => notes.update(999, { content: "Text" })).toThrow(NotFoundError);
  });
});

describe("archiving notes", () => {
  it("hides the note from the list and the search", () => {
    const { notes } = setup();
    const note = notes.create({ content: "Old idea" });
    notes.create({ content: "Current idea" });
    notes.archive(note.id);
    expect(contents(notes.list())).toEqual(["Current idea"]);
    expect(contents(notes.search("idea"))).toEqual(["Current idea"]);
  });

  // Getting the note back the second time also proves it was not deleted.
  it("keeps the first archive date when archived twice", () => {
    const { notes, setTime } = setup();
    const note = notes.create({ content: "Old idea" });
    setTime("2026-12-26T16:00:00Z");
    notes.archive(note.id);
    setTime("2026-12-26T17:00:00Z");
    expect(notes.archive(note.id)).toEqual({ ...note, archivedAt: "2026-12-26T16:00:00.000Z" });
  });

  it("fails when the note does not exist", () => {
    const { notes } = setup();
    expect(() => notes.archive(999)).toThrow(NotFoundError);
  });
});
