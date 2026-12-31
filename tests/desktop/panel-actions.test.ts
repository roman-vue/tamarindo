import { describe, expect, it, vi } from "vitest";
import { createAiClients } from "../../src/desktop/ai-clients/ai-clients.ts";
import { ApiError, createApiClient } from "../../src/desktop/api-client.ts";
import type { IpcEvent } from "../../src/desktop/ipc.ts";
import { handleActions } from "../../src/desktop/ipc.ts";
import { messagesFor } from "../../src/desktop/messages.ts";
import {
  createPanelActions,
  describePanelError,
  explainPanelError,
} from "../../src/desktop/panel-actions.ts";
import { suggestEnd } from "../../src/desktop/panel-data.ts";
import { startTestServer } from "../helpers/test-server.ts";

const TIME_ZONE = "America/Bogota";
const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const PAGE = "tamarindo://app/panel.html";
const messages = messagesFor("en");

/** The real actions against a real server. Only the windows are missing. */
async function setup({ unansweredSessionId = null as number | null } = {}) {
  let now = new Date("2026-12-21T15:00:00.000Z");
  const server = await startTestServer({ clock: () => now });
  const fit = vi.fn();
  const setWide = vi.fn();
  const close = vi.fn();
  const saveCsv = vi.fn(async (_name: string, _text: string) => true);
  const handlers = new Map<string, (event: IpcEvent, input?: unknown) => Promise<any>>();
  const api = createApiClient(server.port, server.token);
  const copyText = vi.fn();
  const playSound = vi.fn();
  const openLink = vi.fn(async (_url: string) => {});
  let language = "en";
  // Without a PATH and with an empty home, it finds no program of this computer.
  const ai = createAiClients({
    name: "tamarindo",
    url: `http://127.0.0.1:${server.port}/mcp`,
    tokenFile: async () => (await api.mcpAccess()).tokenFile,
    env: {},
    home: server.dataDir,
    cwd: server.dataDir,
  });
  const connect = (sessionId: number | null) =>
    handleActions({
      ipc: { handle: (channel, listener) => void handlers.set(channel, listener as never) },
      page: { url: PAGE, contentsId: () => 1 },
      actions: createPanelActions({
        api,
        ai,
        copyText,
        locale: () => language,
        messages: () => messagesFor(language),
        timeZone: TIME_ZONE,
        unansweredSessionId: sessionId,
        dataFolder: "/data",
        version: "1.2.3",
        openLink,
        saveCsv,
        playSound,
        fit,
        setWide,
        close,
        now: () => now,
      }),
      describe: (channel, error) =>
        describePanelError(channel, error, { messages, locale: "en", timeZone: TIME_ZONE }) ??
        "unexpected",
    });
  connect(unansweredSessionId);

  const frame = { url: PAGE };
  const event: IpcEvent = { sender: { id: 1, mainFrame: frame }, senderFrame: frame };
  const call = (name: string, input?: unknown) => handlers.get(`panel:${name}`)!(event, input);
  return {
    server,
    call,
    fit,
    close,
    saveCsv,
    copyText,
    openLink,
    playSound,
    useLanguage: (next: string) => {
      language = next;
    },
    setTime: (iso: string) => {
      now = new Date(iso);
    },
    /** What the app does when it starts again with an open session. */
    restart: connect,
    load: async () => (await call("load")).data,
    /** The notes of the full view. */
    findNotes: async (status: string, text = "") =>
      (await call("list-notes", { status, text, limit: 50 })).data.notes,
    setLocalTime: (time: string) => {
      now = new Date(`2026-12-21T${time}-05:00`);
    },
  };
}

const failed = (error: keyof typeof messages.errors) => ({
  ok: false,
  error: messages.errors[error],
});
const DONE = { ok: true, data: null };

