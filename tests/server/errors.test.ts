import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

const SECRET = "my-private-text";

describe("request bodies", () => {
  it("rejects a body over the limit and stores nothing", async () => {
    const { send } = await startTestServer();
    const response = await send("POST", "/notes", { body: { content: "x".repeat(100 * 1024) } });
    expect(response.status).toBe(413);
    expect(response.body.code).toBe("BODY_TOO_LARGE");
    expect((await send("GET", "/notes")).body.data).toEqual([]);
  });

  it("rejects broken JSON without quoting it", async () => {
    const { send } = await startTestServer();
    const response = await send("POST", "/notes", { body: `{"content": ${SECRET}` });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("INVALID_REQUEST");
    expect(response.text).not.toContain(SECRET);
  });

  // Without this, the kind would be ignored and a normal session would start.
  it("rejects a body that is not JSON", async () => {
    const { send } = await startTestServer();
    const response = await send("POST", "/workday/start", {
      body: '{"kind":"update"}',
      headers: { "content-type": "text/plain" },
    });
    expect(response.status).toBe(415);
    expect(response.body.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });
});

it("uses the same format for unknown routes and malformed URLs", async () => {
  const { send } = await startTestServer();
  const unknown = await send("GET", "/unknown");
  expect(unknown.status).toBe(404);
  expect(unknown.body).toEqual({ success: false, code: "NOT_FOUND", message: "Route not found" });

  const malformed = await send("PATCH", "/notes/%ZZ", { body: { content: "Note" } });
  expect(malformed.status).toBe(400);
  expect(malformed.body.code).toBe("INVALID_REQUEST");
});

it("hides the details of an unexpected error, also in the logs", async () => {
  const { send, dataDir, logs } = await startTestServer();
  // Makes SQLite fail with a message that has private text in it.
  const db = new DatabaseSync(join(dataDir, "tamarindo.db"));
  db.exec(`
    CREATE TRIGGER fail BEFORE INSERT ON notes
    BEGIN SELECT RAISE(ABORT, '${SECRET}'); END
  `);
  db.close();

  const response = await send("POST", "/notes", { body: { content: "Note" } });
  expect(response.status).toBe(500);
  expect(response.body).toEqual({ success: false, code: "INTERNAL", message: "Internal error" });

  // The log still says where it failed.
  const entry = logs.map((line) => JSON.parse(line)).find((log) => log.level === "error");
  expect(entry).toMatchObject({ event: "unexpected_error", code: "ERR_SQLITE_ERROR" });
  expect(entry.frames.join()).toContain("notes-repository.ts");
  expect(logs.join()).not.toContain(SECRET);
});

describe("logs", () => {
  it("have one JSON line per request, with the route pattern", async () => {
    const { send, logs } = await startTestServer();
    await send("POST", "/notes/7/archive");
    await expect.poll(() => logs.map((line) => JSON.parse(line))).toContainEqual({
      time: expect.any(String),
      level: "info",
      event: "request",
      method: "POST",
      route: "/notes/:id/archive",
      status: 404,
      durationMs: expect.any(Number),
    });
  });

  it("never have the token or the text of a note", async () => {
    const { send, logs, token, close } = await startTestServer();
    await send("POST", "/notes", { body: { content: SECRET, tags: [SECRET] } });
    await send("PATCH", "/notes/1", { body: { content: `${SECRET} edited` } });
    await send("GET", `/notes?q=${SECRET}`);
    await send("GET", `/${SECRET}?token=${token}`);
    await send("POST", "/notes", { body: `{"content": ${SECRET}` });
    await send("POST", "/notes", { body: { [SECRET]: SECRET } });
    await send("POST", "/pomodoros", { body: { task: SECRET } });
    await send("GET", "/notes", { headers: { authorization: `Bearer ${token}x` } });
    await close();

    // Proves that every request was logged before looking for the secrets.
    expect(logs.filter((line) => line.includes('"event":"request"'))).toHaveLength(8);
    expect(logs.join()).not.toContain(SECRET);
    expect(logs.join()).not.toContain(token);
  });
});
