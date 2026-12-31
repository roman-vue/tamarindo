import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  app,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  protocol,
  screen,
  shell,
  type BrowserWindow,
} from "electron";
import { SCALES, type Scale } from "../core/companion.ts";
import { languageOf } from "../core/language.ts";
import type { CurrentState } from "../core/state.ts";
import { readConfig, type Config } from "../server/config.ts";
import { describeError } from "../server/errors.ts";
import { createLogger } from "../server/logger.ts";
import { startServer, type RunningServer } from "../server/server.ts";
import { loadToken } from "../server/token.ts";
import { createAlarmSound } from "./alarm-sound.ts";
import { createAiClients } from "./ai-clients/ai-clients.ts";
import { createApiClient } from "./api-client.ts";
import { BUBBLE_PAGE, createBubbleWindow } from "./bubble-window.ts";
import { createCompanionSize } from "./companion-size.ts";
import { handleActions } from "./ipc.ts";
import { chooseLocale, keepLanguageCopy, readLanguageCopy } from "./language.ts";
import { chooseLook, type Look, type OneTime } from "./look.ts";
import { describeStartError, messagesFor, type Messages } from "./messages.ts";
import { createPageHandler, PAGE_SCHEME, PAGE_URL } from "./page-protocol.ts";
import { createPanelActions, describePanelError } from "./panel-actions.ts";
import { createPanelWindow, PANEL_PAGE, type PanelWindow } from "./panel-window.ts";
import { choosePhrase } from "./phrases.ts";
import { createPomodoroAlarm, type PomodoroAlarm } from "./pomodoro-alarm.ts";
import { createCsvSaver } from "./save-csv.ts";
import { closeAfterFailedStart } from "./start-failure.ts";
import { createStatePoller, type StatePoller } from "./state-poller.ts";
import { createTray, type AppTray } from "./tray.ts";
import { createCompanionActions, createWindow, lockDownPages } from "./window.ts";

const dev = !app.isPackaged;
const appRoot = app.getAppPath();
const iconPath = join(appRoot, "src/desktop/assets/icon.png");
const logger = createLogger();

let server: RunningServer | undefined;
let poller: StatePoller | undefined;
let alarm: PomodoroAlarm | undefined;
let panel: PanelWindow | undefined;
let celebrate: (() => void) | undefined;
let updateLanguage: (() => Promise<void>) | undefined;
let window: BrowserWindow | undefined;
// Electron removes them if nothing keeps a reference.
let tray: AppTray | undefined;
let notification: Notification | undefined;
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
    await failToStart(error, config);
  }
}