describe("settings", () => {
  it("changes the texts and the CSV without a new start, but not what the user wrote", async () => {
    const { call, load, saveCsv, useLanguage } = await setup();
    await call("add-task", "Settings");
    await call("mark-task-done", 1);
    const exported = async () => {
      await call("export-history", { kind: "this-week" });
      return saveCsv.mock.lastCall![1];
    };
    expect(await load()).toMatchObject({ language: "automatic", version: "1.2.3", locale: "en" });
    expect(await exported()).toMatch(/Date,Type,Detail[^]*,Task,Settings,/);

    expect(await call("choose-language", "es")).toEqual(DONE);
    useLanguage("es");
    const data = await load();
    expect(data).toMatchObject({ language: "es", locale: "es" });
    expect(data.texts.settingsTitle).toBe("Ajustes");
    expect(await exported()).toMatch(/Fecha;Tipo;Detalle[^]*;Tarea;Settings;/);
  });

  it("has the sound on, turns it off in silence and plays it when it is on again", async () => {
    const { call, load, playSound } = await setup();
    expect((await load()).sound).toBe(true);
    expect(await call("choose-sound", false)).toEqual(DONE);
    expect((await load()).sound).toBe(false);
    expect(playSound).not.toHaveBeenCalled();
    expect(await call("choose-sound", true)).toEqual(DONE);
    expect((await load()).sound).toBe(true);
    expect(playSound).toHaveBeenCalledOnce();
  });

  it("does not save another language", async () => {
    const { call, load } = await setup();
    for (const wrong of ["fr", "", null, undefined]) {
      expect((await call("choose-language", wrong)).ok).toBe(false);
    }
    expect((await load()).language).toBe("automatic");
  });

  it("opens only the repository, and never an address from the page", async () => {
    const { call, openLink } = await setup();
    expect(await call("open-github")).toEqual(DONE);
    expect(openLink.mock.calls).toEqual([["https://github.com/roman-vue/tamarindo"]]);
    for (const url of ["https://example.com", "file:///etc/passwd", { url: "x" }]) {
      expect((await call("open-github", url)).ok).toBe(false);
    }
    expect(openLink).toHaveBeenCalledTimes(1);
  });
});

