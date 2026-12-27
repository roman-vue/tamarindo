import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { BackupError } from "../../src/db/backup.ts";
import { migrations } from "../../src/db/schema.ts";
import { readConfig } from "../../src/server/config.ts";
import { connectMcp } from "../helpers/mcp-client.ts";
import { createTempFolder, startTestServer, type TestServer } from "../helpers/test-server.ts";

// Sends the headers and half of the body, and waits until the server has them.
async function startSlowRequest({ port, token }: TestServer) {
  const agent = new Agent({ keepAlive: true });
  onTestFinished(() => agent.destroy());
  const body = '{"content":"Slow note"}';
  const req = request({
    host: "127.0.0.1",
    port,
    method: "POST",
    path: "/notes",
    agent,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "content-length": body.length,
      expect: "100-continue",
    },
  });
  const status = new Promise<number | undefined>((resolve, reject) => {
    req.once("response", (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.once("error", reject);
  });
  // The server answers "continue" once it has the headers.
  const received = new Promise((resolve) => req.once("continue", resolve));
  req.flushHeaders();
  await received;
  req.write(body.slice(0, 10));
  return { status, finish: () => req.end(body.slice(10)) };
}

describe("closing", () => {
  it("waits for an active request, saves it and closes the database", async () => {
    const closeDatabase = vi.spyOn(DatabaseSync.prototype, "close");
    onTestFinished(() => closeDatabase.mockRestore());
    const server = await startTestServer({ graceMs: 60_000 });
    const slow = await startSlowRequest(server);
    const closed = server.close();
    slow.finish();
    expect(await slow.status).toBe(201);

    // Far below the 60 seconds: the kept-alive connection must not delay it.
    const start = performance.now();
    await closed;
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(closeDatabase).toHaveBeenCalledOnce();

    const db = new DatabaseSync(join(server.dataDir, "tamarindo.db"));
    onTestFinished(() => db.close());
    expect(db.prepare("SELECT content FROM notes").all()).toMatchObject([
      { content: "Slow note" },
    ]);
  });

  it("cuts a request that never ends", async () => {
    const server = await startTestServer({ graceMs: 50 });
    const slow = await startSlowRequest(server);
    const failed = expect(slow.status).rejects.toThrow();
    await server.close();
    await failed;
  });

  // An open stream has no end of its own, so it would use the whole 60 seconds.
  it("is not delayed by an MCP client that subscribes to changes", async () => {
    const server = await startTestServer({ graceMs: 60_000 });
    const { client } = await connectMcp(server);
    const subscription = await client.listen({ toolsListChanged: true });
    onTestFinished(() => subscription.close());
    expect(subscription.honoredFilter).toEqual({});

    const start = performance.now();
    await server.close();
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("stops listening and can be called twice", async () => {
    const { close, port, logs } = await startTestServer();
    await Promise.all([close(), close()]);
    await close();
    expect(logs.filter((line) => line.includes("server_stopped"))).toHaveLength(1);
    const error = await new Promise<NodeJS.ErrnoException>((resolve) => {
      connect(port, "127.0.0.1").once("error", resolve);
    });
    expect(error.code).toBe("ECONNREFUSED");
  });
});

it("logs the port and the data folder when it starts", async () => {
  const { logs, port, dataDir } = await startTestServer();
  expect(JSON.parse(logs[0]!)).toMatchObject({
    event: "server_started",
    host: "127.0.0.1",
    port,
    dataDir,
  });
});

it("fails on a port in use, without touching the data folder", async () => {
  const { port } = await startTestServer();
  const dataDir = createTempFolder();
  await expect(startTestServer({ port, dataDir })).rejects.toThrow(/EADDRINUSE/);
  expect(existsSync(join(dataDir, "tamarindo.db"))).toBe(false);
  expect(existsSync(join(dataDir, "token"))).toBe(false);
});

it("does not start on an old database that it cannot copy, and frees the port", async () => {
  const dataDir = createTempFolder();
  const db = new DatabaseSync(join(dataDir, "tamarindo.db"));
  db.exec(`${migrations[0]}; PRAGMA user_version = 1`);
  db.close();
  // The clock is fixed, so the name of the unfinished copy is already taken.
  const taken = "tamarindo-v1-2026-12-21T15-00-00-000Z.db.tmp";
  writeFileSync(join(dataDir, taken), "");
  const { port, close } = await startTestServer();
  await close();
  await expect(startTestServer({ dataDir, port })).rejects.toThrow(BackupError);

  const old = new DatabaseSync(join(dataDir, "tamarindo.db"));
  expect(old.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
  old.close();
  // The failed start left nothing behind, so the same port and data work now.
  await startTestServer({ dataDir, port });
  expect(readdirSync(dataDir)).toContain("tamarindo-v1-2026-12-21T15-00-00-000Z.db");
});

describe("configuration", () => {
  const read = (env: NodeJS.ProcessEnv, dev = false) =>
    readConfig({ env, dev, platform: "linux", home: "/home/user" });

  it("uses another folder in development", () => {
    expect(read({}).dataDir).toBe(join("/home/user/.local/share/tamarindo"));
    expect(read({}, true).dataDir).toBe(join("/home/user/.local/share/tamarindo-dev"));
    expect(read({ XDG_DATA_HOME: "/data" }, true).dataDir).toBe(join("/data/tamarindo-dev"));
  });

  it("uses another port in development", () => {
    expect(read({}).port).toBe(4780);
    expect(read({}, true).port).toBe(4781);
    expect(read({ TAMARINDO_PORT: "5000" }, true).port).toBe(5000);
  });

  it("can change the port, the folder and the allowed origins", () => {
    expect(
      read({
        TAMARINDO_PORT: "5000",
        TAMARINDO_DATA_DIR: "/tmp/other",
        TAMARINDO_ALLOWED_ORIGINS: "http://localhost:5173, https://app.example",
      }),
    ).toEqual({
      port: 5000,
      dataDir: resolve("/tmp/other"),
      allowedOrigins: ["http://localhost:5173", "https://app.example"],
    });
  });

  it.each([
    { TAMARINDO_PORT: "abc" },
    { TAMARINDO_PORT: "80" },
    { TAMARINDO_PORT: "70000" },
    { TAMARINDO_ALLOWED_ORIGINS: "*" },
    { TAMARINDO_ALLOWED_ORIGINS: "null" },
    { TAMARINDO_ALLOWED_ORIGINS: "http://localhost:5173/" },
  ])("rejects %o", (env) => {
    expect(() => read(env)).toThrow(/TAMARINDO_/);
  });
});
