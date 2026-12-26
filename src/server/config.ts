import { homedir } from "node:os";
import { join, resolve } from "node:path";

const DEFAULT_PORT = 4780;
const DEV_PORT = 4781;

export interface Config {
  port: number;
  dataDir: string;
  allowedOrigins: string[];
}

export interface ConfigSource {
  env: NodeJS.ProcessEnv;
  /** Development uses its own folder and port, so it never touches the user's data. */
  dev: boolean;
  platform?: NodeJS.Platform;
  home?: string;
}

export function readConfig(source: ConfigSource): Config {
  const { env, dev } = source;
  return {
    port: parsePort(env["TAMARINDO_PORT"], dev ? DEV_PORT : DEFAULT_PORT),
    dataDir: env["TAMARINDO_DATA_DIR"]
      ? resolve(env["TAMARINDO_DATA_DIR"])
      : defaultDataDir(source),
    allowedOrigins: parseOrigins(env["TAMARINDO_ALLOWED_ORIGINS"]),
  };
}

function defaultDataDir({ env, dev, platform = process.platform, home = homedir() }: ConfigSource) {
  const folder = dev ? "tamarindo-dev" : "tamarindo";
  if (platform === "win32") {
    return join(env["LOCALAPPDATA"] || join(home, "AppData", "Local"), folder);
  }
  if (platform === "darwin") return join(home, "Library", "Application Support", folder);
  return join(env["XDG_DATA_HOME"] || join(home, ".local", "share"), folder);
}

function parsePort(text: string | undefined, fallback: number): number {
  if (!text) return fallback;
  const port = Number(text);
  if (!/^\d+$/.test(text) || port < 1024 || port > 65535) {
    throw new Error("TAMARINDO_PORT must be a whole number from 1024 to 65535");
  }
  return port;
}

function parseOrigins(text = ""): string[] {
  const origins = text
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");
  for (const origin of origins) {
    // Also rejects "null", which any sandboxed page can send.
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error("TAMARINDO_ALLOWED_ORIGINS must be a list like http://localhost:5173");
    }
  }
  return origins;
}
