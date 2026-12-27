import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { connectMcp } from "../helpers/mcp-client.ts";
import { createTempFolder, startTestServer, type TestServer } from "../helpers/test-server.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const OLD = "2026-01-05T15:00:00.000Z";
const SEEN = { before: "2026-10-26", sessions: 0, pomodoros: 1, cancelled: 0, tasks: 1 };
const RANGE = "from=2026-12-21&to=2026-12-27";

async function finishPomodoro({ send }: TestServer) {
  await send("POST", "/pomodoros", { body: {} });
  await send("POST", "/pomodoros/current/finish");
}

async function finishTask({ send }: TestServer, content: string) {
  const { id } = (await send("POST", "/tasks", { body: { content } })).body.data;
  await send("POST", `/tasks/${id}/done`);
}

/** Monday: 07:30-18:00, and an update from 20:00 to 22:00. */
async function setupWork() {
  const server = await startTestServer();
  const { send, setTime } = server;
  await send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
  for (const [start, end, kind] of [
    ["07:30", "18:00", "normal"],
    ["20:00", "22:00", "update"],
  ]) {
    setTime(`2026-12-21T${start}-05:00`);
    await send("POST", "/workday/start", { body: { kind } });
    setTime(`2026-12-21T${end}-05:00`);
    await send("POST", "/workday/finish");
  }
  return server;
}

async function setupOld(options: Parameters<typeof startTestServer>[0] = {}) {
  const server = await startTestServer(options);
  server.setTime(OLD);
  await finishPomodoro(server);
  await finishTask(server, "Old task");
  server.setTime("2026-12-27T17:00:00.000Z");
  return server;
}

