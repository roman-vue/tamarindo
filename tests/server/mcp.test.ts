import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { connectMcp } from "../helpers/mcp-client.ts";
import { startTestServer, type TestServer } from "../helpers/test-server.ts";

const SECRET = "my-private-text";
const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const RANGE = { from: "2026-12-21", to: "2026-12-21" };
const LIST_TOOLS = { jsonrpc: "2.0", id: 1, method: "tools/list" };
const ALWAYS_LISTED = [
  "create_note",
  "search_notes",
  "start_pomodoro",
  "finish_pomodoro",
  "current_state",
  "day_summary",
];

const enableTracking = ({ send }: TestServer) =>
  send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });

// Raw requests to /mcp, for what the SDK client would never send.
const mcpHeaders = ({ mcpToken }: TestServer) => ({
  authorization: `Bearer ${mcpToken}`,
  accept: "application/json, text/event-stream",
});

// Claude Code uses the modern protocol. Older clients still use the legacy one.
describe.each(["modern", "legacy"] as const)("with the %s protocol", (era) => {
  it("creates and finds notes, and runs a pomodoro", async () => {
    const server = await startTestServer();
    const mcp = await connectMcp(server, era);
    expect(mcp.client.getProtocolEra()).toBe(era);

    const note = await mcp.call("create_note", { content: " Buy café ", tags: ["Home"] });
    expect(note).toMatchObject({ id: 1, content: "Buy café", tags: ["home"] });
    expect(await mcp.call("search_notes", { query: "CAFE" })).toEqual({
      totalNotes: 1,
      notes: [note],
    });

    await mcp.call("start_pomodoro", { task: "Focus", plannedMinutes: 50 });
    expect(await mcp.call("current_state")).toMatchObject({
      mood: "calm",
      pomodoro: { routine: "free", remainingSeconds: 3000 },
    });
    expect(await mcp.call("finish_pomodoro")).toMatchObject({ status: "finished" });
    expect(await mcp.call("current_state")).toMatchObject({ mood: "happy", pomodoro: null });

    await mcp.call("start_pomodoro", { routine: "programar" });
    expect(await mcp.call("current_state")).toMatchObject({
      pomodoro: { routine: "Programar", plannedMinutes: 25 },
      routine: { name: "Programar", round: 1, rounds: 4, step: "focus", waiting: false },
    });
    expect(await mcp.call("finish_pomodoro")).toMatchObject({ status: "finished" });
    // The break waits for the user: the AI cannot start it, or finish it.
    expect(await mcp.call("current_state")).toMatchObject({
      pomodoro: null,
      routine: { round: 1, step: "short_break", waiting: true },
    });
    await expect(mcp.call("finish_pomodoro")).rejects.toThrow("There is no active pomodoro");

    // The API sees the same data.
    expect((await server.send("GET", "/notes")).body.data).toEqual([note]);
  });

  it("lists and runs overtime_report only while tracking is on", async () => {
    const server = await startTestServer();
    const mcp = await connectMcp(server, era);
    const report = () => mcp.client.callTool({ name: "overtime_report", arguments: RANGE });

    expect(await mcp.toolNames()).toEqual(ALWAYS_LISTED);
    await expect(report()).rejects.toThrow("Tool overtime_report not found");

    await enableTracking(server);
    expect(await mcp.toolNames()).toEqual([...ALWAYS_LISTED, "overtime_report"]);
    expect(await mcp.call("overtime_report", RANGE)).toEqual({
      ...RANGE,
      days: [],
      total: { normalMs: 0, updateMs: 0 },
    });

    await server.send("POST", "/settings/workday/disable");
    expect(await mcp.toolNames()).toEqual(ALWAYS_LISTED);
    await expect(report()).rejects.toThrow("Tool overtime_report not found");
  });
});