describe("notes", () => {
  it("searches in all of them, and archives one", async () => {
    const { call, findNotes } = await setup();
    for (let i = 1; i <= 7; i++) await call("create-note", `Note ${i}`);
    expect(await findNotes("pending")).toHaveLength(7);
    expect(await findNotes("pending", "NOTE 1")).toMatchObject([{ id: 1, content: "Note 1" }]);
    expect(await call("archive-note", 1)).toEqual(DONE);
    expect(await findNotes("pending", "NOTE 1")).toEqual([]);
  });

  it("sends only the notes to draw, and counts all of them", async () => {
    const { call } = await setup();
    for (let i = 1; i <= 7; i++) await call("create-note", `Note ${i}`);
    const list = async (input: object) => {
      const base = { status: "pending", text: "note", limit: 3 };
      const { notes, total } = (await call("list-notes", { ...base, ...input })).data;
      return [notes.map(({ id }: { id: number }) => id), total];
    };
    expect(await list({})).toEqual([[7, 6, 5], 7]);
    expect(await list({ limit: 7 })).toEqual([[7, 6, 5, 4, 3, 2, 1], 7]);
    // The one that was being edited is there, even if it is further down. In whole
    // pages, because the button says how many are drawn.
    expect(await list({ include: 3 })).toEqual([[7, 6, 5, 4, 3, 2], 7]);
    expect(await list({ include: 6 })).toEqual([[7, 6, 5], 7]);
    expect(await list({ include: 99 })).toEqual([[7, 6, 5], 7]);
    expect((await call("list-notes", { status: "pending", text: "", limit: 0 })).ok).toBe(false);
  });

  it("goes back to pending", async () => {
    const { call, findNotes } = await setup();
    await call("create-note", "Call");
    expect(await call("mark-note-done", 1)).toEqual(DONE);
    expect(await findNotes("pending")).toEqual([]);
    expect(await call("mark-note-pending", 1)).toEqual(DONE);
    expect(await findNotes("pending")).toMatchObject([{ id: 1, content: "Call" }]);
  });

  it("lists every note by status, with the date of that status", async () => {
    const { call, setLocalTime } = await setup();
    const list = async (status: string, text = "") =>
      (await call("list-notes", { status, text, limit: 50 })).data.notes;
    for (let i = 1; i <= 7; i++) await call("create-note", `Note ${i}`);
    expect(await list("pending")).toHaveLength(7);

    setLocalTime("11:00");
    await call("mark-note-done", 1);
    setLocalTime("12:00");
    await call("archive-note", 1);
    await call("mark-note-done", 2);
    const at = (date: string, id: number) => [{ id, content: `Note ${id}`, tags: [], date }];
    expect(await list("done", "NOTE")).toEqual(at("2026-12-21T17:00:00.000Z", 2));
    expect(await list("archived")).toEqual(at("2026-12-21T17:00:00.000Z", 1));
    expect(await call("restore-note", 1)).toEqual(DONE);
    expect(await list("done")).toHaveLength(2);
    expect((await list("done")).at(-1).date).toBe("2026-12-21T16:00:00.000Z");
  });

  it("edits the text and explains what cannot be edited", async () => {
    const { call, findNotes } = await setup();
    await call("create-note", "Draft");
    expect(await call("update-note", { id: 1, content: "Final" })).toEqual(DONE);
    expect(await findNotes("pending")).toMatchObject([{ id: 1, content: "Final" }]);
    expect(await call("update-note", { id: 1, content: " " })).toEqual(failed("invalidNote"));
    await call("archive-note", 1);
    expect(await call("update-note", { id: 1, content: "Late" })).toEqual(failed("noteArchived"));
    expect(await call("mark-note-done", 1)).toEqual(failed("noteArchived"));
  });

  it("keeps the draft until the note is saved", async () => {
    const { call, load } = await setup();
    await call("save-draft", "Half an id");
    expect((await load()).draft).toBe("Half an id");
    expect(await call("create-note", " ")).toEqual(failed("invalidNote"));
    expect((await load()).draft).toBe("Half an id");
    await call("create-note", "Half an idea");
    expect((await load()).draft).toBe("");
  });

  // The window is destroyed when the panel closes: only the main process remembers.
  it("keeps the text of a note that is being edited until it is saved or cancelled", async () => {
    const { call, load } = await setup();
    await call("create-note", "Original");
    expect((await load()).editDraft).toBeNull();
    const editDraft = { id: 1, status: "pending", content: "Half an ed" };
    expect(await call("save-edit-draft", editDraft)).toEqual(DONE);
    expect((await load()).editDraft).toEqual(editDraft);

    expect(await call("update-note", { id: 1, content: " " })).toEqual(failed("invalidNote"));
    expect((await load()).editDraft).toEqual(editDraft);
    await call("update-note", { id: 1, content: "Half an edit" });
    expect((await load()).editDraft).toBeNull();

    await call("save-edit-draft", editDraft);
    await call("save-edit-draft", null);
    expect((await load()).editDraft).toBeNull();
    // The quick note has its own draft.
    expect((await load()).draft).toBe("");
  });

  it("keeps HTML as plain text", async () => {
    const { call, findNotes } = await setup();
    const html = "<img src=x onerror=alert(1)>";
    await call("create-note", html);
    expect(await findNotes("pending", "<img")).toMatchObject([{ id: 1, content: html }]);
    await call("add-task", html);
    expect((await call("load-tasks", [])).data.tasks).toMatchObject([{ content: html }]);
  });
});

