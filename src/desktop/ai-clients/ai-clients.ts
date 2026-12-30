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
  bridgeCommand,
  claudeSteps,
  codexSteps,
  commandsFor,
  describeCommand,
  openCodeSteps,
  RUN_AS_NODE,
  type AiCommands,
  type AiConnection,
  type Bridge,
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
  /** Only in Windows. */
  bridge?: Bridge | null;
  /** Changes when the user changes the token. */
  tokenFile(): Promise<string>;
  env: NodeJS.ProcessEnv;
  home: string;
  /** Where the programs run. Not the folder of a project, which has its own connections. */
  cwd: string;
  onFailure?(program: string, action: string, exitCode: number | null): void;
  retryMs?: number;
  platform?: NodeJS.Platform;
}

interface Found {
  connection: AiConnectionState;
  /** For the user: what it uses now, without anything that may be secret. */
  current: string | null;
  /** To know if it changed. It may have secrets: never show it. */
  settings: string;
  /** False when the program did not try the connection. */
  tried: boolean;
}

const nothingFound = (connection: AiConnectionState): Found => ({
  connection,
  current: null,
  settings: "",
  tried: false,
});

export type AiClients = ReturnType<typeof createAiClients>;

/** Connects the AI programs with their own commands. It never writes their files. */
export function createAiClients(options: AiClientsOptions) {
  const { name, url, home, cwd, onFailure, platform, retryMs = OPENCODE_RETRY_MS } = options;
  const env = cleanEnvironment(options.env, platform);
  const terminal = options.bridge ? "powershell" : "sh";
  const run = createRunner({ cwd, env });
  const find = (id: AiClientId) => findProgram(PROGRAMS[id].program, { env, home, platform });
  const connection = async (): Promise<AiConnection> => ({
    name,
    url,
    tokenFile: await options.tokenFile(),
    bridge: options.bridge ?? null,
  });

  let lastPlan = 0;
  /** What the user is looking at. Only this can run. */
  let pending: ({ plan: AiPlan; settings: string } & AiCommands) | null = null;

  async function findConnection(id: AiClientId, program: string): Promise<Found> {
    const target = await connection();
    if (id === "claude-code") {
      return readClaudeAnswer(await run(program, ["mcp", "get", name]), target);
    }
    if (id === "codex") {
      const json = target.bridge ? ["--json"] : [];
      return readCodexAnswer(await run(program, ["mcp", "get", name, ...json]), target);
    }
    // Its list starts every server of the user, so opening the settings only looks for the name.
    return nothingFound((await isInOpenCodeFiles()) ? "found" : "none");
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
      const found = await findConnection(id, program);
      if (found.connection === "none") return "missing";
      if (found.connection === "working" && !found.tried) return "unchecked";
      return found.connection === "working" ? "connected" : "failed";
    }
    if (id === "codex") {
      // It has no command to try a connection, but it shows its settings.
      const found = await findConnection(id, program);
      if (found.connection === "none") return "missing";
      return found.connection === "other" ? "failed" : "unchecked";
    }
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
            canConnect: program !== null && commandsFor(id, await connection()) !== null,
          };
        }),
      ),

    /** What would change. It changes nothing. */
    async plan({ client, action }: Pick<AiPlan, "client" | "action">): Promise<AiPlan> {
      pending = null;
      const planId = ++lastPlan;
      const target = await connection();
      const available = commandsFor(client, target);
      const program = find(client);
      if (!program || !available) throw new AiClientError("aiNotReady");
      const found = await findConnection(client, program);
      if (found.connection === "unknown") throw new AiClientError("aiNotReady");
      const exists = found.connection !== "none";
      if (action === "disconnect" && !exists) throw new AiClientError("aiChanged");

      const { add, remove } = available;
      const commands = action === "disconnect" ? [remove] : exists ? [remove, add] : [add];
      const plan: AiPlan = {
        id: planId,
        client,
        clientName: PROGRAMS[client].name,
        action,
        connectionName: name,
        replaces: exists,
        current: found.current,
        commands: commands.map((args) =>
          describeCommand(PROGRAMS[client].program, args, terminal),
        ),
        tokenFile: target.tokenFile,
      };
      // A slow program must not replace a newer question.
      if (planId === lastPlan) pending = { plan, settings: found.settings, add, remove };
      return plan;
    },

    /** Runs what the user saw, only if nothing changed since then. */
    async confirm(id: number): Promise<void> {
      const accepted = pending;
      pending = null;
      if (!accepted || accepted.plan.id !== id) throw new AiClientError("aiChanged");
      const { plan, settings, add, remove } = accepted;
      const program = find(plan.client);
      if (!program) throw new AiClientError("aiChanged");
      const found = await findConnection(plan.client, program);
      const same =
        (found.connection !== "none") === plan.replaces &&
        found.connection !== "unknown" &&
        found.settings === settings &&
        (await options.tokenFile()) === plan.tokenFile;
      if (!same) throw new AiClientError("aiChanged");

      const attempt = async (args: string[], problem: AiProblem) => {
        const { exitCode } = await run(program, args);
        if (exitCode === 0) return;
        onFailure?.(PROGRAMS[plan.client].program, args[1]!, exitCode);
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
      const accepts = (option: string) => new RegExp(`--${option}\\b`).test(help);
      return openCodeSteps(target, {
        url: accepts("url"),
        global: accepts("global"),
        env: accepts("env"),
      });
    },
  };
}

