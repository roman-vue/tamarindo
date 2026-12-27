import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AiClient,
  AiClientId,
  AiConnectionState,
  AiPlan,
  AiStep,
  AiTest,
} from "../panel-contract.ts";
import {
  claudeCommands,
  claudeSteps,
  codexSteps,
  describeCommand,
  openCodeSteps,
  type AiConnection,
} from "./commands.ts";
import { cleanEnvironment, createRunner, findProgram, type CommandResult } from "./run-command.ts";
import { countTools } from "./test-connection.ts";

const PROGRAMS: Record<AiClientId, { name: string; program: string }> = {
  "claude-code": { name: "Claude Code", program: "claude" },
  opencode: { name: "OpenCode", program: "opencode" },
  codex: { name: "Codex", program: "codex" },
};
const OPENCODE_FILES = ["opencode.json", "opencode.jsonc", "config.json"];
// OpenCode 2 lists nothing while its own server starts.
const OPENCODE_RETRY_MS = 2_000;

export type AiProblem =
  | "aiNotReady"
  | "aiChanged"
  | "aiConnectFailed"
  | "aiReplaceFailed"
  | "aiDisconnectFailed";

/** A problem that the panel explains. It never has the output of a program. */
export class AiClientError extends Error {
  override name = "AiClientError";
  readonly problem: AiProblem;