describe("history", () => {
  it("answers one week, or any dates", async () => {
    const { send } = await setupWork();
    const week = (await send("GET", "/history/week")).body.data;
    expect(week).toMatchObject({
      from: "2026-12-21",
      previous: null,
      next: null,
      timeZone: "America/Bogota",
      totals: { normalOvertimeMs: 3_600_000, updateOvertimeMs: 7_200_000 },
    });
    const range = (await send("GET", `/history?${RANGE}`)).body.data;
    expect(range.days).toEqual(week.days);
    expect((await send("GET", "/history")).status).toBe(400);
    expect((await send("GET", "/history?from=2026-12-22&to=2026-12-21")).status).toBe(400);
    expect((await send("GET", "/history/week?date=2026-02-30")).status).toBe(400);
  });

  it("corrects and deletes a session", async () => {
    const { send } = await setupWork();
    const endedAt = "2026-12-21T17:00:00-05:00";
    const corrected = await send("PATCH", "/work-sessions/1", { body: { endedAt } });
    expect(corrected.body.data).toMatchObject({ endedAt: "2026-12-21T22:00:00.000Z" });
    expect(corrected.body.data.editedAt).not.toBeNull();

    const overlap = await send("PATCH", "/work-sessions/1", {
      body: { endedAt: "2026-12-21T21:00:00-05:00" },
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body).toMatchObject({
      code: "SESSION_OVERLAP",
      overlap: { startedAt: "2026-12-22T01:00:00.000Z", endedAt: "2026-12-22T03:00:00.000Z" },
    });
    // The kind is not a time.
    const kind = await send("PATCH", "/work-sessions/1", { body: { kind: "update" } });
    expect(kind.status).toBe(400);

    expect((await send("DELETE", "/work-sessions/1")).status).toBe(200);
    expect((await send("DELETE", "/work-sessions/1")).status).toBe(404);
  });

  it("does not correct or delete while tracking is off", async () => {
    const { send } = await setupWork();
    await send("POST", "/settings/workday/disable");
    expect((await send("DELETE", "/work-sessions/1")).body.code).toBe("WORKDAY_DISABLED");
    const body = { endedAt: "2026-12-21T17:00:00-05:00" };
    expect((await send("PATCH", "/work-sessions/1", { body })).body.code).toBe("WORKDAY_DISABLED");
    expect((await send("GET", "/history/week")).body.data.days[0].sessions).toHaveLength(2);
  });
});

describe("retention", () => {
  it("shows, waits for the yes and then deletes", async () => {
    const { send } = await setupOld();
    expect((await send("GET", "/retention")).body.data).toMatchObject({ weeks: 8, waiting: SEEN });
    expect((await send("GET", "/retention/preview?weeks=4")).body.data).toMatchObject({
      before: "2026-11-23",
    });
    expect((await send("PUT", "/retention", { body: { weeks: 4 } })).status).toBe(409);
    // Without the tasks, the user did not see everything.
    const { tasks: _tasks, ...partial } = SEEN;
    const incomplete = await send("PUT", "/retention", { body: { weeks: 8, seen: partial } });
    expect(incomplete.status).toBe(400);
    expect((await send("PUT", "/retention", { body: { weeks: 5 } })).status).toBe(400);
    expect((await send("PUT", "/retention", { body: {} })).status).toBe(400);
    expect((await send("POST", "/retention/postpone")).body.data.ask).toBe(false);
    const done = await send("PUT", "/retention", { body: { weeks: 8, seen: SEEN } });
    expect(done.body.data).toMatchObject({ waiting: null, deletedBefore: "2026-10-26" });
    expect((await send("GET", "/history?from=2026-01-01&to=2026-12-27")).body.data.days).toEqual(
      [],
    );
  });

  /** What is in the database after opening the app again, and a few checks. */
  async function reopen(dataDir: string) {
    const server = await startTestServer({
      dataDir,
      clock: () => new Date("2027-12-27T17:00:00.000Z"),
      retentionCheckMs: 5,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    const { days } = (await server.send("GET", "/history?from=2026-01-01&to=2027-12-31")).body.data;
    await server.close();
    return days.length;
  }

  it("never deletes at the start, or later, without the yes", async () => {
    const dataDir = createTempFolder();
    const first = await setupOld({ dataDir });
    await first.close();
    expect(await reopen(dataDir)).toBe(1);
  });

  it("deletes at the start after the yes", async () => {
    const dataDir = createTempFolder();
    const first = await setupOld({ dataDir });
    await first.send("PUT", "/retention", { body: { weeks: 8, seen: SEEN } });
    await finishPomodoro(first);
    await first.close();
    expect(await reopen(dataDir)).toBe(0);
  });

  it("also deletes while the app stays open", async () => {
    const onChange = vi.fn();
    const server = await setupOld({ retentionCheckMs: 5, onChange });
    await server.send("PUT", "/retention", { body: { weeks: 8, seen: SEEN } });
    await finishPomodoro(server);
    onChange.mockClear();
    server.setTime("2027-12-27T17:00:00.000Z");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith("history"));
    expect((await server.send("GET", "/retention")).body.data.deletedBefore).toBe("2027-11-01");
  });

  it("does not stop the app when it fails", async () => {
    const dataDir = createTempFolder();
    const first = await setupOld({ dataDir });
    await first.send("PUT", "/retention", { body: { weeks: 8, seen: SEEN } });
    await finishPomodoro(first);
    await finishTask(first, "my-private-text");
    await first.close();
    const db = new DatabaseSync(join(dataDir, "tamarindo.db"));
    db.exec(`CREATE TRIGGER broken BEFORE DELETE ON pomodoros
      BEGIN SELECT RAISE(ABORT, 'my-private-text'); END`);
    db.close();
    const server = await startTestServer({
      dataDir,
      clock: () => new Date("2027-12-27T17:00:00.000Z"),
    });
    expect((await server.send("GET", "/state")).status).toBe(200);
    expect(server.logs.join("")).toContain("retention_failed");
    expect(server.logs.join("")).not.toContain("my-private-text");
  });
});

describe("the AI", () => {
  it.each([
    ["GET", "/history/week"],
    ["GET", `/history?${RANGE}`],
    ["PATCH", "/work-sessions/1"],
    ["DELETE", "/work-sessions/1"],
    ["GET", "/retention"],
    ["GET", "/retention/preview?weeks=4"],
    ["PUT", "/retention"],
    ["POST", "/retention/postpone"],
  ])("cannot use %s %s with its token", async (method, path) => {
    const { send, mcpToken } = await startTestServer();
    const headers = { authorization: `Bearer ${mcpToken}` };
    expect((await send(method, path, { headers })).status).toBe(401);
  });

  it("has no tool for any of it", async () => {
    const server = await setupWork();
    const { toolNames } = await connectMcp(server);
    expect((await toolNames()).join(" ")).not.toMatch(
      /history|session|correct|edit|delete|export|csv|retention/,
    );
  });

  it("learns that old days are unknown, not zero", async () => {
    const server = await setupOld();
    await server.send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
    const mcp = await connectMcp(server);
    const old = { from: "2026-10-20", to: "2026-10-30" };
    const recent = { from: "2026-10-26", to: "2026-10-30" };
    const field = "historyDeletedBefore";
    expect(await mcp.call("overtime_report", old)).not.toHaveProperty(field);

    await server.send("PUT", "/retention", { body: { weeks: 8, seen: SEEN } });
    expect(await mcp.call("overtime_report", old)).toHaveProperty(field, "2026-10-26");
    expect(await mcp.call("overtime_report", recent)).not.toHaveProperty(field);
    expect(await mcp.call("day_summary", { date: "2026-01-05" })).toHaveProperty(
      field,
      "2026-10-26",
    );
    expect(await mcp.call("day_summary")).not.toHaveProperty(field);
  });
});

it("keeps 8 weeks of history in a new database", async () => {
  const { send } = await startTestServer();
  expect((await send("GET", "/retention")).body.data).toMatchObject({ weeks: 8, waiting: null });
});
