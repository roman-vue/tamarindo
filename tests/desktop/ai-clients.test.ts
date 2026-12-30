import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AiClientError,
  createAiClients,
  readClaudeAnswer,
  readCodexAnswer,
  readOpenCodeList,
  type AiClientsOptions,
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
import { createFakePrograms, FAKE_CLAUDE, FAKE_STDIO } from "../helpers/fake-programs.ts";
import { createTempFolder, startTestServer } from "../helpers/test-server.ts";

// The fake programs are shell scripts. In Windows, scripts/check-ai-clients.ts uses the real ones.
const isWindows = process.platform === "win32";
const onUnix = { describe: describe.skipIf(isWindows), it: it.skipIf(isWindows) };

const OLD_URL = "http://127.0.0.1:4781/mcp";
const TARGET = {
  name: "tamarindo",
  url: "http://127.0.0.1:4780/mcp",
  tokenFile: "/home/o'neil/my data/mcp-token",
  bridge: null,
};
const CONNECT = { client: "claude-code", action: "connect" } as const;
const DISCONNECT = { client: "claude-code", action: "disconnect" } as const;

async function setup(options: Partial<AiClientsOptions> = {}) {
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
    ...options,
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
    const plan = await ai.plan(CONNECT);
    expect(changes(programs.calls("claude"))).toEqual([]);
    expect(plan).toMatchObject({ replaces: false, current: null });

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
    const plan = await ai.plan(CONNECT);
    expect(plan).toMatchObject({ replaces: true, current: OLD_URL });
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
    const first = await ai.plan(CONNECT);
    const second = await ai.plan(CONNECT);
    await expect(ai.confirm(first.id)).rejects.toEqual(problem("aiChanged"));
    await expect(ai.confirm(second.id)).rejects.toEqual(problem("aiChanged"));
    const third = await ai.plan(CONNECT);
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
    const plan = await ai.plan(CONNECT);
    await happen(programs, server);
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiChanged"));
    expect(changes(programs.calls("claude"))).toEqual([]);
  });

  it("says that the old one is gone when only the second step fails", async () => {
    const { ai, programs, onFailure, connection } = await withClaude({ url: OLD_URL });
    programs.write("fail", "add-json");
    const plan = await ai.plan(CONNECT);
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiReplaceFailed"));
    expect(await connection("claude-code")).toBe("none");
    expect(onFailure.mock.calls).toEqual([["claude", "add-json", 1]]);
  });

  it("does not add anything when the old one cannot be removed", async () => {
    const { ai, programs } = await withClaude({ url: OLD_URL });
    programs.write("fail", "remove");
    const plan = await ai.plan(CONNECT);
    await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiConnectFailed"));
    expect(programs.read("url")).toBe(OLD_URL);
    expect(changes(programs.calls("claude")).map(([, command]) => command)).toEqual(["remove"]);
  });

  it("disconnects only this connection", async () => {
    const { ai, programs, connection } = await withClaude({ url: OLD_URL });
    const plan = await ai.plan(DISCONNECT);
    expect(plan.commands).toEqual(["claude mcp remove --scope user tamarindo"]);
    await ai.confirm(plan.id);
    expect(await connection("claude-code")).toBe("none");
    await expect(ai.plan(DISCONNECT)).rejects.toEqual(problem("aiChanged"));
  });

  it("does not touch a connection that is not of the user", async () => {
    const { ai, programs, connection } = await withClaude({ url: OLD_URL });
    programs.write("scope", "Local config (private to you in this project)");
    expect(await connection("claude-code")).toBe("unknown");
    await expect(ai.plan(CONNECT)).rejects.toEqual(problem("aiNotReady"));
  });

  it("stops being connected after a change of token", async () => {
    const { ai, programs, server } = await withClaude();
    await ai.confirm((await ai.plan(CONNECT)).id);
    const { headersHelper } = JSON.parse(programs.read("json"));
    await server.send("POST", "/mcp-access/change-token");
    const header = execFileSync("/bin/sh", ["-c", headersHelper], { encoding: "utf8", stdio: "pipe" });
    expect(JSON.parse(header)).toEqual({ Authorization: "Bearer " });
  });
});

