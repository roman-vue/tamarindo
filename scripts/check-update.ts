/**
 * Installs the published version in Windows and updates it to two newer packages,
 * with the app and the stdio bridge open. It uses the real folders of the user,
 * so it only runs in CI. The two folders are the outputs of "npm run package:win".
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const PORT = 4780;
const URL = `http://127.0.0.1:${PORT}`;
const NOTE = "Comprar café y piña 🍍";
const INSTALL_TIMEOUT_MS = 120_000;
/** The installer writes these, so they are not in the package. */
const ONLY_INSTALLED = ["Uninstall Tamarindo.exe", "uninstallerIcon.ico"];

const [published, ...folders] = process.argv.slice(2);
if (!published || folders.length !== 2) {
  throw new Error("Usage: node scripts/check-update.ts <published installer> <folder> <newer folder>");
}
if (process.platform !== "win32" || !process.env["CI"]) {
  throw new Error("It replaces the installed Tamarindo, so it only runs in the Windows of CI");
}

interface Package {
  installer: string;
  version: string;
  /** The hash of each file, by its path. */
  files: Map<string, string>;
}

const packages = folders.map(readPackage);
const data = join(process.env["LOCALAPPDATA"]!, "tamarindo");
/** What the settings of an AI program have. An update must not change it. */
let bridge: { command: string; args: string[] };
let app: ChildProcess | undefined;
let current = 0;
const failures: string[] = [];

async function main(): Promise<void> {
  await runInstaller(resolve(published!));
  const old = compareFiles(findInstalled()!.folder, packages[0]!.files);
  assert.ok(old.length > 0, "this check does not see the files of an old version");
  await openApp();
  await request("POST", "/notes", { content: NOTE });
  await request("PUT", "/settings/language", { language: "en" });

  await check("updates from the published version, with the app open", async () => {
    await update(packages[0]!);
  });
  const { folder } = findInstalled()!;
  bridge = {
    command: join(folder, "Tamarindo.exe"),
    args: [
      join(folder, "resources", "app.asar", "dist", "build", "bridge", "main.js"),
      `${URL}/mcp`,
      join(data, "mcp-token"),
    ],
  };

  await check("does not update when it cannot, and keeps the old version whole", async () => {
    const before = packages[current]!;
    const unlock = await lockFile(join(folder, "resources", "app.asar"));
    const stop = keepOpeningBridge(1);
    try {
      await assert.rejects(runInstaller(packages[1 - current]!.installer), /exit code/);
    } finally {
      await stop();
      await unlock();
    }
    await expectWorking(before);
  });

  for (const { name, bridges, open } of [
    { name: "updates with nothing open", bridges: 0, open: false },
    { name: "updates with the app open", bridges: 0, open: true },
    { name: "updates with only one bridge open", bridges: 1, open: false },
    { name: "updates with three bridges open", bridges: 3, open: false },
    { name: "updates with the app and two bridges open", bridges: 2, open: true },
  ]) {
    await check(name, async () => {
      if (open) await openApp();
      const clients = [];
      for (let i = 0; i < bridges; i++) clients.push(await connect());
      try {
        await update(nextPackage());
      } finally {
        for (const client of clients) await client.close().catch(() => {});
      }
    });
  }

  // It has to work no matter in which moment of the update the bridge opens.
  for (const pauseMs of [1, 10, 100, 1000]) {
    await check(`updates while something opens the bridge again after ${pauseMs} ms`, async () => {
      const stop = keepOpeningBridge(pauseMs);
      try {
        await update(nextPackage());
      } finally {
        await stop();
      }
    });
  }

  await check("uninstalls with one bridge open and keeps the notes", async () => {
    const client = await connect();
    try {
      await uninstall();
    } finally {
      await client.close().catch(() => {});
    }
  });
}

async function uninstall(): Promise<void> {
  const { folder } = findInstalled()!;
  // With "_?" it waits until the end, but then it cannot delete itself.
  const uninstaller = join(folder, "Uninstall Tamarindo.exe");
  const child = spawn(uninstaller, ["/S", `_?=${folder}`], { stdio: "ignore" });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, "the exit code of the uninstaller");
  assert.equal(findInstalled(), null, "Windows still shows it");
  const left = existsSync(folder) ? [...hashFiles(folder).keys()] : [];
  assert.deepEqual(left.filter((path) => !ONLY_INSTALLED.includes(path)), [], "files left behind");
  assert.ok(existsSync(join(data, "tamarindo.db")), "the notes were deleted");
}

