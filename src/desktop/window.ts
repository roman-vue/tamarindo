import { join } from "node:path";
import { app, BrowserWindow, screen, session } from "electron";
import { PAGE_URL } from "./page-protocol.ts";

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
    title: "Tamarindo",
    icon: iconPath,
    width: size,
    height: size,
    x: workArea.x + workArea.width - size - SCREEN_MARGIN,
    y: workArea.y + workArea.height - size - SCREEN_MARGIN,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: dev,
      spellcheck: false,
    },
  });
  void window.loadURL(`${PAGE_URL}?scale=${SCALE}`);
  return window;
}

/** The page is local and fixed: it never needs to go anywhere or ask for anything. */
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
