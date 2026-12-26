import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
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

/** The MCP has its own token, so an AI cannot use the rest of the API. */
export type TokenFile = "token" | "mcp-token";

/** Reads a token of this data folder, or creates it on the first start. */
export function loadToken(dataDir: string, file: TokenFile = "token"): string {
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