function nextPackage(): Package {
  current = 1 - current;
  return packages[current]!;
}

async function check(name: string, action: () => Promise<void>): Promise<void> {
  const start = performance.now();
  const seconds = () => `${((performance.now() - start) / 1000).toFixed(1)} s`;
  try {
    await action();
    console.log(`ok: ${name} (${seconds()})`);
  } catch (error) {
    failures.push(name);
    console.log(`FAILED: ${name} (${seconds()})\n${error instanceof Error ? error.message : error}`);
  }
  // The next one starts from a whole installation, whatever happened here.
  await closeApp();
  closeEverything();
}

async function update(next: Package): Promise<void> {
  await runInstaller(next.installer);
  await expectWorking(next);
}

async function expectWorking({ version, files }: Package): Promise<void> {
  const installed = findInstalled();
  assert.equal(installed?.version, version, "the version that Windows shows");
  assert.deepEqual(compareFiles(installed.folder, files), [], "the installed files");
  assert.ok(!waitsForRestart(installed.folder), "Windows needs to restart");

  await closeApp();
  await openApp();
  const notes = await request("GET", "/notes");
  assert.ok(JSON.stringify(notes).includes(NOTE), "the note is not there");
  assert.equal(await request("GET", "/settings/language"), "en", "the setting changed");
  if (!bridge) return;
  const client = await connect();
  try {
    const { content, isError } = await client.callTool({
      name: "search_notes",
      arguments: { query: "cafe" },
    });
    assert.ok(!isError && JSON.stringify(content).includes("Comprar"), "the AI cannot read the note");
  } finally {
    await client.close();
  }
}

/** Without windows, so nobody has to answer. */
async function runInstaller(path: string): Promise<void> {
  const installer = spawn(path, ["/S"], { stdio: "ignore" });
  const exited = once(installer, "exit");
  const ended = await Promise.race([exited, sleep(INSTALL_TIMEOUT_MS, null, { ref: false })]);
  if (!ended) {
    installer.kill();
    throw new Error("The installer did not end");
  }
  assert.equal(ended[0], 0, "the exit code of the installer");
}

function readPackage(folder: string): Package {
  const name = readdirSync(folder).find((file) => file.endsWith("-setup.exe"))!;
  return {
    installer: resolve(folder, name),
    version: /^tamarindo-(.+)-x64-setup\.exe$/.exec(name)![1]!,
    files: hashFiles(join(folder, "win-unpacked")),
  };
}

function hashFiles(folder: string): Map<string, string> {
  const root = resolve(folder);
  const hashes = new Map<string, string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
    hashes.set(relative(root, path), hash);
  }
  return hashes;
}

/** What is missing, old or should not be there. */
function compareFiles(folder: string, expected: Map<string, string>): string[] {
  const installed = hashFiles(folder);
  const problems: string[] = [];
  for (const [path, hash] of expected) {
    if (!installed.has(path)) problems.push(`missing: ${path}`);
    else if (installed.get(path) !== hash) problems.push(`not the new one: ${path}`);
  }
  for (const path of installed.keys()) {
    if (!expected.has(path) && !ONLY_INSTALLED.includes(path)) problems.push(`left behind: ${path}`);
  }
  return problems;
}

function powershell(command: string): string {
  // Something that is not there is an empty answer, not a failure.
  const args = ["-NoProfile", "-Command", `${command}; exit 0`];
  return execFileSync("powershell.exe", args, { encoding: "utf8" }).trim();
}

/** What Windows shows in the list of installed apps. */
function findInstalled(): { version: string; folder: string } | null {
  const text = powershell(`
    Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -like 'Tamarindo*' } |
      ForEach-Object { $_.DisplayVersion + '|' + $_.UninstallString }
  `);
  if (text === "") return null;
  assert.ok(!text.includes("\n"), "Tamarindo is installed twice");
  const [version, uninstaller] = text.split("|") as [string, string];
  return { version, folder: /^"(.+)\\[^\\]+"/.exec(uninstaller)![1]! };
}