describe("tasks", () => {
  async function setupTasks(count: number) {
    const context = await setup();
    for (let i = 1; i <= count; i++) await context.call("add-task", `Task ${i}`);
    /** What the panel shows. A done one has an "x". */
    const show = async (touched: number[] = []) => {
      const { tasks, pending } = (await context.call("load-tasks", touched)).data;
      const lines = tasks.map(
        ({ content, doneAt }: { content: string; doneAt: string | null }) =>
          `${content}${doneAt ? " x" : ""}`,
      );
      return { lines, pending };
    };
    return { ...context, show };
  }

  it("shows only the last 5, and how many wait", async () => {
    const { show, call } = await setupTasks(7);
    expect(await show()).toEqual({
      lines: ["Task 7", "Task 6", "Task 5", "Task 4", "Task 3"],
      pending: 7,
    });
    expect((await call("list-tasks", "pending")).data).toHaveLength(7);
  });

  it("keeps a task that was just done in its place, until the panel closes", async () => {
    const { show, call } = await setupTasks(6);
    expect(await call("mark-task-done", 5)).toEqual(DONE);
    // The next one takes its place, but nothing else moves.
    expect(await show([5])).toEqual({
      lines: ["Task 6", "Task 5 x", "Task 4", "Task 3", "Task 2", "Task 1"],
      pending: 5,
    });
    // A panel that opens again has touched nothing.
    expect((await show()).lines).toEqual(["Task 6", "Task 4", "Task 3", "Task 2", "Task 1"]);

    expect(await call("mark-task-pending", 5)).toEqual(DONE);
    expect((await show([5])).lines).toEqual([
      "Task 6",
      "Task 5",
      "Task 4",
      "Task 3",
      "Task 2",
    ]);
  });

  it("does not hide a task that was brought back, even an old one", async () => {
    const { show } = await setupTasks(7);
    expect((await show([1])).lines).toEqual([
      "Task 7",
      "Task 6",
      "Task 5",
      "Task 4",
      "Task 3",
      "Task 1",
    ]);
  });

  it("adds, edits and deletes, and explains what is wrong", async () => {
    const { show, call } = await setupTasks(1);
    expect(await call("add-task", " ")).toEqual(failed("invalidTask"));
    expect(await call("edit-task", { id: 1, content: " " })).toEqual(failed("invalidTask"));
    expect(await call("edit-task", { id: 1, content: "Changed" })).toEqual(DONE);
    expect((await show()).lines).toEqual(["Changed"]);
    expect(await call("delete-task", 1)).toEqual(DONE);
    expect((await show()).lines).toEqual([]);
    for (const name of ["delete-task", "mark-task-done", "mark-task-pending"]) {
      expect(await call(name, 1)).toEqual(failed("taskMissing"));
    }
    expect(await call("edit-task", { id: 1, content: "Late" })).toEqual(failed("taskMissing"));
  });
});

describe("pomodoro", () => {
  it("starts, finishes and cancels", async () => {
    const { call, load } = await setup();
    const input = { plannedMinutes: 10 };
    expect(await call("start-pomodoro", input)).toEqual(DONE);
    expect((await load()).pomodoro).toMatchObject({ routine: "free", remainingSeconds: 600 });
    expect(await call("start-pomodoro", input)).toEqual(failed("pomodoroActive"));
    expect(await call("finish-pomodoro")).toEqual(DONE);
    expect(await call("finish-pomodoro")).toEqual(failed("notActive"));
    await call("start-pomodoro", input);
    expect(await call("cancel-pomodoro")).toEqual(DONE);
    expect((await load()).pomodoro).toBeNull();
  });

  it.each([
    { plannedMinutes: 0 },
    { plannedMinutes: 181 },
    {},
    { plannedMinutes: 25, extra: true },
    // The panel adds tasks on their own.
    { plannedMinutes: 25, task: "Focus" },
  ])("explains the invalid input %j", async (input) => {
    const { call } = await setup();
    expect(await call("start-pomodoro", input)).toEqual(failed("invalidPomodoro"));
  });
});

