import { join } from "node:path";
import { app, BrowserWindow, screen, session } from "electron";
import { z } from "zod";
import { SCALES, type CompanionSizes } from "../core/companion.ts";
import { scaleOf } from "./companion-size.ts";
import { action, type Action } from "./ipc.ts";
import { PAGE_URL } from "./page-protocol.ts";
import type { Rect } from "./placement.ts";

const SCREEN_MARGIN = 24;

export interface WindowOptions {
  frameSize: number;
  iconPath: string;
  sizes: CompanionSizes;
  dev: boolean;
}

/**
 * Compositors like picom draw a shadow around the box of a transparent window.
 * They leave docks alone. A dock is also out of the task bar and on every workspace.
 */
export const WITHOUT_SHADOW = process.platform === "linux" ? ({ type: "dock" } as const) : {};

export function createWindow(options: WindowOptions): BrowserWindow {
  const { frameSize, iconPath, sizes, dev } = options;
  const display = screen.getPrimaryDisplay();
  const { workArea } = display;
  const scale = scaleOf(sizes, display);
  const size = frameSize * scale;
  const base = floatingWindow("preload.cjs", dev);
  const window = new BrowserWindow({
    ...base,
    // The end of a pomodoro sounds without a click before.
    webPreferences: { ...base.webPreferences, autoplayPolicy: "no-user-gesture-required" },
    ...WITHOUT_SHADOW,
    title: "Tamarindo",
    icon: iconPath,
    width: size,
    height: size,
    x: workArea.x + workArea.width - size - SCREEN_MARGIN,
    y: workArea.y + workArea.height - size - SCREEN_MARGIN,
    transparent: true,
    backgroundColor: "#00000000",
  });
  void window.loadURL(`${PAGE_URL}?scale=${scale}`);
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
  frameSize: number;
  onClick(): void;
  onMenu(): unknown;
  onDragStart(): void;
  onDragEnd(): void;
}

/**
 * The window follows the cursor by hand. With "app-region: drag" the page
 * would never see a click.
 */
export function createCompanionActions(options: CompanionActionsOptions): Record<string, Action> {
  const { window, frameSize } = options;
  const nothing = z.undefined();
  let grip: { x: number; y: number; width: number; height: number } | undefined;

  const gripPoint = z.int().min(0).max(frameSize * Math.max(...SCALES));
  const gripInput = z.strictObject({ x: gripPoint, y: gripPoint });

  function followCursor(): void {
    if (!grip) return;
    const { x, y, ...size } = grip;
    const cursor = screen.getCursorScreenPoint();
    window.setBounds({ x: cursor.x - x, y: cursor.y - y, ...size });
  }

  return {
    "companion:click": action(nothing, options.onClick),
    // The answer goes to the page, and what Electron returns here cannot be copied.
    "companion:menu": action(nothing, () => {
      options.onMenu();
    }),
    "companion:drag-start": action(gripInput, (start) => {
      // Setting the size again keeps it from changing with fractional scaling.
      const { width, height } = window.getBounds();
      grip = { ...start, width, height };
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
