import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AiClientError,
  createAiClients,
  readClaudeAnswer,
  readOpenCodeList,
} from "../../src/desktop/ai-clients/ai-clients.ts";
import {
  claudeCommands,
  codexSteps,
  describeCommand,
  openCodeSteps,
} from "../../src/desktop/ai-clients/commands.ts";
import {
  cleanEnvironment,
  createRunner,
  findProgram,
} from "../../src/desktop/ai-clients/run-command.ts";
import { createFakePrograms, FAKE_CLAUDE } from "../helpers/fake-programs.ts";
import { createTempFolder, startTestServer } from "../helpers/test-server.ts";

// The fake programs are shell scripts, and connecting an AI does not work on Windows yet.
const isWindows = process.platform === "win32";
const onUnix = { describe: describe.skipIf(isWindows), it: it.skipIf(isWindows) };

const OLD_URL = "http://127.0.0.1:4781/mcp";
const TARGET = {
  name: "tamarindo",
  url: "http://127.0.0.1:4780/mcp",
  tokenFile: "/home/o'neil/my data/mcp-token",
};

async function setup() {
  const server = await startTestServer();
  const programs = createFakePrograms();
  const onFailure = vi.fn();
  const url = `http://127.0.0.1:${server.port}/mcp`;
  const access = async () => (await server.send("GET", "/mcp-access")).body.data;
  const ai = createAiClients({
    name: "tamarindo",
    url,
    tokenFile: async () => (await access()).tokenFile,
    env: programs.env,
    home: programs.home,
    cwd: server.dataDir,
    onFailure,
    retryMs: 1,
  });
  const connection = async (id: string) =>
    (await ai.list()).find((client) => client.id === id)!.connection;
  return { server, programs, onFailure, url, ai, connection };
}

async function withClaude(current?: { url: string; status?: string }) {
  const context = await setup();
  context.programs.install("claude", FAKE_CLAUDE);
  if (current) {
    context.programs.write("url", current.url);
    context.programs.write("status", current.status ?? "✘ Failed to connect");
  }
  return context;
}

const problem = (name: string) => new AiClientError(name as never);
/** Only the calls that change something. */
const changes = (calls: string[][]) => calls.filter((args) => args[1] !== "get");

onUnix.describe("programs", () => {
  it("says which ones are there", async () => {
    const { ai, programs } = await setup();
    expect((await ai.list()).map(({ id, installed }) => [id, installed])).toEqual([
      ["claude-code", false],
      ["opencode", false],
      ["codex", false],
    ]);
    programs.install("claude", FAKE_CLAUDE);
    programs.install("codex", `echo "Error: No MCP server named 'tamarindo' found." >&2; exit 1`);
    expect(await ai.list()).toEqual([
      { id: "claude-code", name: "Claude Code", installed: true, connection: "none", canConnect: true },
      { id: "opencode", name: "OpenCode", installed: false, connection: "none", canConnect: false },
      { id: "codex", name: "Codex", installed: true, connection: "none", canConnect: false },
    ]);
  });

  it("finds one that is not in the PATH of the desktop", () => {
    const home = createTempFolder();
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    const path = join(home, ".local/bin/tamarindo-fake");
    writeFileSync(path, "", { mode: 0o644 });
    const find = () => findProgram("tamarindo-fake", { env: { PATH: "/usr/bin" }, home });
    expect(find()).toBeNull();
    writeFileSync(join(home, ".local/bin/tamarindo-fake2"), "", { mode: 0o755 });
    expect(findProgram("tamarindo-fake2", { env: {}, home })).toBe(`${path}2`);
  });

  it("finds an old connection of OpenCode and Codex", async () => {
    const { ai, programs, connection } = await setup();
    programs.install("opencode", "exit 0");
    programs.install("codex", "exit 0");
    expect(await connection("codex")).toBe("found");
    expect(await connection("opencode")).toBe("none");
    const folder = join(programs.home, ".config/opencode");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "opencode.jsonc"), `{ // mine\n "mcp": { "tamarindo" : {} } }`);
    expect(await connection("opencode")).toBe("found");
    // Its list starts all the servers of the user: not just for opening the settings.
    await ai.list();
    expect(programs.calls("opencode")).toEqual([]);
  });
});

