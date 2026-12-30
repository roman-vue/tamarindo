import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { Client, SUPPORTED_PROTOCOL_VERSIONS } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { runBridge } from "../src/bridge/bridge.ts";
import { LEGACY_VERSIONS } from "../src/bridge/offline.ts";
import { TOOLS } from "../src/bridge/tools.ts";
import { createTempFolder, startTestServer } from "./helpers/test-server.ts";

const MAIN = resolve("src/bridge/main.ts");
const LIST_TOOLS = { jsonrpc: "2.0", id: 1, method: "tools/list" };
const USE_TOOL = {
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "current_state", arguments: {} },
};
const FAKE_TOKEN = "x".repeat(43);
const CLOSED = "Tamarindo is closed. Open it and try again.";
const LIST_CHANGED = { jsonrpc: "2.0", method: "notifications/tools/list_changed" };
const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };

/** What the AI reads when a tool cannot be used. */
const readFailure = (answer: any): string => {
  expect(answer.result.isError).toBe(true);
  return answer.result.content[0].text;
};
const initialize = (protocolVersion: string) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "1" } },
});

const urlOf = (port: number) => `http://127.0.0.1:${port}/mcp`;
const tokenFileOf = (dataDir: string) =>
  join(dataDir, readdirSync(dataDir).find((file) => file.startsWith("mcp-token"))!);

/** The bridge inside the test, one line at a time. */
function startBridge(url: string, tokenFile: string, answerTimeoutMs?: number) {
  const input = new PassThrough();
  const output = new PassThrough({ encoding: "utf8" });
  const written: any[] = [];
  const waiting: (() => void)[] = [];
  output.on("data", (text: string) => {
    for (const line of text.trimEnd().split("\n")) written.push(JSON.parse(line));
    for (const wake of waiting.splice(0)) wake();
  });
  const ended = runBridge({
    url,
    tokenFile,
    input,
    output,
    ...(answerTimeoutMs !== undefined && { answerTimeoutMs }),
  });
  onTestFinished(() => void input.end());
  return {
    input,
    ended,
    written,
    async send(message: unknown) {
      const count = written.length;
      input.write(typeof message === "string" ? `${message}\n` : `${JSON.stringify(message)}\n`);
      while (written.length === count) await new Promise<void>((wake) => waiting.push(wake));
      return written[count];
    },
  };
}

/** Something else in the place of Tamarindo. */
async function startFakeServer(listener: Parameters<typeof createServer>[1]) {
  const server = createServer(listener!);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return urlOf((server.address() as AddressInfo).port);
}

function createTokenFile(content = FAKE_TOKEN): string {
  const path = join(createTempFolder(), "mcp-token");
  writeFileSync(path, content);
  return path;
}

// The real program, with the official client of the SDK.
describe.each(["modern", "legacy"] as const)("with the %s protocol", (era) => {
  it("lists the tools and creates a note", async () => {
    const server = await startTestServer();
    const client = new Client(
      { name: "tamarindo-tests", version: "1.0.0" },
      { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } },
    );
    onTestFinished(() => client.close());
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MAIN, urlOf(server.port), tokenFileOf(server.dataDir)],
      }),
    );

    expect(client.getProtocolEra()).toBe(era);
    expect((await client.listTools()).tools).toHaveLength(6);
    const content = "Comprar café\ny piña 🍍";
    await client.callTool({ name: "create_note", arguments: { content } });
    const { body } = await server.send("GET", "/notes");
    expect(body.data).toMatchObject([{ content }]);
  });
});

