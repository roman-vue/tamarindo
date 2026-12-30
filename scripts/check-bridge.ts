/**
 * Runs the stdio bridge with the packaged app, as an AI program would do it, and
 * measures it. Everything is in a temporary folder: it never opens the real data.
 * Use it in Windows with
 * "npm run package:win -- --dir && node scripts/check-bridge.ts dist/package/win-unpacked/Tamarindo.exe".
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const PORT = 4798;
const CONNECTIONS = 10;
const URL = `http://127.0.0.1:${PORT}/mcp`;
const TOOLS = [
  "create_note",
  "current_state",
  "day_summary",
  "finish_pomodoro",
  "overtime_report",
  "search_notes",
  "start_pomodoro",
];

const packaged = process.argv[2];
if (!packaged) throw new Error("Usage: node scripts/check-bridge.ts <packaged program>");
const root = mkdtempSync(join(tmpdir(), "tamarindo-bridge-"));
// A user name with accents is in both paths.
const data = join(root, "Datos de Román ñ");
const programs = join(root, "Programas de Román");
const executable = join(programs, basename(packaged));
const bridge = join(programs, "resources", "app.asar", "dist", "build", "bridge", "main.js");

let stopApp: (() => Promise<void>) | undefined;
const clients = new Set<Client>();

async function main(): Promise<void> {
  mkdirSync(data);
  cpSync(dirname(resolve(packaged!)), programs, { recursive: true, verbatimSymlinks: true });

  await startApp();
  await enableWorkday();
  const tokenFile = findFile("mcp-token");

  const times: number[] = [];
  for (let i = 0; i < CONNECTIONS; i++) {
    const { client, ms } = await connect(tokenFile, i % 2 === 0 ? "legacy" : "modern");
    times.push(ms);
    await client.close();
  }
  ok(`connects ${CONNECTIONS} times, with both protocols`);

  const { client, pid, errors } = await connect(tokenFile);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), TOOLS);
  ok("lists the 7 tools");

  const content = "Comprar café y piña 🍍";
  await callTool(client, "create_note", { content });
  const found = await callTool(client, "search_notes", { query: "cafe" });
  assert.ok(found.includes(content), "the note was not saved as it was written");
  ok("creates a note, with its accents");
  const memory = readMemory(pid);

  const wrongFile = join(root, "wrong token");
  writeFileSync(wrongFile, "x".repeat(43));
  const wrong = await connect(wrongFile);
  assert.equal((await wrong.client.listTools()).tools.length, TOOLS.length);
  await expectFailure(wrong.client, /did not accept the token/);
  await wrong.client.close();
  ok("accepts a wrong token, and explains it when a tool is used");

  await stopApp!();
  const closedAt = performance.now();
  await expectFailure(client, /Tamarindo is closed/);
  const closedMs = performance.now() - closedAt;
  const early = await connect(tokenFile, "auto");
  assert.equal((await early.client.listTools()).tools.length, TOOLS.length);
  await expectFailure(early.client, /Tamarindo is closed/);
  ok("connects with Tamarindo closed, and explains it when a tool is used");

  await startApp();
  for (const open of [client, early.client]) await callTool(open, "current_state", {});
  await early.client.close();
  ok("both work when Tamarindo opens, without connecting again");

  const endAt = performance.now();
  await client.close();
  const endMs = performance.now() - endAt;
  assert.ok(!isRunning(pid), "the bridge is still running");
  // The client waits 2 s before it ends the process by force.
  assert.ok(endMs < 1900, "the bridge did not end by itself");
  assert.deepEqual(errors, []);
  ok("ends by itself, and only wrote MCP messages");

  const sorted = times.toSorted((a, b) => a - b);
  const ms = (value: number) => `${Math.round(value)} ms`;
  console.log(`\nSystem: ${process.platform} ${process.arch}`);
  console.log(`Memory of the bridge: ${memory}`);
  console.log(
    `From starting the program to connected: median ${ms(sorted[sorted.length >> 1]!)}, ` +
      `first ${ms(times[0]!)}, slowest ${ms(sorted.at(-1)!)}`,
  );
  console.log(`Error with Tamarindo closed: ${ms(closedMs)}. End of the bridge: ${ms(endMs)}`);
}

async function startApp(): Promise<void> {
  const child = spawn(executable, [], {
    stdio: "ignore",
    env: { ...process.env, TAMARINDO_DATA_DIR: data, TAMARINDO_PORT: String(PORT) },
  });
  const exited = once(child, "exit");
  stopApp = async () => {
    stopApp = undefined;
    child.kill();
    await exited;
  };
  const deadline = Date.now() + 60_000;
  for (;;) {
    const open = await fetch(`http://127.0.0.1:${PORT}/health`).then(({ ok }) => ok, () => false);
    if (child.exitCode !== null) throw new Error(`Tamarindo ended with code ${child.exitCode}`);
    if (open) return;
    if (Date.now() > deadline) throw new Error("Tamarindo did not open");
    await sleep(100);
  }
}

/** The tool of the overtime only exists while the workday is tracked. */
async function enableWorkday(): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${PORT}/settings/workday/enable`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${readFileSync(findFile("token"), "utf8")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ schedule: [{ weekday: 1, startTime: "07:30", endTime: "17:00" }] }),
  });
  assert.equal(response.status, 200);
}

function findFile(prefix: string): string {
  return join(data, readdirSync(data).find((name) => name.startsWith(prefix))!);
}

async function connect(tokenFile: string, era: "modern" | "legacy" | "auto" = "legacy") {
  const errors: string[] = [];
  const transport = new StdioClientTransport({
    command: executable,
    args: [bridge, URL, tokenFile],
    env: { ELECTRON_RUN_AS_NODE: "1" },
    stderr: "pipe",
  });
  transport.stderr!.on("data", (chunk) => errors.push(String(chunk)));
  const client = new Client(
    { name: "tamarindo-check", version: "1.0.0" },
    { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : era } },
  );
  // Also anything in stdout that is not a message.
  client.onerror = (error) => errors.push(error.message);
  clients.add(client);
  const start = performance.now();
  await client.connect(transport);
  return { client, errors, ms: performance.now() - start, pid: transport.pid! };
}

async function callTool(client: Client, name: string, input: Record<string, unknown>) {
  const { content, isError } = await client.callTool({ name, arguments: input });
  const [block] = content;
  assert.ok(!isError && block?.type === "text", `${name} failed`);
  return block.text;
}

async function expectFailure(client: Client, reason: RegExp): Promise<void> {
  const { content, isError } = await client.callTool({ name: "current_state", arguments: {} });
  const [block] = content;
  assert.ok(isError && block?.type === "text", "the tool did not fail");
  assert.match(block.text, reason);
}

function readMemory(pid: number): string {
  const mb = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MB`;
  if (process.platform === "win32") {
    const command = `$p = Get-Process -Id ${pid}; "$($p.WorkingSet64) $($p.PrivateMemorySize64)"`;
    const output = execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
      encoding: "utf8",
    });
    const [total, own] = output.trim().split(" ").map(Number);
    return `${mb(total!)} in use (working set), ${mb(own!)} private`;
  }
  const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
  const read = (name: string) =>
    Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(rollup)![1]) * 1024;
  const own = read("Private_Clean") + read("Private_Dirty");
  return `${mb(read("Rss"))} in use (RSS), ${mb(own)} private`;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ok(text: string): void {
  console.log(`ok: ${text}`);
}

try {
  await main();
} finally {
  for (const client of clients) await client.close().catch(() => {});
  await stopApp?.();
  // In Windows, the other processes of the app need a moment to leave their files.
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