// The same code that runs in Windows, with fake programs that only Linux can run.
onUnix.describe("in Windows", () => {
  const bridge = {
    program: "C:\\Users\\Román O'Neil\\Tamarindo\\Tamarindo.exe",
    script: "C:\\Users\\Román O'Neil\\Tamarindo\\resources\\app.asar\\main.js",
  };
  const setupWindows = () => setup({ bridge, platform: "win32" });

  describe.each([
    ["claude-code", "claude", ["--scope", "user", "tamarindo", "-e"], ["--scope", "user"]],
    ["codex", "codex", ["tamarindo", "--env"], []],
  ] as const)("%s", (client, program, addOptions, removeOptions) => {
    const connect = { client, action: "connect" } as const;

    it("connects with its own command, which starts the bridge", async () => {
      const { ai, programs, server, url, connection } = await setupWindows();
      programs.install(`${program}.exe`, FAKE_STDIO);
      expect((await ai.list()).find(({ id }) => id === client)).toMatchObject({
        installed: true,
        canConnect: true,
        connection: "none",
      });
      const plan = await ai.plan(connect);
      expect(changes(programs.calls(`${program}.exe`))).toEqual([]);
      expect(plan.commands[0]).toMatch(new RegExp(`^${program} mcp add `));

      await ai.confirm(plan.id);
      const tokenFile = join(server.dataDir, "mcp-token");
      expect(changes(programs.calls(`${program}.exe`))).toEqual([
        // One argument each, so the spaces and quotes of the paths do not matter.
        ["mcp", "add", ...addOptions, "ELECTRON_RUN_AS_NODE=1", "--"].concat(
          bridge.program,
          bridge.script,
          url,
          tokenFile,
        ),
      ]);
      expect(await connection(client)).toBe("working");
    });

    it("sees that the token changed, replaces the connection and removes it", async () => {
      const { ai, programs, server, connection } = await setupWindows();
      programs.install(`${program}.exe`, FAKE_STDIO);
      await ai.confirm((await ai.plan(connect)).id);
      await server.send("POST", "/mcp-access/change-token");
      expect(await connection(client)).toBe("other");
      expect((await ai.test(client)).client).toBe("failed");

      const plan = await ai.plan(connect);
      expect(plan).toMatchObject({ client, replaces: true, current: bridge.program });
      programs.calls(`${program}.exe`);
      await ai.confirm(plan.id);
      const ran = changes(programs.calls(`${program}.exe`));
      expect(ran.map(([, command]) => command)).toEqual(["remove", "add"]);
      expect(ran[0]).toEqual(["mcp", "remove", ...removeOptions, "tamarindo"]);
      expect(await connection(client)).toBe("working");

      await ai.confirm((await ai.plan({ client, action: "disconnect" })).id);
      expect(await connection(client)).toBe("none");
    });

    it("changes nothing if the program or its arguments changed meanwhile", async () => {
      const { ai, programs } = await setupWindows();
      programs.install(`${program}.exe`, FAKE_STDIO);
      programs.write("program", "other.exe");
      programs.write("args", "one");
      const plan = await ai.plan(connect);
      programs.write("args", "two");
      programs.calls(`${program}.exe`);
      await expect(ai.confirm(plan.id)).rejects.toEqual(problem("aiChanged"));
      expect(changes(programs.calls(`${program}.exe`))).toEqual([]);
    });
  });

  it("keeps the last question, also when an older one takes longer", async () => {
    const { ai, programs } = await setupWindows();
    programs.install("claude.exe", `sleep 0.5\n${FAKE_STDIO}`);
    programs.install("codex.exe", FAKE_STDIO);
    const slow = ai.plan(CONNECT);
    const last = await ai.plan({ client: "codex", action: "connect" });
    await slow;
    await ai.confirm(last.id);
    expect((await ai.list()).find(({ id }) => id === "codex")!.connection).toBe("working");
  });

  it("does not say that Claude Code connected when it did not try", async () => {
    const { ai, programs } = await setupWindows();
    programs.install("claude.exe", FAKE_STDIO);
    await ai.confirm((await ai.plan(CONNECT)).id);
    expect((await ai.test("claude-code")).client).toBe("connected");
    programs.write("status", "- Not checked (folder not trusted; run `claude` here)");
    expect((await ai.test("claude-code")).client).toBe("unchecked");
    // The mark may be another one without a terminal, so only the words count.
    for (const status of ["✘ Failed to connect", "× Failed to connect", "! Needs authentication", " "]) {
      programs.write("status", status);
      expect((await ai.test("claude-code")).client).toBe("failed");
    }
    programs.write("status", "√ Connected");
    expect((await ai.test("claude-code")).client).toBe("connected");
  });

  it("only has steps for OpenCode, which cannot remove a connection", async () => {
    const { ai, programs } = await setupWindows();
    programs.install("opencode.exe", 'echo "  --env  x"; echo "  --url  x"; echo "  --global  x"');
    const client = (await ai.list()).find(({ id }) => id === "opencode");
    expect(client).toMatchObject({ installed: true, canConnect: false });
    await expect(ai.plan({ client: "opencode", action: "connect" })).rejects.toEqual(
      problem("aiNotReady"),
    );
    expect((await ai.steps("opencode"))[0]!.code).toMatch(
      /^opencode mcp add tamarindo --global --env ELECTRON_RUN_AS_NODE=1 '--' 'C:.*O''Neil/,
    );
    // Without --global it would write in the folder of a project.
    programs.install("opencode.exe", 'echo "  --env  x"; echo "  --url  x"');
    const { mcp } = JSON.parse((await ai.steps("opencode"))[0]!.code!);
    expect(mcp.tamarindo).toMatchObject({
      type: "local",
      command: [bridge.program, bridge.script, expect.any(String), expect.any(String)],
      environment: { ELECTRON_RUN_AS_NODE: "1" },
    });
  });

  it("has steps for PowerShell when a program is not found", async () => {
    const { ai } = await setupWindows();
    for (const [client, program] of [["claude-code", "claude"], ["codex", "codex"]] as const) {
      const [remove, add] = await ai.steps(client);
      expect(remove!.code).toMatch(new RegExp(`^${program} mcp remove `));
      expect(add!.code).toMatch(new RegExp(`^${program} mcp add .* '--' 'C:.*O''Neil`));
    }
  });

  it("writes every kind of single quote for PowerShell", () => {
    const text = describeCommand("x", ["O'Neil", "O’Neil", "a b"], "powershell");
    expect(text).toBe("x 'O''Neil' 'O’’Neil' 'a b'");
  });

  it("finds the real program behind the .cmd of npm, and never the .cmd", () => {
    const home = createTempFolder();
    const install = (path: string) => {
      mkdirSync(dirname(join(home, path)), { recursive: true });
      writeFileSync(join(home, path), "", { mode: 0o755 });
      return join(home, path);
    };
    const env = cleanEnvironment({ Path: "/nothing", APPDATA: home, LOCALAPPDATA: home }, "win32");
    expect(env).toEqual({ PATH: "/nothing", APPDATA: home, LOCALAPPDATA: home });
    const find = (name: string) => findProgram(name, { env, home, platform: "win32" });
    for (const name of ["claude", "codex", "opencode"]) install(`npm/${name}.cmd`);
    expect(["claude", "codex", "opencode"].map(find)).toEqual([null, null, null]);

    const modules = "npm/node_modules";
    const claude = install(`${modules}/@anthropic-ai/claude-code/bin/claude.exe`);
    const codex = install(
      `${modules}/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe`,
    );
    const opencode = install(`${modules}/@opencode/cli/bin/opencode.exe`);
    expect(["claude", "codex", "opencode"].map(find)).toEqual([claude, codex, opencode]);
    // The installers of the programs go first.
    const native = install(".local/bin/claude.exe");
    expect(find("claude")).toBe(native);
  });
});