describe("while Tamarindo is closed", () => {
  it("connects with the official client, explains it, and works when it opens", async () => {
    const first = await startTestServer();
    const { port, dataDir } = first;
    await first.close();
    const listChanged = vi.fn();
    const client = new Client(
      { name: "tamarindo-tests", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    client.setNotificationHandler("notifications/tools/list_changed", () => listChanged());
    onTestFinished(() => client.close());
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MAIN, urlOf(port), tokenFileOf(dataDir)],
      }),
    );
    expect((await client.listTools()).tools).toHaveLength(7);
    const use = () => client.callTool({ name: "current_state", arguments: {} });
    expect(await use()).toMatchObject({ isError: true, content: [{ text: CLOSED }] });
    expect(listChanged).not.toHaveBeenCalled();

    await startTestServer({ port, dataDir });
    expect((await use()).isError).toBeFalsy();
    await vi.waitFor(() => expect(listChanged).toHaveBeenCalledTimes(1));
    expect((await client.listTools()).tools).toHaveLength(6);
  });

  it("says it with each tool, and works again in the same process", async () => {
    const first = await startTestServer();
    const { port, dataDir } = first;
    const bridge = startBridge(urlOf(port), tokenFileOf(dataDir));
    expect((await bridge.send(LIST_TOOLS)).result.tools).toHaveLength(6);

    await first.close();
    for (const id of [2, "three"]) {
      const answer = await bridge.send({ ...USE_TOOL, id });
      expect(answer.id).toBe(id);
      expect(readFailure(answer)).toBe(CLOSED);
    }
    expect(await bridge.send({ jsonrpc: "2.0", id: 4, method: "ping" })).toMatchObject({
      result: {},
    });
    expect(await bridge.send({ jsonrpc: "2.0", id: 5, method: "prompts/list" })).toMatchObject({
      error: { message: CLOSED },
    });

    await startTestServer({ port, dataDir });
    expect((await bridge.send({ ...USE_TOOL, id: 6 })).result.isError).toBeFalsy();
  });

  it("only says that the list changed to an AI that got the fixed one", async () => {
    const first = await startTestServer();
    const { port, dataDir } = first;
    const bridge = startBridge(urlOf(port), tokenFileOf(dataDir));
    // This connection was accepted by the server, which said that the list does not change.
    await bridge.send(initialize("2025-06-18"));
    await first.close();
    await bridge.send(LIST_TOOLS);
    const second = await startTestServer({ port, dataDir });
    await bridge.send(USE_TOOL);
    await second.close();
    expect(bridge.written).not.toContainEqual(LIST_CHANGED);

    // And this one by the bridge.
    await bridge.send(initialize("2025-06-18"));
    await bridge.send(LIST_TOOLS);
    await startTestServer({ port, dataDir });
    await bridge.send(USE_TOOL);
    await bridge.send(USE_TOOL);
    expect(bridge.written.filter(({ method }) => method === LIST_CHANGED.method)).toHaveLength(1);
  });

  it("has the same tools as the server", async () => {
    const server = await startTestServer();
    await server.send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
    const bridge = startBridge(urlOf(server.port), tokenFileOf(server.dataDir));
    // If this fails, copy the list of the server to src/bridge/tools.ts.
    expect(TOOLS).toEqual((await bridge.send(LIST_TOOLS)).result.tools);
  });

  it("accepts the same versions as the server, with the same words", async () => {
    expect(LEGACY_VERSIONS).toEqual(SUPPORTED_PROTOCOL_VERSIONS);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const server = await startTestServer({ timeZone });
    const versions = [...LEGACY_VERSIONS, "1999-01-01"];
    const bridge = startBridge(urlOf(server.port), tokenFileOf(server.dataDir));
    const ask = async () => {
      const answers = [];
      for (const version of versions) answers.push((await bridge.send(initialize(version))).result);
      return answers;
    };
    const open = await ask();
    await server.close();
    const capabilities = { tools: { listChanged: true } };
    expect(await ask()).toEqual(open.map((result) => ({ ...result, capabilities })));
  });

  it("keeps a connection of the newer protocol that was already open", async () => {
    const server = await startTestServer();
    const client = new Client(
      { name: "tamarindo-tests", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    onTestFinished(() => client.close());
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MAIN, urlOf(server.port), tokenFileOf(server.dataDir)],
      }),
    );
    await server.close();
    expect((await client.listTools()).tools).toHaveLength(7);
    const answer = await client.callTool({ name: "current_state", arguments: {} });
    expect(answer).toMatchObject({ isError: true, content: [{ text: CLOSED }] });
  });
});

it("explains a wrong token without showing it", async () => {
  const server = await startTestServer();
  const bridge = startBridge(urlOf(server.port), createTokenFile());
  await bridge.send(initialize("2025-06-18"));
  expect((await bridge.send(LIST_TOOLS)).result.tools).toHaveLength(7);
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not accept the token");
  expect(JSON.stringify(bridge.written)).not.toContain(FAKE_TOKEN);
});

it("stops working after a change of token", async () => {
  const server = await startTestServer();
  const bridge = startBridge(urlOf(server.port), tokenFileOf(server.dataDir));
  await server.send("POST", "/mcp-access/change-token");
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not accept the token");
});

it("never sends a file that is not a token", async () => {
  let requests = 0;
  const url = await startFakeServer((_req, res) => {
    requests++;
    res.end();
  });
  const tokenFile = createTokenFile("something private\nin two lines");
  const bridge = startBridge(url, tokenFile);
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not accept the token");
  rmSync(tokenFile);
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not accept the token");
  expect(requests).toBe(0);
});

it("does not wait forever for an answer", async () => {
  const url = await startFakeServer(() => {});
  const bridge = startBridge(url, createTokenFile(), 50);
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not answer");
});