describe("routines", () => {
  const READ = {
    name: "Leer",
    focusMinutes: 30,
    shortBreakMinutes: 5,
    longBreakMinutes: 0,
    rounds: 2,
  };

  it("runs one, step by step", async () => {
    const { call, load } = await setup();
    const input = { routine: "Programar" };
    expect(await call("start-pomodoro", input)).toEqual(DONE);
    expect(await call("start-pomodoro", input)).toEqual(failed("pomodoroActive"));
    expect((await load()).routine).toMatchObject({ round: 1, step: "focus" });
    const focus = { round: 1, step: "focus", waiting: false };
    expect(await call("next-step", focus)).toEqual(DONE);
    expect(await call("next-step", focus)).toEqual(failed("stepChanged"));
    expect(await call("skip-break", { ...focus, step: "short_break" })).toEqual(DONE);
    expect(await load()).toMatchObject({ routine: { round: 2 }, pomodoro: { routine: "Programar" } });
    expect(await call("cancel-pomodoro")).toEqual(DONE);
    expect((await load()).routine).toBeNull();
    expect(await call("next-step", focus)).toEqual(failed("notActive"));
  });

  it("offers the last one with one click, or the first if that one is gone", async () => {
    const { call, load } = await setup();
    const main = async () => (await load()).mainRoutine?.name ?? null;
    const offered = [await main()];
    await call("start-pomodoro", { routine: "Estudiar" });
    await call("cancel-pomodoro");
    offered.push(await main());
    await call("delete-routine", 2);
    offered.push(await main());
    await call("delete-routine", 1);
    await call("delete-routine", 3);
    offered.push(await main());
    expect(offered).toEqual(["Programar", "Estudiar", "Programar", null]);
  });

  it("creates, edits and deletes, and explains what is wrong", async () => {
    const { call, load } = await setup();
    expect(await call("create-routine", READ)).toEqual(DONE);
    expect(await call("create-routine", READ)).toEqual(failed("routineExists"));
    expect(await call("create-routine", { ...READ, rounds: 13 })).toEqual(failed("invalidRoutine"));
    expect(await call("update-routine", { id: 4, ...READ, rounds: 3 })).toEqual(DONE);
    expect(await call("delete-routine", 1)).toEqual(DONE);
    expect(await call("delete-routine", 1)).toEqual(failed("routineMissing"));
    expect(await call("start-pomodoro", { routine: "Programar" })).toEqual(
      failed("routineMissing"),
    );
    expect((await load()).routines.at(-1)).toEqual({ id: 4, ...READ, rounds: 3 });
  });
});

describe("first run and settings", () => {
  it("asks once: a no is remembered", async () => {
    const { call, load } = await setup();
    expect(await load()).toMatchObject({ view: "welcome", workday: { enabled: false } });
    expect(await call("decline-workday")).toEqual(DONE);
    const { view, workday } = await load();
    expect(view).not.toBe("welcome");
    expect(workday.weekOvertime).toBeNull();
  });

  it("offers to connect an AI once, after the question about the workday", async () => {
    const { call, load } = await setup();
    expect((await load()).view).toBe("welcome");
    await call("decline-workday");
    expect((await load()).view).toBe("invite");
    expect(await call("close-ai-invitation")).toEqual(DONE);
    expect((await load()).view).toBe("main");
  });

  it("asks about an open workday and the old history before offering an AI", async () => {
    const { call, load, restart, setTime } = await setup();
    await call("enable-workday", [MONDAY]);
    await call("add-task", "Old");
    await call("mark-task-done", 1);
    await call("start-work", null);
    setTime("2027-06-30T15:00:00.000Z");
    restart((await load()).workday.session.id);
    expect((await load()).view).toBe("finish");
    await call("finish-work-at", "2026-12-21T22:00:00.000Z");
    expect((await load()).view).toBe("retention");
    await call("postpone-retention");
    expect((await load()).view).toBe("invite");
  });

  it("can turn tracking on later, change the schedule and turn it off", async () => {
    const { call, load } = await setup();
    await call("decline-workday");
    expect(await call("enable-workday", [])).toEqual(failed("invalidSchedule"));
    expect(await call("enable-workday", [MONDAY])).toEqual(DONE);
    const later = { ...MONDAY, endTime: "18:00" };
    expect(await call("save-schedule", [later])).toEqual(DONE);
    expect((await load()).workday).toMatchObject({ enabled: true, schedule: [later] });

    await call("start-work", null);
    expect(await call("disable-workday")).toEqual(failed("finishWorkFirst"));
    await call("finish-work-at", "2026-12-21T15:00:00.000Z");
  });

  it("explains a day without hours", async () => {
    const { call } = await setup();
    const empty = { weekday: 1, startTime: "", endTime: "" };
    expect(await call("enable-workday", [empty])).toEqual(failed("invalidSchedule"));
  });
});