onUnix.describe("Claude Code", () => {
  it("connects with its own command, after the user sees it", async () => {
    const { ai, programs, server, url, connection } = await withClaude();
    const plan = await ai.plan("connect");
    expect(changes(programs.calls("claude"))).toEqual([]);
    expect(plan).toMatchObject({ replaces: false, currentUrl: null });

    await ai.confirm(plan.id);
    const ran = changes(programs.calls("claude"));
    expect(ran.map((args) => describeCommand("claude", args))).toEqual(plan.commands);
    expect(ran).toEqual([
      ["mcp", "add-json", "--scope", "user", "tamarindo", expect.any(String)],
    ]);
    expect(await connection("claude-code")).toBe("working");

    // The helper, run like Claude Code does, gives the header of this server.
    const { headersHelper, url: savedUrl } = JSON.parse(programs.read("json"));
    expect(savedUrl).toBe(url);
    expect(JSON.parse(execFileSync("/bin/sh", ["-c", headersHelper], { encoding: "utf8" }))).toEqual(
      { Authorization: `Bearer ${server.mcpToken}` },
    );
  });

  it("asks before it replaces, and removes the old one first", async () => {
    const { ai, programs, url } = await withClaude({ url: OLD_URL });
    const plan = await ai.plan("connect");
    expect(plan).toMatchObject({ replaces: true, currentUrl: OLD_URL });
    expect(plan.commands).toHaveLength(2);
    expect(programs.read("url")).toBe(OLD_URL);
    await ai.confirm(plan.id);
    expect(changes(programs.calls("claude")).map(([, command]) => command)).toEqual([
      "remove",
      "add-json",
    ]);
    expect(programs.read("url")).toBe(url);
  });

  it("runs a plan once, and only the last one", async () => {
    const { ai, programs } = await withClaude();
    const first = await ai.plan("connect");
    const second = await ai.plan("connect");
    await expect(ai.confirm(first.id)).rejects.toEqual(problem("aiChanged"));
    await expect(ai.confirm(second.id)).rejects.toEqual(problem("aiChanged"));
    const third = await ai.plan("connect");
    await ai.confirm(third.id);
    await expect(ai.confirm(third.id)).rejects.toEqual(problem("aiChanged"));
    expect(changes(programs.calls("claude"))).toHaveLength(1);
  });

  it.each([
    ["another connection appeared", (p: any) => (p.write("url", OLD_URL), p.write("status", "✘"))],
    ["the program stopped working", (p: any) => p.write("fail", "get")],
    ["the token changed", (_p: any, s: any) => s.send("POST", "/mcp-access/change-token")],
  ])("changes nothing if %s meanwhile", async (_name, happen) => {
    const { ai, programs, server } = await withClaude();
    const plan = await ai.plan("connect");
    await happen(programs, server);
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiChanged"));
    expect(changes(programs.calls("claude"))).toEqual([]);
  });

  it("says that the old one is gone when only the second step fails", async () => {
    const { ai, programs, onFailure, connection } = await withClaude({ url: OLD_URL });
    programs.write("fail", "add-json");
    const plan = await ai.plan("connect");
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiReplaceFailed"));
    expect(await connection("claude-code")).toBe("none");
    expect(onFailure.mock.calls).toEqual([["claude", "add-json", 1]]);
  });

  it("does not add anything when the old one cannot be removed", async () => {
    const { ai, programs } = await withClaude({ url: OLD_URL });
    programs.write("fail", "remove");
    const plan = await ai.plan("connect");
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiConnectFailed"));
    expect(programs.read("url")).toBe(OLD_URL);
    expect(changes(programs.calls("claude")).map(([, command]) => command)).toEqual(["remove"]);
  });

  it("disconnects only this connection", async () => {
    const { ai, programs, connection } = await withClaude({ url: OLD_URL });
    const plan = await ai.plan("disconnect");
    expect(plan.commands).toEqual(["claude mcp remove --scope user tamarindo"]);
    await ai.confirm(plan.id);
    expect(await connection("claude-code")).toBe("none");
    await expect(ai.plan("disconnect")).rejects.toEqual(problem("aiChanged"));
  });

  it("does not touch a connection that is not of the user", async () => {
    const { ai, programs, connection } = await withClaude({ url: OLD_URL });
    programs.write("scope", "Local config (private to you in this project)");
    expect(await connection("claude-code")).toBe("unknown");
    await expect(ai.plan("connect")).rejects.toEqual(problem("aiNotReady"));
  });

  it("stops being connected after a change of token", async () => {
    const { ai, programs, server } = await withClaude();
    await ai.confirm((await ai.plan("connect")).id);
    const { headersHelper } = JSON.parse(programs.read("json"));
    await server.send("POST", "/mcp-access/change-token");
    const header = execFileSync("/bin/sh", ["-c", headersHelper], { encoding: "utf8", stdio: "pipe" });
    expect(JSON.parse(header)).toEqual({ Authorization: "Bearer " });
  });
});