it("connects soon even if Tamarindo is frozen", async () => {
  const bridge = startBridge(await startFakeServer(() => {}), createTokenFile());
  const start = performance.now();
  const answer = await bridge.send(initialize("2025-06-18"));
  expect(answer.result.serverInfo.name).toBe("tamarindo");
  // The AI programs give up after about 10 s, and this is only the first message.
  expect(performance.now() - start).toBeLessThan(4_500);
});

it("answers when Tamarindo closes in the middle of an answer", async () => {
  const url = await startFakeServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write('data: {"jsonrpc":', () => res.destroy());
  });
  const bridge = startBridge(url, createTokenFile());
  expect(readFailure(await bridge.send(USE_TOOL))).toContain("did not answer");
});

it("passes each message of a stream, even in pieces", async () => {
  const progress = { jsonrpc: "2.0", method: "notifications/progress", params: { text: "ñ" } };
  const answer = { jsonrpc: "2.0", id: 1, result: {} };
  const url = await startFakeServer(async (_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const bytes = Buffer.from(
      `: hello\r\n\r\ndata: ${JSON.stringify(progress)}\n\nevent: message\ndata: ${JSON.stringify(answer)}\n\n`,
    );
    for (const byte of bytes) {
      res.write(Buffer.of(byte));
      await new Promise(setImmediate);
    }
    res.end();
  });
  const bridge = startBridge(url, createTokenFile());
  await bridge.send(LIST_TOOLS);
  while (bridge.written.length < 2) await new Promise(setImmediate);
  expect(bridge.written).toEqual([progress, answer]);
});

it("closes a cancelled request without an answer", async () => {
  let closed: Promise<unknown> | undefined;
  let arrived = () => {};
  const arrival = new Promise<void>((resolve) => (arrived = resolve));
  const url = await startFakeServer((_req, res) => {
    closed = once(res, "close");
    arrived();
  });
  const bridge = startBridge(url, createTokenFile());
  bridge.input.write(`${JSON.stringify(LIST_TOOLS)}\n`);
  await arrival;
  const params = { requestId: 1 };
  bridge.input.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params })}\n`,
  );
  await closed;
  expect(bridge.written).toEqual([]);
});

it("answers a line that is not a message, and nothing to a notification", async () => {
  const server = await startTestServer();
  const bridge = startBridge(urlOf(server.port), tokenFileOf(server.dataDir));
  expect(await bridge.send("not json")).toMatchObject({ id: null, error: { code: -32700 } });
  expect(await bridge.send([LIST_TOOLS])).toMatchObject({ id: null, error: { code: -32600 } });
  await server.close();
  bridge.input.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  await bridge.send(LIST_TOOLS);
  expect(bridge.written.map(({ id }) => id)).toEqual([null, null, 1]);
});

// JSON allows them, and they come in text pasted from the web. Some readers end a line there.
it.each(["\u2028", "\u2029"])("keeps a message with %j in one piece", async (separator) => {
  const server = await startTestServer();
  const bridge = startBridge(urlOf(server.port), tokenFileOf(server.dataDir));
  const content = `one${separator}two`;
  const params = { name: "create_note", arguments: { content } };
  const answer = await bridge.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params });
  expect(answer).toMatchObject({ id: 1, result: {} });
  expect((await server.send("GET", "/notes")).body.data).toMatchObject([{ content }]);
});

it("ends when the AI program closes the input, even with a request waiting", async () => {
  let arrived = () => {};
  const arrival = new Promise<void>((resolve) => (arrived = resolve));
  const url = await startFakeServer(() => arrived());
  const child = spawn(process.execPath, [MAIN, url, createTokenFile()], { stdio: "pipe" });
  onTestFinished(() => void child.kill());
  let printed = "";
  child.stdout.on("data", (chunk) => (printed += chunk));
  child.stderr.on("data", (chunk) => (printed += chunk));
  child.stdin.write(`${JSON.stringify(LIST_TOOLS)}\n`);
  await arrival;
  child.stdin.end();
  expect(await once(child, "close")).toEqual([0, null]);
  expect(printed).toBe("");
});

it.each([
  [["http://example.com/mcp", "file"]],
  [["http://127.0.0.1:4780@example.com/mcp", "file"]],
  [["http://127.0.0.1:4780/notes", "file"]],
  [["http://127.0.0.1:4780/mcp"]],
])("refuses to start with %j", async (args) => {
  const child = spawn(process.execPath, [MAIN, ...args], { stdio: "pipe" });
  let stdout = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  expect(await once(child, "close")).toEqual([1, null]);
  expect(stdout).toBe("");
});
