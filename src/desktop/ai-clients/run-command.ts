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
export function cleanEnvironment(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const { APPDIR: appDir, APPIMAGE: _image, ARGV0: _name, OWD: _folder, ...rest } = env;
  if (platform === "win32") {
    // Windows writes it "Path". A copy of the environment tells them apart.
    const key = Object.keys(rest).find((name) => name.toUpperCase() === "PATH");
    if (key !== undefined && key !== "PATH") {
      rest["PATH"] = rest[key];
      delete rest[key];
    }
  }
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

/**
 * npm adds a .cmd, which only runs with a shell. These are the real programs, from
 * the folder of that .cmd.
 */
const NPM_PROGRAMS: Record<string, string[]> = {
  claude: ["@anthropic-ai/claude-code/bin/claude.exe"],
  codex: ["@openai/codex/node_modules/", ""].map(
    (parent) =>
      `${parent}@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe`,
  ),
  opencode: ["opencode-ai/bin/opencode.exe", "@opencode/cli/bin/opencode.exe"],
};

/** Null if it is not there. An app opened from the menu may not have the folders of the user. */
export function findProgram(
  name: string,
  {
    env,
    home,
    platform = process.platform,
  }: { env: NodeJS.ProcessEnv; home: string; platform?: NodeJS.Platform | undefined },
): string | null {
  const folders = [
    // A relative folder would depend on where the app was opened.
    ...(env["PATH"] ?? "").split(delimiter).filter(isAbsolute),
    join(home, ".local/bin"),
    join(home, ".opencode/bin"),
    join(home, ".npm-global/bin"),
    join(home, ".volta/bin"),
    join(home, ".bun/bin"),
  ];
  if (platform !== "win32") {
    folders.push("/usr/local/bin", "/opt/homebrew/bin");
    return folders.map((folder) => join(folder, name)).find(isProgram) ?? null;
  }
  const { APPDATA: roaming, LOCALAPPDATA: local } = env;
  if (roaming) folders.push(join(roaming, "npm"));
  if (local) folders.push(join(local, "Programs/OpenAI/Codex/bin"));
  const fromNpm = (NPM_PROGRAMS[name] ?? []).map((path) => join("node_modules", path));
  return (
    folders
      .flatMap((folder) => [`${name}.exe`, ...fromNpm].map((path) => join(folder, path)))
      .find(isProgram) ?? null
  );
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