describe("workday", () => {
  async function setupEnabled() {
    const context = await setup();
    await context.call("enable-workday", [MONDAY]);
    await context.call("close-ai-invitation");
    return context;
  }

  it("starts at once inside the schedule", async () => {
    const { call, load } = await setupEnabled();
    expect(await call("start-work", null)).toEqual({ ok: true, data: "started" });
    expect((await load()).workday.session.kind).toBe("normal");
    expect(await call("start-work", null)).toEqual(failed("workActive"));
  });

  it.each(["update", "normal"])("asks outside the schedule and accepts %s", async (kind) => {
    const { call, load, setLocalTime } = await setupEnabled();
    setLocalTime("20:00");
    expect(await call("start-work", null)).toEqual({ ok: true, data: "ask" });
    expect((await load()).workday.session).toBeNull();
    expect(await call("start-work", kind)).toEqual({ ok: true, data: "started" });
    expect((await load()).workday.session.kind).toBe(kind);
  });

  // The "back at night" case of the design.
  it("adds up the overtime of the week", async () => {
    const { call, load, setLocalTime } = await setupEnabled();
    setLocalTime("07:30");
    await call("start-work", null);
    setLocalTime("18:00");
    await call("finish-work");
    setLocalTime("20:00");
    await call("start-work", "update");
    setLocalTime("22:00");
    await call("finish-work");
    expect((await load()).workday.weekOvertime).toEqual({
      totalMs: 3 * 3_600_000,
      updateMs: 2 * 3_600_000,
    });
  });

  it("asks when a session was already open at the start of the app", async () => {
    const { call, load, setLocalTime, restart } = await setupEnabled();
    await call("start-work", null);
    expect((await load()).view).toBe("main");
    const sessionId = (await load()).workday.session.id;

    setLocalTime("21:00");
    restart(sessionId);
    // 17:00 in Bogota: the end of the schedule.
    const suggestedEnd = "2026-12-21T22:00:00.000Z";
    expect(await load()).toMatchObject({ view: "finish", suggestedEnd });
    expect(await call("finish-work-at", "2026-12-22T09:00:00.000Z")).toEqual(
      failed("invalidEnd"),
    );
    expect((await load()).view).toBe("finish");
    expect(await call("finish-work-at", suggestedEnd)).toEqual(DONE);
    expect(await load()).toMatchObject({
      view: "main",
      workday: { session: null, weekOvertime: { totalMs: 0 } },
    });
  });

  it("does not ask again after saying that the work goes on", async () => {
    const { call, load, restart } = await setupEnabled();
    await call("start-work", null);
    restart((await load()).workday.session.id);
    expect(await call("keep-working")).toEqual(DONE);
    expect(await load()).toMatchObject({ view: "main", workday: { session: { kind: "normal" } } });
  });
});