describe("tools", () => {
  it("have a short description, and describe every field", async () => {
    const server = await startTestServer();
    await enableTracking(server);
    const { client } = await connectMcp(server);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(7);
    for (const { name, description, inputSchema } of tools) {
      expect([name, description?.length]).toEqual([name, expect.any(Number)]);
      expect(description!.length).toBeLessThan(250);
      expect(inputSchema["additionalProperties"]).toBe(false);
      for (const [field, schema] of Object.entries(inputSchema.properties ?? {})) {
        expect([name, field, schema]).toEqual([
          name,
          field,
          expect.objectContaining({ description: expect.any(String) }),
        ]);
      }
    }
  });

  it.each([
    ["create_note", {}],
    ["create_note", { content: "Note", tags: "home" }],
    // Notes cannot be edited or archived through the fields of another tool.
    ["create_note", { content: "Note", id: 1 }],
    ["create_note", { content: "Note", archivedAt: "2026-12-21T15:00:00.000Z" }],
    ["create_note", { content: "Note", doneAt: "2026-12-21T15:00:00.000Z" }],
    ["create_note", { content: "   " }],
    ["search_notes", {}],
    ["search_notes", { query: 5 }],
    ["start_pomodoro", { task: "" }],
    ["start_pomodoro", { task: "Focus", plannedMinutes: 181 }],
    ["start_pomodoro", { task: "Focus", plannedMinutes: "25" }],
    ["start_pomodoro", { task: "Focus", routine: "Programar", plannedMinutes: 25 }],
    ["start_pomodoro", { task: "Focus", routine: "Missing" }],
    ["finish_pomodoro", { id: 1 }],
    ["current_state", { mood: "happy" }],
    ["day_summary", { date: "2026-02-30" }],
    ["overtime_report", { from: "2026-12-21" }],
    ["overtime_report", { from: "2026-12-22", to: "2026-12-21" }],
  ])("%s rejects %j and changes nothing", async (name, input) => {
    const server = await startTestServer();
    await enableTracking(server);
    const { client } = await connectMcp(server);
    const result = await client.callTool({ name, arguments: input });
    expect(result.isError).toBe(true);
    expect((await server.send("GET", "/notes")).body.data).toEqual([]);
    expect((await server.send("GET", "/tasks")).body.data).toEqual([]);
    expect((await server.send("GET", "/state")).body.data.pomodoro).toBeNull();
  });

  it("shows the AI which notes are done, but only the user can change that", async () => {
    const server = await startTestServer();
    const { call } = await connectMcp(server);
    await call("create_note", { content: "Pending note" });
    await call("create_note", { content: "Done note" });
    await call("create_note", { content: "Archived note" });
    await server.send("POST", "/notes/2/done");
    await server.send("POST", "/notes/3/archive");
    const before = (await server.send("GET", "/notes")).body.data;
    expect((await call("search_notes", { query: "note" })).notes).toMatchObject([
      { content: "Done note", doneAt: "2026-12-21T15:00:00.000Z" },
      { content: "Pending note", doneAt: null },
    ]);

    for (const name of ["update_note", "archive_note", "restore_note", "mark_note_done"]) {
      await expect(call(name, { id: 1, content: "Changed" })).rejects.toThrow("not found");
    }
    expect((await server.send("GET", "/notes")).body.data).toEqual(before);
  });

  it("explain a broken rule, with the message of the service", async () => {
    const { client, call } = await connectMcp(await startTestServer());
    expect(await client.callTool({ name: "finish_pomodoro" })).toMatchObject({
      isError: true,
      content: [{ text: "There is no active pomodoro" }],
    });
    await call("start_pomodoro", { task: "First" });
    expect(
      await client.callTool({ name: "start_pomodoro", arguments: { task: "Second" } }),
    ).toMatchObject({
      isError: true,
      content: [{ text: "There is already an active pomodoro" }],
    });
  });

  it("starts without a task, and does not repeat one that already waits", async () => {
    const server = await startTestServer();
    const { call } = await connectMcp(server);
    const pending = async () =>
      (await server.send("GET", "/tasks")).body.data.map(
        ({ content }: { content: string }) => content,
      );
    const run = async (input: Record<string, unknown>) => {
      await call("start_pomodoro", input);
      await call("finish_pomodoro");
      return pending();
    };
    expect(await run({})).toEqual([]);
    expect(await run({ task: "Revisar café" })).toEqual(["Revisar café"]);
    expect(await run({ task: " REVISAR CAFE " })).toEqual(["Revisar café"]);
    // It was done, so this is a new one.
    await server.send("POST", "/tasks/1/done");
    expect(await run({ task: "Revisar café" })).toEqual(["Revisar café"]);
    expect((await server.send("GET", "/tasks?status=done")).body.data).toHaveLength(1);
  });

  it("shows the AI the tasks, but only the user can change them", async () => {
    const server = await startTestServer();
    const { call, toolNames } = await connectMcp(server);
    await server.send("POST", "/tasks", { body: { content: "Mine" } });
    const before = (await server.send("GET", "/tasks")).body.data;
    for (const name of ["add_task", "update_task", "mark_task_done", "delete_task"]) {
      await expect(call(name, { id: 1, content: "Changed" })).rejects.toThrow("not found");
    }
    expect((await toolNames()).join(" ")).not.toContain("task");
    expect((await server.send("GET", "/tasks")).body.data).toEqual(before);
  });

  it("day_summary gives up to 20 tasks of each kind, and the totals", async () => {
    const server = await startTestServer();
    const { call } = await connectMcp(server);
    for (let id = 1; id <= 42; id++) {
      await server.send("POST", "/tasks", { body: { content: `Task ${id}` } });
      if (id <= 21) await server.send("POST", `/tasks/${id}/done`);
    }
    const summary = await call("day_summary");
    expect(summary).toMatchObject({ totalTasksDone: 21, totalTasksPending: 21 });
    const names = [summary.tasksDone, summary.tasksPending].map((tasks) =>
      tasks.map(({ content }: { content: string }) => content),
    );
    expect(names.map(({ length }) => length)).toEqual([20, 20]);
    expect(names[1][0]).toBe("Task 42");
    expect((await server.send("GET", "/summary")).body.data.tasksDone).toHaveLength(21);
  });

  it("tell the AI which routines exist, and that a routine is in progress", async () => {
    const { call, toolNames } = await connectMcp(await startTestServer());
    await expect(call("start_pomodoro", { task: "A", routine: "Leer" })).rejects.toThrow(
      "There is no routine with that name. Routines: Programar, Estudiar, Rápido",
    );
    await call("start_pomodoro", { task: "A", routine: "Estudiar" });
    await call("finish_pomodoro");
    await expect(call("start_pomodoro", { task: "B" })).rejects.toThrow("routine in progress");
    // Only the user creates, edits, deletes and moves routines.
    expect(await toolNames()).toEqual(ALWAYS_LISTED);
  });

  it("day_summary has the notes, the pomodoros and the work of the day", async () => {
    const server = await startTestServer();
    const { call } = await connectMcp(server);
    expect(await call("day_summary")).toMatchObject({ date: "2026-12-21", work: null });

    await enableTracking(server);
    await server.send("POST", "/workday/start");
    await call("create_note", { content: "Monday note" });
    await call("start_pomodoro", { task: "Focus" });
    await call("finish_pomodoro");
    server.setTime("2026-12-21T18:00:00-05:00");
    expect(await call("day_summary", { date: "2026-12-21" })).toMatchObject({
      timeZone: "America/Bogota",
      totalNotes: 1,
      notes: [{ content: "Monday note" }],
      pomodoros: [{ routine: "free" }],
      totalTasksDone: 0,
      tasksDone: [],
      totalTasksPending: 1,
      tasksPending: [{ content: "Focus" }],
      work: {
        worked: { normalMs: 8 * 3_600_000, updateMs: 0 },
        overtime: { normalMs: 3_600_000, updateMs: 0 },
      },
    });
  });
});

