import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

it("adds, edits, marks and deletes tasks", async () => {
  const { send } = await startTestServer();
  const added = await send("POST", "/tasks", { body: { content: " One " } });
  expect(added.status).toBe(201);
  expect(added.body.data).toMatchObject({ id: 1, content: "One", doneAt: null });
  const edited = await send("PATCH", "/tasks/1", { body: { content: "Two" } });
  expect(edited.body.data.content).toBe("Two");

  const list = async (query = "") => (await send("GET", `/tasks${query}`)).body.data;
  expect((await send("POST", "/tasks/1/done")).body.data.doneAt).toBe("2026-12-21T15:00:00.000Z");
  expect([await list(), (await list("?status=done")).length]).toEqual([[], 1]);
  expect((await send("POST", "/tasks/1/undone")).body.data.doneAt).toBeNull();
  expect(await list("?status=pending")).toHaveLength(1);
  expect((await send("DELETE", "/tasks/1")).status).toBe(200);
  expect(await list()).toEqual([]);
});

it.each([
  ["POST", "/tasks", {}],
  ["POST", "/tasks", { content: " " }],
  ["POST", "/tasks", { content: 5 }],
  ["POST", "/tasks", { content: "One", doneAt: "2026-12-21T15:00:00.000Z" }],
  ["PATCH", "/tasks/1", { content: "" }],
  ["PATCH", "/tasks/1", { createdAt: "2026-12-21T15:00:00.000Z" }],
  ["PATCH", "/tasks/x", { content: "Two" }],
])("rejects %s %s with %j", async (method, path, body) => {
  const { send } = await startTestServer();
  await send("POST", "/tasks", { body: { content: "Original" } });
  const response = await send(method, path, { body });
  expect(response.status).toBe(400);
  expect((await send("GET", "/tasks")).body.data).toMatchObject([{ id: 1, content: "Original" }]);
});

it("rejects an unknown status and an unknown task", async () => {
  const { send } = await startTestServer();
  expect((await send("GET", "/tasks?status=old")).status).toBe(400);
  const answers = await Promise.all([
    send("PATCH", "/tasks/9", { body: { content: "Two" } }),
    send("DELETE", "/tasks/9"),
    send("POST", "/tasks/9/done"),
    send("POST", "/tasks/9/undone"),
  ]);
  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
});

it("knows the last routine", async () => {
  const { send } = await startTestServer();
  const last = async () => (await send("GET", "/pomodoros/last-routine")).body.data;
  const before = await last();
  await send("POST", "/pomodoros", { body: { routine: "Estudiar" } });
  expect([before, await last()]).toEqual([null, "Estudiar"]);
});