onUnix.describe("test of a connection", () => {
  it("makes a real request, which is not a use by an AI", async () => {
    const { ai, server, programs } = await withClaude();
    expect(await ai.test("claude-code")).toEqual({ tools: 6, client: "missing" });
    await ai.confirm((await ai.plan("connect")).id);
    expect(await ai.test("claude-code")).toEqual({ tools: 6, client: "connected" });
    programs.write("status", "✘ Failed to connect");
    expect(await ai.test("claude-code")).toEqual({ tools: 6, client: "failed" });
    expect(server.logs.some((line) => line.includes('"/mcp"'))).toBe(true);
    expect((await server.send("GET", "/mcp-access")).body.data.lastUsedAt).toBeNull();
  });

  it("reads the token from the file, like an AI", async () => {
    const { ai, server } = await withClaude();
    writeFileSync(join(server.dataDir, "mcp-token"), "x".repeat(43));
    expect(await ai.test("claude-code")).toEqual({ tools: null, client: "unchecked" });
  });

  it("tries again while OpenCode 2 starts, only if the connection should be there", async () => {
    const { ai, programs } = await setup();
    programs.install(
      "opencode",
      `[ -f "$STATE/up" ] && echo "✓ tamarindo  connected" || echo "No MCP servers configured"\ntouch "$STATE/up"`,
    );
    expect((await ai.test("opencode")).client).toBe("missing");
    expect(programs.calls("opencode")).toHaveLength(1);
    const folder = join(programs.home, ".config/opencode");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "opencode.json"), `{"mcp":{"tamarindo":{}}}`);
    execFileSync("rm", [join(programs.state, "up")]);
    expect((await ai.test("opencode")).client).toBe("connected");
  });

  it("does not say that Codex works, because it cannot know it", async () => {
    const { ai, programs } = await setup();
    programs.install("codex", "exit 0");
    expect(await ai.test("codex")).toEqual({ tools: 6, client: "unchecked" });
  });
});

onUnix.describe("steps to copy", () => {
  it("depend on what this OpenCode accepts", async () => {
    const { ai, programs } = await setup();
    const code = async () => (await ai.steps("opencode"))[0]!.code!;
    expect(JSON.parse(await code())).toHaveProperty("mcp.tamarindo.headers.Authorization");
    programs.install("opencode", `echo "  --url  URL for a remote MCP server"`);
    expect(await code()).toMatch(/^opencode mcp add tamarindo --url http/);
    programs.install("opencode", `echo "  --url string"; echo "  --global  Write to the global config"`);
    expect(await code()).toMatch(/^opencode mcp add tamarindo --global --url http/);
  });

  it("read the file in a folder with spaces and quotes", () => {
    const tokenFile = join(createTempFolder(), "o'neil's $HOME data");
    writeFileSync(tokenFile, "the-token");
    const { headersHelper } = JSON.parse(claudeCommands({ ...TARGET, tokenFile }).add.at(-1)!);
    const header = execFileSync("/bin/sh", ["-c", headersHelper], { encoding: "utf8" });
    expect(JSON.parse(header)).toEqual({ Authorization: "Bearer the-token" });
  });

  it("survive a shell when the folder has spaces and quotes", () => {
    const { add } = claudeCommands(TARGET);
    const command = describeCommand("printf '%s\\n'", add);
    expect(execFileSync("/bin/sh", ["-c", command], { encoding: "utf8" })).toBe(`${add.join("\n")}\n`);
    expect(codexSteps(TARGET)[0]!.code).toContain("http_headers_helper = '''printf");
    expect(openCodeSteps(TARGET, { url: false, global: false })[0]!.code).toContain(
      `Bearer {file:${TARGET.tokenFile}}`,
    );
  });
});

