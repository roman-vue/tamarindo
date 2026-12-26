import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app, dialog, Menu, protocol, type BrowserWindow, type Tray } from "electron";
import type { Mood } from "../core/mood.ts";
import { readConfig, type Config } from "../server/config.ts";
import { describeError } from "../server/errors.ts";
import { createLogger } from "../server/logger.ts";
import { startServer, type RunningServer } from "../server/server.ts";
import { loadToken } from "../server/token.ts";
import { describeStartError, messagesFor } from "./messages.ts";
import { createMoodPoller, fetchMood, type MoodPoller } from "./mood-poller.ts";
import { createPageHandler, PAGE_SCHEME } from "./page-protocol.ts";
import { createTray } from "./tray.ts";
import { createWindow, lockDownPages } from "./window.ts";

const dev = !app.isPackaged;
const appRoot = app.getAppPath();
const iconPath = join(appRoot, "src/desktop/assets/icon.png");
const logger = createLogger();

let server: RunningServer | undefined;
let poller: MoodPoller | undefined;
let window: BrowserWindow | undefined;
// Electron removes the icon if nothing keeps a reference to it.
let tray: Tray | undefined;
let quitting = false;
let stopped = false;

// The terminal that opened the app may close before it.
process.stdout.on("error", () => {});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => app.quit());
}

app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// Not awaited: Electron is only ready after this module finishes loading.
void run();

async function run(): Promise<void> {
  let config: Config | undefined;
  try {
    config = readConfig({ env: process.env, dev });
    // The browser files go in the data folder, so there is one copy per folder.
    mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
    app.setPath("userData", join(config.dataDir, "electron"));
    if (!app.requestSingleInstanceLock()) {
      logger.info("already_running");
      app.exit(0);
      return;
    }
    app.on("second-instance", () => window?.show());
    app.on("before-quit", stopBeforeQuit);
    await app.whenReady();
    await start(config);
  } catch (error) {
    await failToStart(error, config?.port ?? 0);
  }
}

async function start(config: Config): Promise<void> {
  server = await startServer({
    ...config,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    logger,
  });
  if (quitting) return;
  const { port } = server;
  const token = loadToken(config.dataDir);

  Menu.setApplicationMenu(null);
  protocol.handle(PAGE_SCHEME, createPageHandler(appRoot));
  lockDownPages();

  const { frameSize } = JSON.parse(
    readFileSync(join(appRoot, "src/desktop/assets/tamarindo.json"), "utf8"),
  ) as { frameSize: number };
  const companion = createWindow({ frameSize, iconPath, dev });
  window = companion;

  let shownMood: Mood | undefined;
  const showMood = (mood: Mood) => {
    shownMood = mood;
    companion.webContents.send("mood", mood);
  };
  const moodPoller = createMoodPoller({
    readMood: () => fetchMood(port, token),
    onMood: (mood) => {
      if (mood !== shownMood) showMood(mood);
    },
    onError: (error) => logger.error("mood_failed", describeError(error)),
  });
  poller = moodPoller;

  companion.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    companion.hide();
  });
  companion.on("show", () => moodPoller.start());
  companion.on("hide", () => moodPoller.stop());
  companion.webContents.once("did-finish-load", () => companion.showInactive());

  tray = createTray({
    iconPath,
    window: companion,
    messages: messagesFor(app.getLocale()),
    quit: () => app.quit(),
    // The next poll brings the real mood back.
    previewMood: dev ? showMood : undefined,
  });
}

function stopBeforeQuit(event: Electron.Event): void {
  quitting = true;
  if (stopped) return;
  event.preventDefault();
  poller?.stop();
  void Promise.resolve(server?.close())
    .catch((error: unknown) => logger.error("server_stop_failed", describeError(error)))
    .finally(() => {
      stopped = true;
      tray?.destroy();
      app.quit();
    });
}

async function failToStart(error: unknown, port: number): Promise<void> {
  await app.whenReady();
  const messages = messagesFor(app.getLocale());
  logger.error("start_failed", describeError(error));
  dialog.showErrorBox(messages.startFailed, describeStartError(error, port, messages));
  await server?.close();
  app.exit(1);
}