/** Files that Windows changes the next time it starts. */
function waitsForRestart(folder: string): boolean {
  const key = "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager";
  const pending = powershell(
    `(Get-ItemProperty '${key}' -ErrorAction SilentlyContinue).PendingFileRenameOperations`,
  );
  return pending.toLowerCase().includes(folder.toLowerCase());
}

/** Like an antivirus that is reading it. Node always lets others move an open file. */
async function lockFile(path: string): Promise<() => Promise<void>> {
  const command = `$f = [IO.File]::Open('${path}', 'Open', 'Read', 'Read'); 'locked'; [Console]::ReadLine()`;
  const holder = spawn("powershell.exe", ["-NoProfile", "-Command", command], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const exited = once(holder, "exit");
  const [answer] = await Promise.race([once(holder.stdout, "data"), exited]);
  assert.match(String(answer), /locked/, "the file could not be locked");
  return async () => {
    holder.stdin.end("\n");
    await exited;
  };
}

function closeEverything(): void {
  try {
    execFileSync("taskkill.exe", ["/F", "/T", "/IM", "Tamarindo.exe"], { stdio: "ignore" });
  } catch {
    // Nothing was open.
  }
}

async function openApp(): Promise<void> {
  const { folder } = findInstalled()!;
  const opened = spawn(join(folder, "Tamarindo.exe"), [], { stdio: "ignore" });
  let failure: Error | undefined;
  opened.on("error", (error) => (failure = error));
  app = opened;
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (failure) throw failure;
    if (opened.exitCode !== null) throw new Error(`Tamarindo ended with code ${opened.exitCode}`);
    if (await fetch(`${URL}/health`).then(({ ok }) => ok, () => false)) return;
    if (Date.now() > deadline) throw new Error("Tamarindo did not open");
    await sleep(100);
  }
}

async function closeApp(): Promise<void> {
  const open = app;
  app = undefined;
  if (!open || open.exitCode !== null || open.signalCode !== null || !open.pid) return;
  const exited = once(open, "exit");
  open.kill();
  await exited;
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  const name = readdirSync(data).find((file) => file.startsWith("token"))!;
  const response = await fetch(URL + path, {
    method,
    headers: {
      authorization: `Bearer ${readFileSync(join(data, name), "utf8").trim()}`,
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, `${method} ${path} answered ${response.status}`);
  return ((await response.json()) as { data: unknown }).data;
}

async function connect(): Promise<Client> {
  const transport = new StdioClientTransport({
    ...bridge,
    env: { ELECTRON_RUN_AS_NODE: "1" },
    stderr: "ignore",
  });
  const client = new Client({ name: "tamarindo-check", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

/** Like an AI program that does not accept that the bridge ended. */
function keepOpeningBridge(pauseMs: number): () => Promise<void> {
  let open: ChildProcess | undefined;
  let stopped = false;
  let opened = 0;
  let refused = 0;
  const loop = (async () => {
    while (!stopped) {
      try {
        const child = spawn(bridge.command, bridge.args, {
          stdio: ["pipe", "ignore", "ignore"],
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        });
        open = child;
        child.stdin.on("error", () => {});
        await once(child, "spawn");
        opened++;
        if (child.exitCode === null && child.signalCode === null) await once(child, "exit");
      } catch {
        // While the installer changes the program, Windows does not open it.
        refused++;
      }
      await sleep(pauseMs);
    }
  })();
  return async () => {
    stopped = true;
    open?.kill();
    await loop;
    console.log(`(the bridge opened ${opened} times, and could not ${refused} times)`);
  };
}

// Before anything that closes or changes it.
assert.ok(!existsSync(data) && !findInstalled(), "Tamarindo is already in this computer");
try {
  await main();
} finally {
  await closeApp();
  closeEverything();
}
if (failures.length > 0) {
  console.log(`\n${failures.length} failed: ${failures.join("; ")}`);
  process.exitCode = 1;
}
