import type { AiStep } from "../panel-contract.ts";

/** What an AI program needs to reach this Tamarindo. It never has the token, only its file. */
export interface AiConnection {
  name: string;
  url: string;
  tokenFile: string;
}

/** Like a person would write it in a terminal. Only to show it: nothing runs this text. */
export function describeCommand(program: string, args: readonly string[]): string {
  return [program, ...args.map((arg) => (/^[\w./:=-]+$/.test(arg) ? arg : quote(arg)))].join(" ");
}

function quote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/** The AI program runs this each time that it connects. */
function printHeader(tokenFile: string): string {
  return `printf '{"Authorization":"Bearer %s"}' "$(cat ${quote(tokenFile)})"`;
}

export function claudeCommands({ name, url, tokenFile }: AiConnection) {
  const server = { type: "http", url, headersHelper: printHeader(tokenFile) };
  return {
    add: ["mcp", "add-json", "--scope", "user", name, JSON.stringify(server)],
    remove: ["mcp", "remove", "--scope", "user", name],
  };
}

export function claudeSteps(connection: AiConnection): AiStep[] {
  const { add, remove } = claudeCommands(connection);
  return [
    { text: "aiStepRemoveOld", code: describeCommand("claude", remove) },
    { text: "aiStepAdd", code: describeCommand("claude", add) },
  ];
}

/** What `opencode mcp add` accepts. It depends on the version. */
export interface OpenCodeOptions {
  url: boolean;
  global: boolean;
}

export function openCodeSteps(
  { name, url, tokenFile }: AiConnection,
  accepts: OpenCodeOptions,
): AiStep[] {
  const header = `Bearer {file:${tokenFile}}`;
  const remove: AiStep = { text: "aiStepDeleteEntry", code: null };
  if (accepts.url) {
    const scope = accepts.global ? ["--global"] : [];
    const add = ["mcp", "add", name, ...scope, "--url", url, "--header", `Authorization=${header}`];
    return [{ text: "aiStepAddFromHome", code: describeCommand("opencode", add) }, remove];
  }
  const server = { type: "remote", url, oauth: false, headers: { Authorization: header } };
  const code = JSON.stringify({ mcp: { [name]: server } }, null, 2);
  return [{ text: "aiStepOpenCodeFile", code }, remove];
}

export function codexSteps({ name, url, tokenFile }: AiConnection): AiStep[] {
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
