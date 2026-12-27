import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

export interface CommandResult {
  /** Null when it did not start, or did not finish in time. */
  exitCode: number | null;
  /** It may have secrets of other programs: read it, but never show or log it. */
  output: string;
}

export type Run = (file: string, args: readonly string[]) => Promise<CommandResult>;

/** Runs a program without a shell, so no text can turn into another command. */
export function createRunner(options: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Run {
  const { cwd, timeoutMs = TIMEOUT_MS } = options;
  return (file, args) =>
    new Promise((resolve) => {
      const path = [dirname(file), options.env["PATH"]].filter(Boolean).join(delimiter);
      const child = execFile(
        file,
        args,
        {
          cwd,
          // Some of these programs need the Node that is next to them.
          env: { ...options.env, PATH: path },
          timeout: timeoutMs,
          maxBuffer: MAX_OUTPUT_BYTES,
          shell: false,
        },
        (error, stdout, stderr) => {
          const code = error ? error.code : 0;
          // Not the error: its message has the whole command and its output.
          resolve({
            exitCode: typeof code === "number" ? code : null,
            output: stripColors(`${stdout}\n${stderr}`),
          });
        },
      );
      // Nobody can answer a question of the program.
      child.stdin?.on("error", () => {});
      child.stdin?.end();
    });
}

/**
 * The AppImage adds its own folders for its libraries. With them, another
 * program could load the wrong ones.
 */
export function cleanEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { APPDIR: appDir, APPIMAGE: _image, ARGV0: _name, OWD: _folder, ...rest } = env;
  if (!appDir) return rest;
  const isOwn = (path: string) => path === appDir || path.startsWith(`${appDir}/`);
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value = ""] of Object.entries(rest)) {
    if (!value.includes(appDir)) {
      clean[key] = value;
      continue;
    }
    const kept = value.split(delimiter).filter((path) => !isOwn(path));
    if (kept.some((path) => path !== "")) clean[key] = kept.join(delimiter);
  }
  return clean;
}

/** Null if it is not there. An app opened from the menu may not have the folders of the user. */
export function findProgram(
  name: string,
  { env, home }: { env: NodeJS.ProcessEnv; home: string },
): string | null {
  const folders = [
    // A relative folder would depend on where the app was opened.
    ...(env["PATH"] ?? "").split(delimiter).filter(isAbsolute),
    join(home, ".local/bin"),
    join(home, ".opencode/bin"),
    join(home, ".npm-global/bin"),
    join(home, ".volta/bin"),
    join(home, ".bun/bin"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
  ];
  return folders.map((folder) => join(folder, name)).find(isProgram) ?? null;
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function stripColors(text: string): string {
  return text.replace(/\u001b\[[\d;?]*[A-Za-z]/g, "");
}