describe("history", () => {
  /** Monday: 07:30-18:00, and an update from 20:00 to 22:00. */
  async function setupWork() {
    const context = await setup();
    const { call, setLocalTime } = context;
    await call("enable-workday", [MONDAY]);
    for (const [start, end, kind] of [
      ["07:30", "18:00", "normal"],
      ["20:00", "22:00", "update"],
    ]) {
      setLocalTime(start!);
      await call("start-work", kind);
      setLocalTime(end!);
      await call("finish-work");
    }
    return context;
  }

  it("shows a week, and only corrects while tracking is on", async () => {
    const { call } = await setupWork();
    const { data } = await call("load-history", null);
    expect(data).toMatchObject({ canCorrect: true, week: { from: "2026-12-21" } });
    await call("disable-workday");
    expect((await call("load-history", "2026-12-21")).data).toEqual({ ...data, canCorrect: false });
  });

  it("corrects, deletes, and says what is wrong", async () => {
    const { call } = await setupWork();
    const correct = (endedAt: string) => call("correct-session", { id: 1, endedAt });
    expect(await correct("2026-12-21T22:00:00.000Z")).toEqual(DONE);
    // 20:30 in Bogota. The message has the other session, in local time.
    const overlap = await correct("2026-12-22T01:30:00.000Z");
    expect(overlap.error).toMatch(/^It overlaps another workday: Dec 21, 8:00\sPM–10:00\sPM\.$/);
    expect(await correct("2026-12-21T12:00:00.000Z")).toEqual(failed("invalidSession"));
    expect(await correct("")).toEqual(failed("invalidSession"));
    expect(await call("delete-session", 1)).toEqual(DONE);
    expect(await call("delete-session", 1)).toEqual(failed("sessionMissing"));
  });

  it.each([
    [{ kind: "this-week" }, "tamarindo-2026-12-21-2026-12-27.csv"],
    [{ kind: "dates", from: "2026-12-01", to: "2026-12-21" }, "tamarindo-2026-12-01-2026-12-21.csv"],
  ])("exports %j", async (range, name) => {
    const { call, saveCsv } = await setupWork();
    expect(await call("export-history", range)).toEqual({ ok: true, data: "saved" });
    expect(saveCsv).toHaveBeenCalledWith(name, expect.stringContaining("Update,,2026-12-21 20:00"));
  });

  it("exports the last week from the next one, also on its Sunday night", async () => {
    const { call, saveCsv, setTime } = await setupWork();
    // Sunday, January 3, at 23:00 in Bogota. In UTC it is already Monday.
    setTime("2027-01-04T04:00:00.000Z");
    expect((await call("export-history", { kind: "last-week" })).data).toBe("saved");
    expect(saveCsv.mock.calls[0]![0]).toBe("tamarindo-2026-12-21-2026-12-27.csv");
  });

  it("does not ask for a file when there is nothing, and knows when the user cancels", async () => {
    const { call, saveCsv } = await setupWork();
    expect((await call("export-history", { kind: "last-week" })).data).toBe("empty");
    expect(saveCsv).not.toHaveBeenCalled();
    saveCsv.mockResolvedValueOnce(false);
    expect((await call("export-history", { kind: "this-week" })).data).toBe("cancelled");
    const reversed = { kind: "dates", from: "2026-12-22", to: "2026-12-21" };
    expect(await call("export-history", reversed)).toEqual(failed("invalidDates"));
    const noDates = { kind: "dates", from: "", to: "" };
    expect(await call("export-history", noDates)).toEqual(failed("invalidDates"));
  });
});

describe("retention", () => {
  async function setupOld() {
    const context = await setup();
    await context.call("decline-workday");
    await context.call("close-ai-invitation");
    await context.call("start-pomodoro", { plannedMinutes: 25 });
    await context.call("finish-pomodoro");
    await context.call("add-task", "Old");
    await context.call("mark-task-done", 1);
    context.setTime("2027-06-30T15:00:00.000Z");
    return context;
  }

  it("asks, can export exactly that first, and deletes after the yes", async () => {
    const { call, load, saveCsv } = await setupOld();
    const { view, retention, dataFolder } = await load();
    expect([view, dataFolder]).toEqual(["retention", "/data"]);
    const { from, ...seen } = retention.waiting;
    expect([from, seen]).toEqual([
      "2026-12-21",
      { before: "2027-05-03", sessions: 0, pomodoros: 1, cancelled: 0, tasks: 1 },
    ]);
    expect((await call("export-history", { kind: "expiring", weeks: 8 })).data).toBe("saved");
    expect(saveCsv.mock.calls[0]).toEqual([
      "tamarindo-2026-12-21-2027-05-02.csv",
      expect.stringContaining("Old"),
    ]);
    expect((await load()).retention.waiting).not.toBeNull();

    expect(await call("choose-retention", { weeks: 8, seen: { ...seen, pomodoros: 9 } })).toEqual(
      failed("retentionChanged"),
    );
    expect(await call("choose-retention", { weeks: 8, seen })).toEqual(DONE);
    expect(await load()).toMatchObject({ view: "main", retention: { waiting: null } });
  });

  it("a not now deletes nothing and leaves the question for another day", async () => {
    const { call, load, setTime } = await setupOld();
    expect(await call("postpone-retention")).toEqual(DONE);
    expect(await load()).toMatchObject({ view: "main", retention: { waiting: { pomodoros: 1 } } });
    setTime("2027-07-01T15:00:00.000Z");
    expect((await load()).view).toBe("retention");
  });

  it("does not take a shorter time without the yes", async () => {
    const { call, load } = await setupOld();
    expect((await call("preview-retention", 4)).data).toMatchObject({ pomodoros: 1 });
    expect((await call("preview-retention", null)).data).toBeNull();
    expect(await call("choose-retention", { weeks: 4 })).toEqual(failed("retentionChanged"));
    expect((await load()).retention.weeks).toBe(8);
    expect((await call("choose-retention", { weeks: 5 })).ok).toBe(false);
  });
});

