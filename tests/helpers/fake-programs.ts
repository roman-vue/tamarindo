import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTempFolder } from "./test-server.ts";

/**
 * Programs that answer like the real ones, whose answers were copied from
 * Claude Code 2.1.358, OpenCode 1.15 to 2.6 and Codex 0.180.
 */
export function createFakePrograms() {
  const root = createTempFolder();
  const bin = join(root, "bin");
  const home = join(root, "home");
  const state = join(root, "state");
  for (const folder of [bin, home, state]) mkdirSync(folder);
  const file = (name: string) => join(state, name);
  const read = (name: string) => (existsSync(file(name)) ? readFileSync(file(name), "utf8") : "");

  return {
    home,
    state,
    env: { PATH: `${bin}:/usr/bin:/bin`, SECRET_OF_THE_USER: "do-not-log" },
    /** `body` is the script. It has $STATE, and every call is written down. */
    install(name: string, body: string): void {
      const script = `#!/bin/sh\nSTATE='${state}'\nprintf '%s\\n' "$@" "--end--" >> "$STATE/${name}.calls"\n${body}\n`;
      writeFileSync(join(bin, name), script);
      chmodSync(join(bin, name), 0o755);
    },
    /** The arguments of each call, and forgets them. */
    calls(name: string): string[][] {
      const text = read(`${name}.calls`);
      writeFileSync(file(`${name}.calls`), "");
      return text
        .split("--end--\n")
        .filter((call) => call !== "")
        .map((call) => call.split("\n").slice(0, -1));
    },
    read,
    write: (name: string, text: string) => writeFileSync(file(name), text),
  };
}

/** $STATE/url is the connection, $STATE/status its health, $STATE/fail a step that fails. */
export const FAKE_CLAUDE = `
[ "$(cat "$STATE/fail" 2>/dev/null)" = "$2" ] && { echo "secret-in-the-output" >&2; exit 1; }
case "$2" in
  get)
    [ -f "$STATE/url" ] || { echo 'No MCP server named "tamarindo". Run \`claude mcp add\` to add one.' >&2; exit 1; }
    echo "tamarindo:"
    echo "  Scope: $(cat "$STATE/scope" 2>/dev/null || echo 'User config (available in all your projects)')"
    echo "  Status: $(cat "$STATE/status")"
    echo "  Type: http"
    echo "  URL: $(cat "$STATE/url")"
    echo "  Headers: Authorization: Bearer secret-in-the-output" ;;
  add-json)
    [ -f "$STATE/url" ] && { echo "MCP server tamarindo already exists in user config" >&2; exit 1; }
    printf '%s' "$6" > "$STATE/json"
    printf '%s' "$6" | sed 's/.*"url":"\\([^"]*\\)".*/\\1/' > "$STATE/url"
    echo "✔ Connected" > "$STATE/status" ;;
  remove) rm "$STATE/url" ;;
esac`;

/**
 * Claude Code and Codex with a connection that starts a program. $STATE/program and
 * $STATE/args are the connection, one argument in each line.
 */
export const FAKE_STDIO = `
case "$2" in
  get)
    [ -f "$STATE/program" ] || { echo "No MCP server named 'tamarindo' found." >&2; exit 1; }
    if [ "$4" = "--json" ]; then
      echo '{'
      echo '  "enabled": true,'
      echo '  "transport": {'
      printf '    "type": "stdio", "command": "%s", "args": [' "$(sed 's/\\\\/\\\\\\\\/g' "$STATE/program")"
      sed 's/\\\\/\\\\\\\\/g; s/.*/"&"/' "$STATE/args" | paste -sd, -
      printf '  ], "env": {"%s"} }\\n' "$(sed 's/=/":"/' "$STATE/env" 2>/dev/null || echo 'NONE":"')"
      echo '}'
      echo "WARNING: something" >&2
    else
      echo "tamarindo:"
      echo "  Scope: User config (available in all your projects)"
      echo "  Status: $(cat "$STATE/status" 2>/dev/null || echo "✔ Connected")"
      echo "  Type: stdio"
      # Not echo: some shells change the backslashes of a Windows path.
      printf '  Command: %s\\n' "$(cat "$STATE/program")"
      printf '  Args: %s\\n' "$(paste -sd' ' "$STATE/args")"
    fi ;;
  add)
    # The last option is the variable, like NAME=1.
    while [ "$1" != "--" ]; do printf '%s' "$1" > "$STATE/env"; shift; done
    printf '%s' "$2" > "$STATE/program"
    shift 2
    printf '%s\\n' "$@" > "$STATE/args"
    echo "✔ Connected" > "$STATE/status" ;;
  remove) rm "$STATE/program" ;;
esac`;
