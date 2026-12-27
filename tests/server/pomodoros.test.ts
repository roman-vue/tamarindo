import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

it("starts a pomodoro of 25 minutes with nothing else", async () => {
  const { send } = await startTestServer();
  const started = await send("POST", "/pomodoros", { body: {} });
  expect(started.status).toBe(201);
  expect(started.body.data).toMatchObject({
    routine: "free",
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
  await send("POST", "/pomodoros", { body: { plannedMinutes: 10 } });
  const second = await send("POST", "/pomodoros", { body: { task: "Second" } });
  expect(second.status).toBe(409);
  expect(second.body.code).toBe("CONFLICT");
  expect((await send("POST", "/pomodoros/current/finish")).body.data.plannedMinutes).toBe(10);
});

it.each([
  ["an empty task", { task: " " }],
  ["minutes as text", { task: "Focus", plannedMinutes: "25" }],
  // This limit comes from the service.
  ["too many minutes", { task: "Focus", plannedMinutes: 181 }],
])("rejects %s", async (_problem, body) => {
  const { send } = await startTestServer();
  const response = await send("POST", "/pomodoros", { body });
  expect(response.status).toBe(400);
  expect(response.body.code).toBe("VALIDATION_ERROR");
});