  constructor(problem: AiProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface AiClientsOptions {
  /** The name of the connection. Development uses another one. */
  name: string;
  url: string;
  /** Changes when the user changes the token. */
  tokenFile(): Promise<string>;
  env: NodeJS.ProcessEnv;
  home: string;
  /** Where the programs run. Not the folder of a project, which has its own connections. */
  cwd: string;
  onFailure?(program: string, action: string, exitCode: number | null): void;
  retryMs?: number;
}

interface Found {
  connection: AiConnectionState;
  url: string | null;
}

export type AiClients = ReturnType<typeof createAiClients>;

/** Connects the AI programs with their own commands. It never writes their files. */
export function createAiClients(options: AiClientsOptions) {
  const { name, url, home, cwd, onFailure, retryMs = OPENCODE_RETRY_MS } = options;
  const env = cleanEnvironment(options.env);
  const run = createRunner({ cwd, env });
  const find = (id: AiClientId) => findProgram(PROGRAMS[id].program, { env, home });
  const connection = async (): Promise<AiConnection> => ({
    name,
    url,
    tokenFile: await options.tokenFile(),
  });

  let lastPlan = 0;
  /** What the user is looking at. Only this can run. */
  let pending: { plan: AiPlan; add: string[]; remove: string[] } | null = null;

  async function findClaude(program: string): Promise<Found> {
    return readClaudeAnswer(await run(program, ["mcp", "get", name]), url);
  }

  async function findConnection(id: AiClientId, program: string): Promise<Found> {
    if (id === "claude-code") return findClaude(program);
    if (id === "codex") {
      const { exitCode, output } = await run(program, ["mcp", "get", name]);
      if (exitCode === 0) return { connection: "found", url: null };
      const missing = /No MCP server named/i.test(output);
      return { connection: missing ? "none" : "unknown", url: null };
    }
    // Its list starts every server of the user, so opening the settings only looks for the name.
    return { connection: (await isInOpenCodeFiles()) ? "found" : "none", url: null };
  }

  async function isInOpenCodeFiles(): Promise<boolean> {
    const folder = join(env["XDG_CONFIG_HOME"] || join(home, ".config"), "opencode");
    const texts = await Promise.all(
      OPENCODE_FILES.map((file) => readFile(join(folder, file), "utf8").catch(() => "")),
    );
    const entry = new RegExp(`"${name}"\\s*:`);
    return texts.some((text) => entry.test(text));
  }

  async function testClient(id: AiClientId, program: string): Promise<AiTest["client"]> {
    if (id === "claude-code") {
      const found = await findClaude(program);
      if (found.connection === "none") return "missing";
      return found.connection === "working" ? "connected" : "failed";
    }
    // Codex has no command to try a connection.
    if (id === "codex") return "unchecked";
    const list = async () => readOpenCodeList(await run(program, ["mcp", "list"]), name);
    const first = await list();
    if (first !== "missing" || !(await isInOpenCodeFiles())) return first;
    await new Promise((resolve) => setTimeout(resolve, retryMs));
    return list();
  }

  return {
    list: (): Promise<AiClient[]> =>
      Promise.all(
        (Object.keys(PROGRAMS) as AiClientId[]).map(async (id) => {
          const program = find(id);
          return {
            id,
            name: PROGRAMS[id].name,
            installed: program !== null,
            connection: program ? (await findConnection(id, program)).connection : "none",
            canConnect: program !== null && id === "claude-code",
          };
        }),
      ),

    /** What would change. It changes nothing. */
    async plan(action: AiPlan["action"]): Promise<AiPlan> {
      pending = null;
      const program = find("claude-code");
      if (!program) throw new AiClientError("aiNotReady");
      const found = await findClaude(program);
      if (found.connection === "unknown") throw new AiClientError("aiNotReady");
      const exists = found.connection !== "none";
      if (action === "disconnect" && !exists) throw new AiClientError("aiChanged");

      const target = await connection();
      const { add, remove } = claudeCommands(target);
      const commands = action === "disconnect" ? [remove] : exists ? [remove, add] : [add];
      const plan: AiPlan = {
        id: ++lastPlan,
        action,
        connectionName: name,
        replaces: exists,
        currentUrl: found.url,
        commands: commands.map((args) => describeCommand("claude", args)),
        tokenFile: target.tokenFile,
      };
      pending = { plan, add, remove };
      return plan;
    },

    /** Runs what the user saw, only if nothing changed since then. */
    async confirm(id: number): Promise<void> {
      const accepted = pending;
      pending = null;
      const program = find("claude-code");
      if (!accepted || accepted.plan.id !== id || !program) throw new AiClientError("aiChanged");
      const { plan, add, remove } = accepted;
      const found = await findClaude(program);
      const same =
        (found.connection !== "none") === plan.replaces &&
        found.connection !== "unknown" &&
        found.url === plan.currentUrl &&
        (await options.tokenFile()) === plan.tokenFile;
      if (!same) throw new AiClientError("aiChanged");

      const attempt = async (args: string[], problem: AiProblem) => {
        const { exitCode } = await run(program, args);
        if (exitCode === 0) return;
        onFailure?.("claude", args[1]!, exitCode);
        throw new AiClientError(problem);
      };
      const disconnects = plan.action === "disconnect";
      if (plan.replaces) await attempt(remove, disconnects ? "aiDisconnectFailed" : "aiConnectFailed");
      if (!disconnects) await attempt(add, plan.replaces ? "aiReplaceFailed" : "aiConnectFailed");
    },

    async test(id: AiClientId): Promise<AiTest> {
      const tools = await countTools(await connection());
      const program = find(id);
      if (tools === null || !program) return { tools, client: "unchecked" };
      return { tools, client: await testClient(id, program) };
    },

    /** For the user to copy. */
    async steps(id: AiClientId): Promise<AiStep[]> {
      const target = await connection();
      if (id === "claude-code") return claudeSteps(target);
      if (id === "codex") return codexSteps(target);
      const program = find(id);
      const help = program ? (await run(program, ["mcp", "add", "--help"])).output : "";
      return openCodeSteps(target, { url: /--url\b/.test(help), global: /--global\b/.test(help) });
    },
  };
}

export function readClaudeAnswer({ exitCode, output }: CommandResult, url: string): Found {
  const line = (label: string) =>
    new RegExp(`^\\s*${label}:\\s*(.+)$`, "m").exec(output)?.[1]?.trim() ?? "";
  if (exitCode !== 0) {
    const missing = exitCode !== null && /No MCP server/i.test(output);
    return { connection: missing ? "none" : "unknown", url: null };
  }
  // The commands of the app only change the connections of the user.
  if (!/^User\b/i.test(line("Scope"))) return { connection: "unknown", url: null };
  const current = line("URL");
  const works = current === url && line("Status").startsWith("✔");
  return { connection: works ? "working" : "other", url: hideSecrets(current) };
}

export function readOpenCodeList(
  { exitCode, output }: CommandResult,
  name: string,
): AiTest["client"] {
  if (exitCode !== 0) return "failed";
  const line = output.split("\n").find((text) => text.split(/\s+/).includes(name));
  if (line === undefined) return "missing";
  return line.includes("✓") ? "connected" : "failed";
}

/** An address may have a password or a key in it. Null if it is not an address. */
function hideSecrets(text: string): string | null {
  if (!URL.canParse(text)) return null;
  const { origin, pathname } = new URL(text);
  return `${origin}${pathname}`;
}