async function start(config: Config): Promise<void> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  server = await startServer({
    ...config,
    timeZone,
    // A new database has no choice yet, so the app is in the language of the system.
    language: languageOf(app.getLocale()),
    logger,
    // Only a signal: the data always comes from the API.
    onChange: (change) => {
      // Only this window has a size, and it changes it by itself.
      if (change === "companion") return;
      // The panel reads its texts again, so it has to wait for the new ones.
      if (change === "language") return void updateLanguage?.();
      // Before the new look is read, which then waits for the celebration.
      if (change === "routine_finished") celebrate?.();
      void poller?.refresh(change);
      panel?.notifyChange(change);
    },
    onAiUse: () => panel?.notifyChange("ai_used"),
  });
  if (quitting) return;
  const api = createApiClient(server.port, loadToken(config.dataDir));
  let locale: string;
  let messages: Messages;
  const readLanguage = async () => {
    const language = await api.language();
    locale = chooseLocale(language, app.getLocale());
    messages = messagesFor(locale);
    keepLanguageCopy(app.getPath("userData"), language);
  };
  await readLanguage();
  if (quitting) return;

  Menu.setApplicationMenu(null);
  protocol.handle(PAGE_SCHEME, createPageHandler(appRoot));
  lockDownPages();

  const { frameSize } = JSON.parse(
    readFileSync(join(appRoot, "src/desktop/assets/tamarindo.json"), "utf8"),
  ) as { frameSize: number };
  const sizes = await api.companionSizes();
  if (quitting) return;
  const companion = createWindow({ frameSize, iconPath, sizes, dev });
  window = companion;
  const companionSize = createCompanionSize({
    window: companion,
    frameSize,
    sizes,
    save: api.saveCompanionSize,
  });
  // Before the panel listens: it goes next to him.
  screen.on("display-metrics-changed", companionSize.settle);
  screen.on("display-removed", companionSize.settle);
  const panelWindow = createPanelWindow({ companion, iconPath, dev });
  panel = panelWindow;
  const bubble = createBubbleWindow({ companion, dev, avoid: panelWindow.bounds });

  updateLanguage = async () => {
    try {
      await readLanguage();
      if (quitting) return;
      tray?.updateMenu();
      bubble.close();
      panelWindow.notifyChange("language");
    } catch (error) {
      logger.error("language_failed", describeError(error));
    }
  };

  const openPanel = () => {
    if (!companion.isVisible()) companion.show();
    panelWindow.open();
  };

  let state: CurrentState | undefined;
  const showLook = (look: Look) => companion.webContents.send("look", look);
  // Not kept for later: a party for something old would be strange.
  const playOnce = (animation: OneTime) => {
    if (companion.isVisible()) companion.webContents.send("one-time", animation);
  };
  celebrate = () => playOnce("celebrate");
  // Also while it is hidden: its page is always there.
  const playSound = () => companion.webContents.send("sound");
  const soundAlarm = createAlarmSound({
    isEnabled: api.sound,
    isQuitting: () => quitting,
    play: playSound,
    onError: (error) => logger.error("sound_failed", describeError(error)),
  });
  const statePoller = createStatePoller({
    readState: api.state,
    onState: (newState, change) => {
      if (quitting) return;
      const previous = state;
      state = newState;
      alarm?.update(newState.pomodoro, newState.routine);
      if (!companion.isVisible()) return;
      showLook(chooseLook(newState));
      const phrase = choosePhrase(messages.phrases, previous, newState, change, new Date());
      if (phrase !== null) bubble.say(phrase);
    },
    onError: (error) => {
      if (!quitting) logger.error("state_failed", describeError(error));
    },
  });
  poller = statePoller;
  alarm = createPomodoroAlarm({
    refresh: () => void statePoller.refresh(),
    ring: (kind) => {
      void soundAlarm();
      notification = new Notification({
        // Without the task: the desktop may keep a history of notifications.
        ...messages.alarms[kind],
        icon: nativeImage.createFromPath(iconPath),
        // Tamarindo makes the same sound on every system, or none.
        silent: true,
      });
      notification.on("click", openPanel);
      notification.show();
    },
  });
  // Timers do not advance while the computer sleeps.
  powerMonitor.on("resume", () => void statePoller.refresh());

  const firstState = await api.state();
  const settings = await api.settings();
  const retention = await api.retention();
  const { invite } = await api.mcpAccess();
  if (quitting) return;
  const unansweredSessionId = firstState.workday.session?.id ?? null;
  connectPages();

  companion.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    companion.hide();
  });
  companion.on("show", () => {
    playOnce("greet");
    statePoller.start();
  });
  companion.on("hide", () => {
    statePoller.stop();
    panelWindow.close();
    bubble.close();
  });

  tray = createTray({
    iconPath,
    window: companion,
    messages: () => messages,
    openPanel,
    quit: () => app.quit(),
    // The next poll brings the real look back.
    preview: dev ? preview : undefined,
  });

  function preview(name: Look | OneTime): void {
    if (name === "greet" || name === "celebrate") playOnce(name);
    else showLook(name);
  }

  const showCompanion = () => {
    companion.showInactive();
    const hasQuestion =
      !settings.workday.answered || unansweredSessionId !== null || retention.ask || invite;
    if (hasQuestion) panelWindow.open();
  };
  if (companion.webContents.isLoading()) {
    companion.webContents.once("did-finish-load", showCompanion);
  } else {
    showCompanion();
  }

  function connectPages(): void {
    const describe = (channel: string, error: unknown): string => {
      const known = describePanelError(channel, error, { messages, locale, timeZone });
      if (!known) logger.error("action_failed", { channel, ...describeError(error) });
      return known ?? messages.errors.failed;
    };
    // A new menu each time: the size depends on the monitor.
    const createMenu = () =>
      Menu.buildFromTemplate([
        { label: messages.openPanel, click: openPanel },
        {
          label: messages.size,
          submenu: SCALES.map((scale) => ({
            label: `x${scale}`,
            type: "radio" as const,
            checked: scale === companionSize.current(),
            click: () => void changeSize(scale),
          })),
        },
        { label: messages.hide, click: () => companion.hide() },
        { type: "separator" },
        { label: messages.quit, click: () => app.quit() },
      ]);

    const saveCsv = createCsvSaver({
      chooseFolder: async () => {
        const choice = {
          title: messages.panel.chooseFile,
          defaultPath: app.getPath("documents"),
          properties: ["openDirectory" as const, "createDirectory" as const],
        };
        const parent = panelWindow.window();
        const { canceled, filePaths } = await (parent
          ? dialog.showOpenDialog(parent, choice)
          : dialog.showOpenDialog(choice));
        return canceled ? null : (filePaths[0] ?? null);
      },
      askReplace: async (name) => {
        const { message, replace, cancel } = messages.fileExists;
        const question = {
          type: "warning" as const,
          message: message(name),
          buttons: [cancel, replace],
          defaultId: 0,
          cancelId: 0,
        };
        const parent = panelWindow.window();
        const { response } = await (parent
          ? dialog.showMessageBox(parent, question)
          : dialog.showMessageBox(question));
        return response === 1;
      },
    });

    const ai = createAiClients({
      name: dev ? "tamarindo-dev" : "tamarindo",
      url: `http://127.0.0.1:${server!.port}/mcp`,
      // The AI programs of Windows start Tamarindo itself, as Node.
      bridge:
        process.platform === "win32"
          ? { program: process.execPath, script: join(appRoot, "dist", "build", "bridge", "main.js") }
          : null,
      tokenFile: async () => (await api.mcpAccess()).tokenFile,
      env: process.env,
      home: homedir(),
      cwd: config.dataDir,
      onFailure: (program, action, exitCode) =>
        logger.error("ai_command_failed", { program, action, exitCode }),
    });

    async function changeSize(scale: Scale): Promise<void> {
      try {
        await companionSize.choose(scale);
        bubble.close();
        panelWindow.place();
      } catch (error) {
        logger.error("size_failed", describeError(error));
      }
    }

    handleActions({
      ipc: ipcMain,
      page: { url: PAGE_URL, contentsId: () => companion.webContents.id },
      actions: createCompanionActions({
        window: companion,
        frameSize,
        onClick: panelWindow.toggle,
        onMenu: () => createMenu().popup({ window: companion }),
        onDragStart: bubble.close,
        onDragEnd: () => {
          companionSize.settle();
          panelWindow.place();
        },
      }),
      describe,
    });
    handleActions({
      ipc: ipcMain,
      page: { url: PANEL_PAGE, contentsId: panelWindow.contentsId },
      actions: createPanelActions({
        api,
        ai,
        copyText: (text) => clipboard.writeText(text),
        locale: () => locale,
        messages: () => messages,
        timeZone,
        unansweredSessionId,
        dataFolder: config.dataDir,
        version: app.getVersion(),
        openLink: (url) => shell.openExternal(url),
        saveCsv,
        playSound,
        fit: panelWindow.fit,
        setWide: panelWindow.setWide,
        close: panelWindow.close,
      }),
      describe,
    });
    handleActions({
      ipc: ipcMain,
      page: { url: BUBBLE_PAGE, contentsId: bubble.contentsId },
      actions: bubble.actions,
      describe,
    });
  }
}

function stopBeforeQuit(event: Electron.Event): void {
  quitting = true;
  if (stopped) return;
  event.preventDefault();
  poller?.stop();
  alarm?.stop();
  void Promise.resolve(server?.close())
    .catch((error: unknown) => logger.error("server_stop_failed", describeError(error)))
    .finally(() => {
      stopped = true;
      tray?.destroy();
      app.quit();
    });
}

async function failToStart(error: unknown, config: Config | undefined): Promise<void> {
  logger.error("start_failed", describeError(error));
  await closeAfterFailedStart({
    app,
    showMessage: () => {
      const language = readLanguageCopy(app.getPath("userData"));
      const messages = messagesFor(chooseLocale(language, app.getLocale()));
      const text = describeStartError(error, config?.port ?? 0, messages);
      dialog.showErrorBox(messages.startFailed, text);
    },
  });
}