describe("the limit of 20 notes", () => {
  async function startWithNotes(count: number) {
    const server = await startTestServer();
    for (let number = 1; number <= count; number++) {
      server.setTime(new Date(Date.UTC(2026, 11, 21, 15, number)).toISOString());
      await server.send("POST", "/notes", { body: { content: `Note ${number}` } });
    }
    return { ...server, ...(await connectMcp(server)) };
  }
  const contents = (notes: { content: string }[]) => notes.map(({ content }) => content);
  // Note 21 down to note 2: the oldest one is left out.
  const NEWEST_20 = Array.from({ length: 20 }, (_, index) => `Note ${21 - index}`);

  it.each([
    ["search_notes", { query: "note" }],
    ["day_summary", { date: "2026-12-21" }],
  ])("%s returns the newest 20 of 21, and the total", async (tool, input) => {
    const { call } = await startWithNotes(21);
    const { totalNotes, notes } = await call(tool, input);
    expect(totalNotes).toBe(21);
    expect(contents(notes)).toEqual(NEWEST_20);
  });

  it("does not cut exactly 20", async () => {
    const { call } = await startWithNotes(20);
    const { totalNotes, notes } = await call("search_notes", { query: "note" });
    expect([totalNotes, notes.length]).toEqual([20, 20]);
  });

  it("does not change the HTTP API", async () => {
    const { send } = await startWithNotes(21);
    expect((await send("GET", "/notes")).body.data).toHaveLength(21);
    expect((await send("GET", "/notes?q=note")).body.data).toHaveLength(21);
    const summary = (await send("GET", "/summary")).body.data;
    expect(summary.notes).toHaveLength(21);
    expect(summary).not.toHaveProperty("totalNotes");
  });
});

