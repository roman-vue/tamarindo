import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[\w-]{43}$/;

/** Reads the token of this data folder, or creates it on the first start. */
export function loadToken(dataDir: string): string {
  const path = join(dataDir, "token");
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
    throw new Error(`The token file is damaged. Delete it to create a new one: ${path}`);
  }
  return token;
}
