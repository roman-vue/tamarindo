/**
 * Connects the real Claude Code, Codex and OpenCode to the packaged app, with the
 * same code as the app. Their settings go in a temporary folder and no account is
 * needed. Tamarindo stays closed: the bridge has to accept the connection anyway.
 * The second argument is the folder where npm installed the three programs.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createAiClients, readClaudeAnswer } from "../src/desktop/ai-clients/ai-clients.ts";
import { cleanEnvironment, createRunner, findProgram } from "../src/desktop/ai-clients/run-command.ts";
import type { AiClientId, AiConnectionState } from "../src/desktop/panel-contract.ts";

const [packaged, installed] = process.argv.slice(2);
if (!packaged || !installed) {
  throw new Error("Usage: node scripts/check-ai-clients.ts <packaged program> <folder>");
}
const name = "tamarindo";
const url = "http://127.0.0.1:4797/mcp";
const root = mkdtempSync(join(tmpdir(), "tamarindo-ai-"));
// A user name with accents, spaces and a quote.
const home = join(root, "Román O'Neil ñ");
const cwd = join(home, "data");
const program = resolve(packaged);
const script = join(dirname(program), "resources", "app.asar", "dist", "build", "bridge", "main.js");
const bridge = { program, script };

const system = cleanEnvironment(process.env);
const env = {
  ...system,
  PATH: [resolve(installed), system["PATH"]].join(process.platform === "win32" ? ";" : ":"),
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "AppData", "Roaming"),
  LOCALAPPDATA: join(home, "AppData", "Local"),
  XDG_CONFIG_HOME: join(home, ".config"),
  CLAUDE_CONFIG_DIR: join(home, ".claude"),
  CODEX_HOME: join(home, ".codex"),
};
let tokenFile = join(cwd, "mcp-token");
const ai = createAiClients({ name, url, bridge, home, cwd, env, tokenFile: async () => tokenFile });

async function main(): Promise<void> {
  for (const folder of [cwd, env.APPDATA, env.LOCALAPPDATA, env.CLAUDE_CONFIG_DIR, env.CODEX_HOME]) {
    mkdirSync(folder, { recursive: true });
  }
  writeFileSync(tokenFile, "x".repeat(43));
  // Claude Code only tries the connection from a folder that the user trusts.
  const trusted = { hasTrustDialogAccepted: true };
  const projects = { [cwd]: trusted, [cwd.replaceAll("\\", "/")]: trusted };
  writeFileSync(join(env.CLAUDE_CONFIG_DIR, ".claude.json"), JSON.stringify({ projects }));

  for (const client of ["claude-code", "codex"] as const) {
    await expectState(client, "none");
    await change(client, "connect");
    await expectState(client, "working");
    if (client === "claude-code") await checkClaude();

    tokenFile = join(cwd, `mcp-token-${client}`);
    writeFileSync(tokenFile, "y".repeat(43));
    await expectState(client, "other");
    await change(client, "connect");
    await expectState(client, "working");
    await change(client, "disconnect");
    await expectState(client, "none");
    console.log(`ok: ${client} connects, replaces and disconnects`);
  }

  if (process.platform !== "win32") return;
  for (const [client, step, state] of [
    ["claude-code", 1, "working"],
    ["codex", 1, "working"],
    ["opencode", 0, "found"],
  ] as const) {
    const { code } = (await ai.steps(client))[step]!;
    const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", code!];
    execFileSync("powershell.exe", args, { cwd, env, stdio: ["ignore", "ignore", "inherit"] });
    await expectState(client, state);
    console.log(`ok: the step of ${client} works in PowerShell`);
  }
}

async function expectState(id: AiClientId, state: AiConnectionState): Promise<void> {
  const client = (await ai.list()).find((found) => found.id === id)!;
  assert.ok(client.installed, `${id} was not found`);
  assert.equal(client.connection, state, `the connection of ${id}`);
}

async function change(client: AiClientId, action: "connect" | "disconnect"): Promise<void> {
  await ai.confirm((await ai.plan({ client, action })).id);
}

/** Its own answer: it started the bridge and connected. */
async function checkClaude(): Promise<void> {
  const claude = findProgram("claude", { env, home })!;
  const answer = await createRunner({ cwd, env })(claude, ["mcp", "get", name]);
  const { connection, tried } = readClaudeAnswer(answer, { name, url, tokenFile, bridge });
  assert.deepEqual({ connection, tried }, { connection: "working", tried: true }, answer.output);
  console.log("ok: Claude Code started the bridge and connected, with Tamarindo closed");
}

try {
  await main();
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