onUnix.describe("test of a connection", () => {
  it("makes a real request, which is not a use by an AI", async () => {
    const { ai, server, programs } = await withClaude();
    expect(await ai.test("claude-code")).toEqual({ tools: 6, client: "missing" });
    await ai.confirm((await ai.plan(CONNECT)).id);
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

  it("says that the connection of Codex is missing, because it can know that", async () => {
    const { ai, programs } = await setup();
    programs.install("codex", FAKE_STDIO);
    expect(await ai.test("codex")).toEqual({ tools: 6, client: "missing" });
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
    expect(openCodeSteps(TARGET, { url: false, global: false, env: false })[0]!.code).toContain(
      `Bearer {file:${TARGET.tokenFile}}`,
    );
  });
});

onUnix.it("never has the token in a plan, a step, an argument or the log", async () => {
  const { ai, programs, server, onFailure } = await withClaude({ url: OLD_URL });
  const shown: unknown[] = [await ai.list()];
  const plan = await ai.plan(CONNECT);
  await ai.confirm(plan.id);
  shown.push(plan, await ai.test("claude-code"), programs.calls("claude"));
  for (const id of ["claude-code", "opencode", "codex"] as const) shown.push(await ai.steps(id));
  programs.write("fail", "remove");
  await ai.confirm((await ai.plan(DISCONNECT)).id).catch((error) => shown.push(String(error.stack)));
  const text = JSON.stringify([shown, onFailure.mock.calls, server.logs]);
  for (const secret of [server.token, server.mcpToken, "secret-in-the-output", "do-not-log"]) {
    expect(text).not.toContain(secret);
  }
});

describe("answers of the programs", () => {
  const answer = (url: string, status: string) =>
    ({ exitCode: 0, output: `t:\n  Scope: User config (x)\n  Status: ${status}\n  URL: ${url}\n` });

  it("only works with this address", () => {
    const read = (url: string, status: string) => readClaudeAnswer(answer(url, status), TARGET);
    expect(read(TARGET.url, "✔ Connected").connection).toBe("working");
    expect(read(OLD_URL, "✔ Connected").connection).toBe("other");
    expect(read(TARGET.url, "✘ Failed to connect").connection).toBe("other");
  });

  it("hides what an address may have inside", () => {
    const { current } = readClaudeAnswer(answer("https://me:pass@x.test/mcp?key=1", "✔"), TARGET);
    expect(current).toBe("https://x.test/mcp");
  });

  it("does not take a broken program for a missing connection", () => {
    for (const exitCode of [1, null]) {
      expect(readClaudeAnswer({ exitCode, output: "Crash" }, TARGET).connection).toBe("unknown");
    }
  });

  it("reads Codex with its warnings, and only accepts these settings", () => {
    const bridge = { program: "T.exe", script: "main.js" };
    const target = { ...TARGET, bridge };
    const read = (change: object, enabled = true) => {
      const args = ["main.js", TARGET.url, TARGET.tokenFile];
      const env = { ELECTRON_RUN_AS_NODE: "1" };
      const transport = { type: "stdio", command: "T.exe", args, env, ...change };
      const json = JSON.stringify({ name: "tamarindo", enabled, transport }, null, 2);
      return readCodexAnswer({ exitCode: 0, output: `${json}\n\nWARNING: {something}` }, target);
    };
    expect(read({}).connection).toBe("working");
    expect(read({}, false).connection).toBe("other");
    // Without it, Codex would open the app and not the bridge.
    expect(read({ env: null }).connection).toBe("other");
    expect(read({ args: ["main.js", OLD_URL, TARGET.tokenFile] }).connection).toBe("other");
    const remote = read({ command: undefined, args: undefined, url: "https://me:pass@x.test/mcp?key=1" });
    expect(remote).toMatchObject({ connection: "other", current: "https://x.test/mcp" });
    expect(readCodexAnswer({ exitCode: 0, output: "?" }, target).connection).toBe("unknown");
    expect(readCodexAnswer({ exitCode: null, output: "" }, target).connection).toBe("unknown");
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
