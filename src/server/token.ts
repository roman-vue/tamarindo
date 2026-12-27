import { randomBytes } from "node:crypto";
import { chmodSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[\w-]{43}$/;

export class DamagedTokenError extends Error {
  override name = "DamagedTokenError";
  readonly path: string;

  constructor(path: string) {
    super(`The token file is damaged. Delete it to create a new one: ${path}`);
    this.path = path;
  }
}

/** Reads a token of this data folder, or creates it on the first start. */
export function loadToken(dataDir: string, file = "token"): string {
  const path = join(dataDir, file);
  const created = randomBytes(TOKEN_BYTES).toString("base64url");
  try {
    // "wx" fails if the file exists, so an existing token is never replaced.
    writeFileSync(path, created, { flag: "wx", mode: 0o600 });
    return created;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }

  chmodSync(path, 0o600);
  const token = readFileSync(path, "utf8").trim();
  if (!TOKEN_FORMAT.test(token)) {
    throw new DamagedTokenError(path);
  }
  return token;
}

export interface McpToken {
  path: string;
  token: string;
}

const MCP_FILE = "mcp-token";
const MCP_FILES = /^mcp-token(-[0-9a-f]{8})?$/;

/** The MCP has its own token, so an AI cannot use the rest of the API. */
export function loadMcpToken(dataDir: string): McpToken {
  const [newest = MCP_FILE, ...older] = findMcpFiles(dataDir);
  const token = loadToken(dataDir, newest);
  // Two files mean that the app died in the middle of a change.
  for (const file of older) rmSync(join(dataDir, file), { force: true });
  return { path: join(dataDir, newest), token };
}

/**
 * The new file has another name. With the same one, an AI that is already
 * connected would read the new token by itself and stay connected.
 */
export function replaceMcpToken(dataDir: string, use: (next: McpToken) => void): void {
  const old = findMcpFiles(dataDir);
  const file = `${MCP_FILE}-${randomBytes(4).toString("hex")}`;
  use({ path: join(dataDir, file), token: loadToken(dataDir, file) });
  for (const name of old) rmSync(join(dataDir, name), { force: true });
}

/** The newest goes first. */
function findMcpFiles(dataDir: string): string[] {
  const changedAt = (file: string) => statSync(join(dataDir, file)).mtimeMs;
  return readdirSync(dataDir)
    .filter((file) => MCP_FILES.test(file))
    .sort((a, b) => changedAt(b) - changedAt(a));
}