export function readClaudeAnswer(
  { exitCode, output }: CommandResult,
  target: AiConnection,
): Found {
  const line = (label: string) =>
    new RegExp(`^\\s*${label}:\\s*(.+)$`, "m").exec(output)?.[1]?.trim() ?? "";
  if (exitCode !== 0) {
    const missing = exitCode !== null && /No MCP server/i.test(output);
    return nothingFound(missing ? "none" : "unknown");
  }
  // The commands of the app only change the connections of the user.
  if (!/^User\b/i.test(line("Scope"))) return nothingFound("unknown");
  const [url, program, args, status] = [line("URL"), line("Command"), line("Args"), line("Status")];
  const command = bridgeCommand(target);
  const tried = !status.includes("Not checked");
  // It does not start a program from a folder that the user never trusted there.
  const works = command
    ? program === command[0] &&
      args === command.slice(1).join(" ") &&
      // Not the mark before the words, which may change without a terminal.
      (!tried || /\bConnected\b/.test(status))
    : url === target.url && status.startsWith("✔");
  return {
    connection: works ? "working" : "other",
    current: hideSecrets(url) ?? (program || null),
    settings: JSON.stringify([url, program, args]),
    tried,
  };
}

/** Codex never tries a connection: "working" means that its settings are right. */
export function readCodexAnswer({ exitCode, output }: CommandResult, target: AiConnection): Found {
  if (exitCode !== 0) {
    return nothingFound(/No MCP server named/i.test(output) ? "none" : "unknown");
  }
  const command = bridgeCommand(target);
  if (!command) return nothingFound("found");
  try {
    // It may write warnings after its answer.
    const json = output.slice(output.indexOf("{"), output.lastIndexOf("\n}") + 2);
    const { enabled, transport } = JSON.parse(json);
    const own = [transport.command, ...(transport.args ?? [])];
    const works =
      enabled !== false &&
      transport.env?.[RUN_AS_NODE] === "1" &&
      own.length === command.length &&
      own.every((arg, i) => arg === command[i]);
    return {
      connection: works ? "working" : "other",
      current: hideSecrets(transport.url ?? "") ?? transport.command ?? null,
      settings: JSON.stringify([enabled, transport]),
      tried: false,
    };
  } catch {
    return nothingFound("unknown");
  }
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
