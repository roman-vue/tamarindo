import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

const READ = {
  name: "Leer",
  focusMinutes: 30,
  shortBreakMinutes: 5,
  longBreakMinutes: 0,
  rounds: 2,
};

it("creates, lists, edits and deletes routines", async () => {
  const { send } = await startTestServer();
  const created = await send("POST", "/routines", { body: READ });
  expect([created.status, created.body.data]).toEqual([201, { id: 4, ...READ }]);
  const edited = await send("PUT", "/routines/4", { body: { ...READ, rounds: 3 } });
  expect(edited.body.data).toEqual({ id: 4, ...READ, rounds: 3 });
  expect((await send("DELETE", "/routines/1")).status).toBe(200);
  const { data } = (await send("GET", "/routines")).body;
  expect(data.map(({ name }: { name: string }) => name)).toEqual(["Estudiar", "Rápido", "Leer"]);
});

it.each([
  ["POST", "/routines", { ...READ, rounds: 0 }, 400],
  ["POST", "/routines", { ...READ, rounds: "2" }, 400],
  ["POST", "/routines", { ...READ, extra: 1 }, 400],
  ["POST", "/routines", { ...READ, name: "programar" }, 409],
  ["PUT", "/routines/9", READ, 404],
  ["PUT", "/routines/x", READ, 400],
  ["DELETE", "/routines/9", undefined, 404],
])("%s %s with %j answers %4$d", async (method, path, body, status) => {
  const { send } = await startTestServer();
  const before = (await send("GET", "/routines")).body.data;
  expect((await send(method, path, { body })).status).toBe(status);
  expect((await send("GET", "/routines")).body.data).toEqual(before);
});

it("needs the API token, so the AI cannot change routines", async () => {
  const server = await startTestServer();
  const headers = { authorization: `Bearer ${server.mcpToken}` };
  expect((await server.send("DELETE", "/routines/1", { headers })).status).toBe(401);
});

it("runs a routine, and only its finished focus is in the state and the summary", async () => {
  const { send, setTime } = await startTestServer();
  const state = async () => (await send("GET", "/state")).body.data;
  const click = async (action: string) => {
    const { round, step, waiting } = (await state()).routine;
    return send("POST", `/pomodoros/current/${action}`, { body: { round, step, waiting } });
  };
  await send("POST", "/routines", { body: READ });
  await send("POST", "/pomodoros", { body: { task: "Focus", routine: "leer" } });
  setTime("2026-12-21T15:30:00Z");
  expect((await click("next")).body.data).toMatchObject({ step: "short_break", waiting: false });
  setTime("2026-12-21T15:35:00Z");
  expect((await click("next")).body.data).toMatchObject({ step: "focus", round: 2 });
  await send("POST", "/pomodoros/current/finish");
  expect(await state()).toMatchObject({ mood: "happy", pomodoro: null, routine: null });
  const { pomodoros } = (await send("GET", "/summary")).body.data;
  expect(pomodoros.map((one: { endedAt: string }) => one.endedAt)).toEqual([
    "2026-12-21T15:30:00.000Z",
    "2026-12-21T15:35:00.000Z",
  ]);
});

it("rejects a late click and an invalid step", async () => {
  const { send } = await startTestServer();
  await send("POST", "/pomodoros", { body: { task: "Focus", routine: "Programar" } });
  const next = async (body: object) =>
    (await send("POST", "/pomodoros/current/next", { body })).status;
  expect(await next({ round: 1, step: "nap", waiting: false })).toBe(400);
  expect(await next({})).toBe(400);
  const focus = { round: 1, step: "focus", waiting: false };
  expect(await next(focus)).toBe(200);
  expect(await next(focus)).toBe(409);
});
