import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

it("creates a note and finds it by text", async () => {
  const { send } = await startTestServer();
  const created = await send("POST", "/notes", { body: { content: "Reunión", tags: ["Work"] } });
  await send("POST", "/notes", { body: { content: "Buy coffee" } });

  expect(created.status).toBe(201);
  expect(created.body).toEqual({
    success: true,
    data: {
      id: 1,
      content: "Reunión",
      tags: ["work"],
      createdAt: "2026-12-21T15:00:00.000Z",
      updatedAt: "2026-12-21T15:00:00.000Z",
      doneAt: null,
      archivedAt: null,
    },
  });
  expect((await send("GET", "/notes")).body.data).toHaveLength(2);
  expect((await send("GET", "/notes?q=reunion")).body.data).toEqual([created.body.data]);
});

it("edits only the given fields", async () => {
  const { send } = await startTestServer();
  await send("POST", "/notes", { body: { content: "Draft", tags: ["work"] } });
  const edited = await send("PATCH", "/notes/1", { body: { content: "Final" } });
  expect(edited.status).toBe(200);
  expect(edited.body.data).toMatchObject({ content: "Final", tags: ["work"] });
});

it("archives a note, which leaves the list", async () => {
  const { send } = await startTestServer();
  await send("POST", "/notes", { body: { content: "Old idea" } });
  const archived = await send("POST", "/notes/1/archive");
  expect(archived.status).toBe(200);
  expect(archived.body.data.archivedAt).toBe("2026-12-21T15:00:00.000Z");
  expect((await send("GET", "/notes")).body.data).toEqual([]);
});

it("moves a note between pending, done and archived, and back", async () => {
  const { send } = await startTestServer();
  await send("POST", "/notes", { body: { content: "Call the supplier" } });
  const where = async () => {
    const found: string[] = [];
    for (const status of ["pending", "done", "archived"]) {
      const { body } = await send("GET", `/notes?status=${status}&q=SUPPLIER`);
      if (body.data.length > 0) found.push(status);
    }
    return found;
  };
  expect(await where()).toEqual(["pending"]);
  for (const [action, status] of [
    ["done", "done"],
    ["archive", "archived"],
    ["restore", "done"],
    ["undone", "pending"],
  ]) {
    expect((await send("POST", `/notes/1/${action}`)).status).toBe(200);
    expect(await where()).toEqual([status]);
  }
});

it("does not change an archived note until it is restored", async () => {
  const { send } = await startTestServer();
  await send("POST", "/notes", { body: { content: "Old idea" } });
  const { data } = (await send("POST", "/notes/1/archive")).body;
  for (const [method, path, body] of [
    ["PATCH", "/notes/1", { content: "New" }],
    ["POST", "/notes/1/done", undefined],
    ["POST", "/notes/1/undone", undefined],
  ] as const) {
    const response = await send(method, path, { body });
    expect([response.status, response.body.code]).toEqual([409, "CONFLICT"]);
  }
  expect((await send("GET", "/notes?status=archived")).body.data).toEqual([data]);
});

it.each([
  ["no body", "POST", "/notes", undefined],
  ["content of another type", "POST", "/notes", { content: 5 }],
  ["blank content", "POST", "/notes", { content: "  " }],
  ["tags that are not a list", "POST", "/notes", { content: "Note", tags: "work" }],
  // A typo must not be ignored in silence.
  ["an unknown field", "POST", "/notes", { content: "Note", tag: ["work"] }],
  ["nothing to change", "PATCH", "/notes/1", {}],
  ["an id that is not a number", "PATCH", "/notes/abc", { content: "Note" }],
  ["an id of zero", "POST", "/notes/0/archive", undefined],
  ["an unknown status", "GET", "/notes?status=deleted", undefined],
  ["a repeated query", "GET", "/notes?q=a&q=b", undefined],
])("rejects %s", async (_problem, method, path, body) => {
  const { send } = await startTestServer();
  const response = await send(method, path, { body });
  expect(response.status).toBe(400);
  expect(response.body).toMatchObject({ success: false, code: "VALIDATION_ERROR" });
  expect((await send("GET", "/notes")).body.data).toEqual([]);
});

it.each([
  ["PATCH", "/notes/999", { content: "Text" }],
  ["POST", "/notes/999/archive", undefined],
  ["POST", "/notes/999/restore", undefined],
  ["POST", "/notes/999/done", undefined],
  ["POST", "/notes/999/undone", undefined],
])("%s %s gives 404 when the note does not exist", async (method, path, body) => {
  const { send } = await startTestServer();
  const response = await send(method, path, { body });
  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    success: false,
    code: "NOT_FOUND",
    message: "Note 999 not found",
  });
});
