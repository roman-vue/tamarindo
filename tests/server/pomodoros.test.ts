import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

it("starts a pomodoro with 25 minutes by default", async () => {
  const { send } = await startTestServer();
  const started = await send("POST", "/pomodoros", { body: { task: "Write docs" } });
  expect(started.status).toBe(201);
  expect(started.body.data).toMatchObject({
    task: "Write docs",
    plannedMinutes: 25,
    status: "active",
  });
});

it.each([
  ["finish", "finished"],
  ["cancel", "cancelled"],
])("%s ends the active pomodoro", async (action, status) => {
  const { send, setTime } = await startTestServer();
  await send("POST", "/pomodoros", { body: { task: "Focus", plannedMinutes: 50 } });
  setTime("2026-12-21T15:50:00Z");

  const ended = await send("POST", `/pomodoros/current/${action}`);
  expect(ended.status).toBe(200);
  expect(ended.body.data).toMatchObject({
    plannedMinutes: 50,
    status,
    endedAt: "2026-12-21T15:50:00.000Z",
  });
  // Nothing is active any more.
  expect((await send("POST", `/pomodoros/current/${action}`)).status).toBe(404);
});

it("rejects a second active pomodoro", async () => {
  const { send } = await startTestServer();
  await send("POST", "/pomodoros", { body: { task: "First" } });
  const second = await send("POST", "/pomodoros", { body: { task: "Second" } });
  expect(second.status).toBe(409);
  expect(second.body.code).toBe("CONFLICT");
  expect((await send("POST", "/pomodoros/current/finish")).body.data.task).toBe("First");
});

it.each([
  ["no task", { plannedMinutes: 25 }],
  ["minutes as text", { task: "Focus", plannedMinutes: "25" }],
  // This limit comes from the service.
  ["too many minutes", { task: "Focus", plannedMinutes: 181 }],
])("rejects %s", async (_problem, body) => {
  const { send } = await startTestServer();
  const response = await send("POST", "/pomodoros", { body });
  expect(response.status).toBe(400);
  expect(response.body.code).toBe("VALIDATION_ERROR");
});