describe("security", () => {
  it("rejects the API token, or none, in a real client", async () => {
    const server = await startTestServer();
    for (const token of [server.token, `${server.mcpToken}x`, ""]) {
      await expect(connectMcp({ ...server, mcpToken: token })).rejects.toMatchObject({
        status: 401,
      });
    }
  });

  it.each(["GET", "POST", "DELETE"])("%s /mcp needs the MCP token", async (method) => {
    const server = await startTestServer();
    for (const authorization of [undefined, `Bearer ${server.token}`]) {
      const response = await server.send(method, "/mcp", { headers: { authorization } });
      expect([response.status, response.body.code]).toEqual([401, "UNAUTHORIZED"]);
    }
  });

  it("rejects an unknown Host or Origin", async () => {
    const server = await startTestServer();
    for (const [header, value, code] of [
      ["host", `evil.example:${server.port}`, "HOST_NOT_ALLOWED"],
      ["origin", "https://evil.example", "ORIGIN_NOT_ALLOWED"],
    ] as const) {
      const response = await server.send("POST", "/mcp", {
        body: LIST_TOOLS,
        headers: { ...mcpHeaders(server), [header]: value },
      });
      expect([response.status, response.body.code]).toEqual([403, code]);
    }
  });

  it("limits the body, and checks the token before reading it", async () => {
    const server = await startTestServer();
    const body = { ...LIST_TOOLS, params: { padding: "x".repeat(100 * 1024) } };
    const headers = mcpHeaders(server);
    const tooLarge = await server.send("POST", "/mcp", { body, headers });
    expect([tooLarge.status, tooLarge.body.code]).toEqual([413, "BODY_TOO_LARGE"]);
    const noToken = await server.send("POST", "/mcp", {
      body,
      headers: { ...headers, authorization: "Bearer bad" },
    });
    expect(noToken.status).toBe(401);
  });

  it("only accepts JSON", async () => {
    const server = await startTestServer();
    const response = await server.send("POST", "/mcp", {
      body: JSON.stringify(LIST_TOOLS),
      headers: { ...mcpHeaders(server), "content-type": "text/plain" },
    });
    expect(response.status).toBe(415);
  });
});

describe("privacy", () => {
  it("hides an unexpected error from the AI and from the logs", async () => {
    const server = await startTestServer();
    const { client } = await connectMcp(server);
    // Makes SQLite fail with a message that has private text in it.
    const db = new DatabaseSync(join(server.dataDir, "tamarindo.db"));
    db.exec(`
      CREATE TRIGGER fail BEFORE INSERT ON notes
      BEGIN SELECT RAISE(ABORT, '${SECRET}'); END
    `);
    db.close();

    expect(
      await client.callTool({ name: "create_note", arguments: { content: "Note" } }),
    ).toMatchObject({ isError: true, content: [{ text: "Internal error" }] });
    const entry = server.logs.map((line) => JSON.parse(line)).find((log) => log.level === "error");
    expect(entry).toMatchObject({ event: "unexpected_error", code: "ERR_SQLITE_ERROR" });
    expect(server.logs.join()).not.toContain(SECRET);
  });

  it("never logs the tokens or the input of the tools", async () => {
    const server = await startTestServer();
    const { client, call } = await connectMcp(server);
    await call("create_note", { content: SECRET, tags: [SECRET] });
    await call("search_notes", { query: SECRET });
    await call("start_pomodoro", { task: SECRET });
    await client.callTool({ name: "create_note", arguments: { [SECRET]: SECRET } });
    await client.callTool({ name: SECRET }).catch(() => {});
    const headers = mcpHeaders(server);
    await server.send("POST", "/mcp", { body: { [SECRET]: SECRET }, headers });
    await server.send("POST", "/mcp", { body: `{"content": ${SECRET}`, headers });
    await client.close();
    await server.close();

    const requests = server.logs
      .map((line) => JSON.parse(line))
      .filter(({ event }) => event === "request");
    expect(requests.length).toBeGreaterThanOrEqual(7);
    expect(new Set(requests.map(({ route }) => route))).toEqual(new Set(["/mcp"]));
    for (const secret of [SECRET, server.token, server.mcpToken]) {
      expect(server.logs.join()).not.toContain(secret);
    }
  });
});

it("tells the AI the version of the app", async () => {
  const { client } = await connectMcp(await startTestServer());
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  expect(client.getServerVersion()).toMatchObject({ name: "tamarindo", version });
});