onUnix.it("never has the token in a plan, a step, an argument or the log", async () => {
  const { ai, programs, server, onFailure } = await withClaude({ url: OLD_URL });
  const shown: unknown[] = [await ai.list()];
  const plan = await ai.plan("connect");
  await ai.confirm(plan.id);
  shown.push(plan, await ai.test("claude-code"), programs.calls("claude"));
  for (const id of ["claude-code", "opencode", "codex"] as const) shown.push(await ai.steps(id));
  programs.write("fail", "remove");
  await ai.confirm((await ai.plan("disconnect")).id).catch((error) => shown.push(String(error.stack)));
  const text = JSON.stringify([shown, onFailure.mock.calls, server.logs]);
  for (const secret of [server.token, server.mcpToken, "secret-in-the-output", "do-not-log"]) {
    expect(text).not.toContain(secret);
  }
});

describe("answers of the programs", () => {
  const answer = (url: string, status: string) =>
    ({ exitCode: 0, output: `t:\n  Scope: User config (x)\n  Status: ${status}\n  URL: ${url}\n` });

  it("only works with this address", () => {
    const read = (url: string, status: string) => readClaudeAnswer(answer(url, status), TARGET.url);
    expect(read(TARGET.url, "✔ Connected").connection).toBe("working");
    expect(read(OLD_URL, "✔ Connected").connection).toBe("other");
    expect(read(TARGET.url, "✘ Failed to connect").connection).toBe("other");
  });

  it("hides what an address may have inside", () => {
    const { url } = readClaudeAnswer(answer("https://me:pass@x.test/mcp?key=1", "✔"), TARGET.url);
    expect(url).toBe("https://x.test/mcp");
  });

  it("does not take a broken program for a missing connection", () => {
    for (const exitCode of [1, null]) {
      expect(readClaudeAnswer({ exitCode, output: "Crash" }, TARGET.url).connection).toBe("unknown");
    }
  });

  it("does not mix up names in the list of OpenCode", () => {
    const output = "●  ✓ tamarindo-dev connected\n●  ✗ tamarindo failed\n";
    expect(readOpenCodeList({ exitCode: 0, output }, "tamarindo")).toBe("failed");
    expect(readOpenCodeList({ exitCode: 0, output }, "tamarindo-dev")).toBe("connected");
    expect(readOpenCodeList({ exitCode: 0, output: "" }, "tamarindo")).toBe("missing");
  });
});

onUnix.describe("runner", () => {
  it("has no shell, so a text cannot become a command", async () => {
    const folder = createTempFolder();
    const run = createRunner({ cwd: folder, env: process.env });
    const text = "$(touch made); touch made & `touch made`";
    const { output } = await run("/usr/bin/env", ["printf", "%s", text]);
    expect(output).toContain(text);
    expect(() => readFileSync(join(folder, "made"))).toThrow("ENOENT");
  });

  it("stops a program that never ends or waits for an answer", async () => {
    const run = createRunner({ cwd: "/", env: process.env, timeoutMs: 200 });
    expect((await run("/usr/bin/env", ["sleep", "20"])).exitCode).toBeNull();
    expect((await run("/usr/bin/env", ["cat"])).exitCode).toBe(0);
    expect((await run("/does/not/exist", [])).exitCode).toBeNull();
  });

  it("leaves out what the AppImage adds", () => {
    const env = {
      APPDIR: "/tmp/.mount_x",
      APPIMAGE: "/x.AppImage",
      LD_LIBRARY_PATH: "/tmp/.mount_x/usr/lib:",
      PATH: "/tmp/.mount_x/usr/bin:/usr/bin",
      HOME: "/home/me",
    };
    expect(cleanEnvironment(env)).toEqual({ PATH: "/usr/bin", HOME: "/home/me" });
    expect(cleanEnvironment({ PATH: "/usr/bin", LD_LIBRARY_PATH: "/mine" })).toEqual({
      PATH: "/usr/bin",
      LD_LIBRARY_PATH: "/mine",
    });
  });
});
