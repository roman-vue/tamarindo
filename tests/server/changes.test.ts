import { describe, expect, it, vi } from "vitest";
import type { Change } from "../../src/core/changes.ts";
import { connectMcp } from "../helpers/mcp-client.ts";
import { startTestServer } from "../helpers/test-server.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };

async function setup() {
  const onChange = vi.fn<(change: Change) => void>();
  const server = await startTestServer({ onChange });
  /** The changes since the last call. */
  const changes = () => onChange.mock.calls.splice(0).map(([change]) => change);
  return { ...server, server, changes };
}

describe("changes", () => {
  it("reports what the AI does through MCP", async () => {
    const { server, changes } = await setup();
    const mcp = await connectMcp(server);
    await mcp.call("start_pomodoro", { task: "Focus" });
    expect(changes()).toEqual(["pomodoro_started"]);
    await mcp.call("finish_pomodoro");
    expect(changes()).toEqual(["pomodoro_finished"]);
    await mcp.call("create_note", { content: "Hello" });
    expect(changes()).toEqual(["notes"]);
  });

  it("reports every change of the API once", async () => {
    const { send, setTime, changes } = await setup();
    await send("POST", "/notes", { body: { content: "One" } });
    await send("PATCH", "/notes/1", { body: { content: "Two" } });
    await send("POST", "/notes/1/archive");
    expect(changes()).toEqual(["notes", "notes", "notes"]);
    for (const action of ["restore", "done", "undone"]) await send("POST", `/notes/1/${action}`);
    expect(changes()).toEqual(["notes", "notes", "notes"]);
    await send("PUT", "/companion/sizes", { body: { display: "1", scale: 3 } });
    expect(changes()).toEqual(["companion"]);

    await send("POST", "/pomodoros", { body: { task: "Focus" } });
    await send("POST", "/pomodoros/current/cancel");
    expect(changes()).toEqual(["pomodoro_started", "pomodoro_cancelled"]);

    const routine = { name: "New", focusMinutes: 1, shortBreakMinutes: 0, longBreakMinutes: 1, rounds: 1 };
    await send("POST", "/routines", { body: routine });
    await send("PUT", "/routines/4", { body: { ...routine, name: "Newer" } });
    await send("POST", "/pomodoros", { body: { task: "Focus", routine: "Newer" } });
    await send("DELETE", "/routines/4");
    expect(changes()).toEqual(["routines", "routines", "pomodoro_started", "routines"]);
    // One click is one change, also when it ends a step and starts another.
    const step = { round: 1, waiting: false };
    await send("POST", "/pomodoros/current/next", { body: { ...step, step: "focus" } });
    await send("POST", "/pomodoros/current/next", { body: { ...step, step: "long_break" } });
    expect(changes()).toEqual(["break_started", "routine_finished"]);

    await send("POST", "/tasks", { body: { content: "One" } });
    await send("PATCH", "/tasks/1", { body: { content: "Two" } });
    for (const action of ["done", "undone"]) await send("POST", `/tasks/1/${action}`);
    await send("DELETE", "/tasks/1");
    expect(changes()).toEqual(Array(5).fill("tasks"));

    await send("POST", "/settings/workday/decline");
    await send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
    await send("PUT", "/schedule", { body: { schedule: [MONDAY] } });
    await send("POST", "/workday/start");
    setTime("2026-12-21T11:00:00-05:00");
    await send("POST", "/workday/finish");
    await send("POST", "/settings/workday/disable");
    expect(changes()).toEqual(Array(6).fill("workday"));
  });

  it("says nothing when it only reads or when a change fails", async () => {
    const { send, changes } = await setup();
    for (const path of ["/state", "/notes", "/tasks", "/settings", "/summary"]) await send("GET", path);
    await send("POST", "/notes", { body: { content: " " } });
    await send("POST", "/pomodoros/current/finish");
    await send("POST", "/workday/start");
    expect(changes()).toEqual([]);
  });

  it("is told after the change is saved", async () => {
    const seen: unknown[] = [];
    const server = await startTestServer({
      onChange: () => seen.push(server.send("GET", "/state")),
    });
    await server.send("POST", "/pomodoros", { body: { task: "Focus" } });
    expect(await seen[0]).toMatchObject({ body: { data: { pomodoro: { routine: "free" } } } });
  });
});

it("GET /state says when it is outside the schedule, also without a session", async () => {
  const { send, setTime } = await startTestServer();
  const outside = async () => (await send("GET", "/state")).body.data.workday.outsideSchedule;
  await send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
  expect(await outside()).toBe(false);
  setTime("2026-12-21T17:00:00-05:00");
  expect(await outside()).toBe(true);
});
