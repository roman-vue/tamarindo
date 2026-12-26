import { join } from "node:path";
import { app, BrowserWindow, screen, session } from "electron";
import { z } from "zod";
import { action, type Action } from "./ipc.ts";
import { PAGE_URL } from "./page-protocol.ts";
import type { Rect } from "./placement.ts";

/** Whole numbers only: 2 or 3. */
const SCALE = 2;
const SCREEN_MARGIN = 24;

export interface WindowOptions {
  frameSize: number;
  iconPath: string;
  dev: boolean;
}

export function createWindow({ frameSize, iconPath, dev }: WindowOptions): BrowserWindow {
  const size = frameSize * SCALE;
  const { workArea } = screen.getPrimaryDisplay();
  const window = new BrowserWindow({
    ...floatingWindow("preload.cjs", dev),
    title: "Tamarindo",
    icon: iconPath,
    width: size,
    height: size,
    x: workArea.x + workArea.width - size - SCREEN_MARGIN,
    y: workArea.y + workArea.height - size - SCREEN_MARGIN,
    transparent: true,
    backgroundColor: "#00000000",
  });
  void window.loadURL(`${PAGE_URL}?scale=${SCALE}`);
  return window;
}

/** What Tamarindo, the panel and the bubble have in common. */
export function floatingWindow(preload: string, dev: boolean) {
  return {
    show: false,
    frame: false,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: join(import.meta.dirname, preload),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: dev,
      spellcheck: false,
    },
  } satisfies Electron.BrowserWindowConstructorOptions;
}

/** The free part of the screen where the window is. */
export function workAreaOf(window: BrowserWindow): Rect {
  return screen.getDisplayMatching(window.getBounds()).workArea;
}

export interface CompanionActionsOptions {
  window: BrowserWindow;
  onClick(): void;
  onMenu(): void;
  onDragStart(): void;
  onDragEnd(): void;
}

/**
 * The window follows the cursor by hand. With "app-region: drag" the page
 * would never see a click.
 */
export function createCompanionActions(options: CompanionActionsOptions): Record<string, Action> {
  const { window } = options;
  const nothing = z.undefined();
  // Setting the size again keeps it from changing with fractional scaling.
  const { width, height } = window.getBounds();
  let grip: { x: number; y: number } | undefined;

  const gripInput = z.strictObject({
    x: z.int().min(0).max(width),
    y: z.int().min(0).max(height),
  });

  function followCursor(): void {
    if (!grip) return;
    const cursor = screen.getCursorScreenPoint();
    window.setBounds({ x: cursor.x - grip.x, y: cursor.y - grip.y, width, height });
  }

  return {
    "companion:click": action(nothing, options.onClick),
    "companion:menu": action(nothing, options.onMenu),
    "companion:drag-start": action(gripInput, (start) => {
      grip = start;
      options.onDragStart();
    }),
    "companion:drag-move": action(nothing, followCursor),
    "companion:drag-end": action(nothing, () => {
      grip = undefined;
      options.onDragEnd();
    }),
  };
}

/** The pages are local and fixed: they never need to go anywhere or ask for anything. */
export function lockDownPages(): void {
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-frame-navigate", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) =>
    answer(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
}