describe("suggested end", () => {
  const session = {
    id: 1,
    kind: "normal" as const,
    startedAt: "2026-12-21T13:00:00.000Z",
    endedAt: null,
    editedAt: null,
  };
  const suggest = (startedAt: string, now: string) =>
    suggestEnd({ ...session, startedAt }, [MONDAY], TIME_ZONE, new Date(now));

  it("is the end of the schedule of that day", () => {
    expect(suggest("2026-12-21T13:00:00Z", "2026-12-22T14:00:00Z")).toBe(
      "2026-12-21T22:00:00.000Z",
    );
  });

  it.each([
    ["that end is still in the future", "2026-12-21T13:00:00Z", "2026-12-21T14:00:00Z"],
    ["it started after the schedule", "2026-12-21T23:00:00Z", "2026-12-22T14:00:00Z"],
    ["it is a day without schedule", "2026-12-20T13:00:00Z", "2026-12-21T14:00:00Z"],
  ])("is empty when %s", (_reason, startedAt, now) => {
    expect(suggest(startedAt, now)).toBeNull();
  });
});

describe("privacy", () => {
  it("never gives the token to the page", async () => {
    const { server, call } = await setup();
    await call("create-note", "Hello");
    const answers = JSON.stringify([
      await call("load"),
      await call("list-notes", { status: "pending", text: "", limit: 50 }),
      await call("load-tasks", []),
      await call("create-note", ""),
    ]);
    expect(answers).not.toContain(server.token);
    expect(answers).not.toContain(server.mcpToken);
  });

  it("leaves the search and the token out of the errors", async () => {
    const server = await startTestServer();
    const api = createApiClient(server.port, "wrong-token");
    const error = await api.findNotes("pending", "my-private-text").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("GET /notes answered 401 UNAUTHORIZED");
  });

  it("does not hide an unexpected error from the log", () => {
    expect(explainPanelError("panel:load", new Error("disk full"))).toBeNull();
    expect(explainPanelError("panel:load", new ApiError("GET /state", 500, "INTERNAL"))).toBeNull();
  });
});

it.each([0, -1, 1.5, 10_001, "300", null])("does not fit a height of %j", async (height) => {
  const { call, fit } = await setup();
  expect((await call("fit", height)).ok).toBe(false);
  expect(fit).not.toHaveBeenCalled();
});

describe("AI connections", () => {
  it("copies only its own steps, without the token", async () => {
    const { call, copyText, server } = await setup();
    const { data } = await call("ai-steps", "codex");
    expect(await call("copy-ai-step", { client: "codex", step: 0 })).toEqual(DONE);
    expect(copyText.mock.calls).toEqual([[data[0].code]]);
    expect(data[0].code).toContain(server.dataDir);
    expect(data[0].code).not.toContain(server.mcpToken);
    for (const input of [{ client: "codex", step: 9 }, { client: "x", step: 0 }, "text"]) {
      expect((await call("copy-ai-step", input)).ok).toBe(false);
    }
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("explains why it cannot connect", async () => {
    const { call } = await setup();
    expect(await call("plan-ai", { client: "claude-code", action: "connect" })).toEqual(failed("aiNotReady"));
    expect(await call("confirm-ai", 1)).toEqual(failed("aiChanged"));
  });

  it("changes the token without showing it", async () => {
    const { call, server, load } = await setup();
    expect(await call("change-ai-token")).toEqual(DONE);
    const response = await server.send("POST", "/mcp", {
      headers: { authorization: `Bearer ${server.mcpToken}` },
    });
    expect(response.status).toBe(401);
    expect(JSON.stringify(await load())).not.toContain("mcp-token");
  });
});
