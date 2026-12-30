import type { AiClientId, AiStep } from "../panel-contract.ts";

/** What an AI program needs to reach this Tamarindo. It never has the token, only its file. */
export interface AiConnection {
  name: string;
  url: string;
  tokenFile: string;
  /** In Windows, the AI programs start this instead of using the address. */
  bridge: Bridge | null;
}

export interface Bridge {
  /** Tamarindo itself, which runs the script as Node. */
  program: string;
  script: string;
}

export interface AiCommands {
  add: string[];
  remove: string[];
}

export const RUN_AS_NODE = "ELECTRON_RUN_AS_NODE";

/** Like a person would write it in a terminal. Only to show it: nothing runs this text. */
export function describeCommand(
  program: string,
  args: readonly string[],
  terminal: "sh" | "powershell" = "sh",
): string {
  const write = (arg: string) => {
    // PowerShell may remove a "--" without quotes.
    if (/^[\w./:=-]+$/.test(arg) && !(terminal === "powershell" && arg === "--")) return arg;
    // PowerShell also takes the curly ones for a single quote.
    return terminal === "powershell" ? `'${arg.replace(/['‘’‚‛]/g, "$&$&")}'` : quote(arg);
  };
  return [program, ...args.map(write)].join(" ");
}

/** What the AI program has to start, or null if it connects by the address. */
export function bridgeCommand({ bridge, url, tokenFile }: AiConnection): string[] | null {
  return bridge && [bridge.program, bridge.script, url, tokenFile];
}

/** Null when the program has no command for this, so the user follows the steps. */
export function commandsFor(id: AiClientId, connection: AiConnection): AiCommands | null {
  if (id === "claude-code") return claudeCommands(connection);
  const { name } = connection;
  const command = bridgeCommand(connection);
  // Its command does not accept a file with the token, only a program to start.
  if (id === "codex" && command) {
    return {
      add: ["mcp", "add", name, "--env", `${RUN_AS_NODE}=1`, "--", ...command],
      remove: ["mcp", "remove", name],
    };
  }
  // OpenCode has no command to remove a connection.
  return null;
}

function quote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/** The AI program runs this each time that it connects. */
function printHeader(tokenFile: string): string {
  return `printf '{"Authorization":"Bearer %s"}' "$(cat ${quote(tokenFile)})"`;
}

export function claudeCommands(connection: AiConnection): AiCommands {
  const { name, url, tokenFile } = connection;
  const command = bridgeCommand(connection);
  if (command) {
    // Not add-json: PowerShell 5 breaks the quotes of a JSON that the user copies.
    const scope = ["--scope", "user"];
    return {
      add: ["mcp", "add", ...scope, name, "-e", `${RUN_AS_NODE}=1`, "--", ...command],
      remove: ["mcp", "remove", ...scope, name],
    };
  }
  const server = { type: "http", url, headersHelper: printHeader(tokenFile) };
  return {
    add: ["mcp", "add-json", "--scope", "user", name, JSON.stringify(server)],
    remove: ["mcp", "remove", "--scope", "user", name],
  };
}

export function claudeSteps(connection: AiConnection): AiStep[] {
  const { add, remove } = claudeCommands(connection);
  if (connection.bridge) return windowsSteps("claude", { add, remove });
  return [
    { text: "aiStepRemoveOld", code: describeCommand("claude", remove) },
    { text: "aiStepAdd", code: describeCommand("claude", add) },
  ];
}

function windowsSteps(program: string, { add, remove }: AiCommands): AiStep[] {
  return [
    { text: "aiStepRemoveOldWindows", code: describeCommand(program, remove, "powershell") },
    { text: "aiStepAddWindows", code: describeCommand(program, add, "powershell") },
  ];
}

/** What `opencode mcp add` accepts. It depends on the version. */
export interface OpenCodeOptions {
  url: boolean;
  global: boolean;
  env: boolean;
}

export function openCodeSteps(connection: AiConnection, accepts: OpenCodeOptions): AiStep[] {
  const { name, url, tokenFile } = connection;
  const command = bridgeCommand(connection);
  const header = `Bearer {file:${tokenFile}}`;
  const remove: AiStep = { text: "aiStepDeleteEntry", code: null };
  if (command) {
    if (accepts.env && accepts.global) {
      const add = ["mcp", "add", name, "--global", "--env", `${RUN_AS_NODE}=1`, "--", ...command];
      const code = describeCommand("opencode", add, "powershell");
      return [{ text: "aiStepAddWindows", code }, remove];
    }
    const server = { type: "local", command, environment: { [RUN_AS_NODE]: "1" } };
    const code = JSON.stringify({ mcp: { [name]: server } }, null, 2);
    return [{ text: "aiStepOpenCodeFile", code }, remove];
  }
  if (accepts.url) {
    const scope = accepts.global ? ["--global"] : [];
    const add = ["mcp", "add", name, ...scope, "--url", url, "--header", `Authorization=${header}`];
    return [{ text: "aiStepAddFromHome", code: describeCommand("opencode", add) }, remove];
  }
  const server = { type: "remote", url, oauth: false, headers: { Authorization: header } };
  const code = JSON.stringify({ mcp: { [name]: server } }, null, 2);
  return [{ text: "aiStepOpenCodeFile", code }, remove];
}

export function codexSteps(connection: AiConnection): AiStep[] {
  const { name, url, tokenFile } = connection;
  const commands = commandsFor("codex", connection);
  if (commands) return windowsSteps("codex", commands);
  const code = [
    `[mcp_servers.${name}]`,
    `url = ${JSON.stringify(url)}`,
    `http_headers_helper = '''${printHeader(tokenFile)}'''`,
  ].join("\n");
  return [
    { text: "aiStepCodexFile", code },
    { text: "aiStepRemove", code: describeCommand("codex", ["mcp", "remove", name]) },
  ];
}
