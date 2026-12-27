import { BrowserWindow, screen } from "electron";
import type { PanelChange } from "./panel-contract.ts";
import { PAGE_URL } from "./page-protocol.ts";
import { placePanel, type Rect } from "./placement.ts";
import { floatingWindow, workAreaOf } from "./window.ts";

export const PANEL_PAGE = `${PAGE_URL}panel.html`;

const PANEL_WIDTH = 340;
/** For the view with every note. */
const WIDE_PANEL_WIDTH = 460;

export type PanelWindow = ReturnType<typeof createPanelWindow>;

/** The window only exists while the panel is open. */
export function createPanelWindow(options: {
  companion: BrowserWindow;
  iconPath: string;
  dev: boolean;
}) {
  const { companion, iconPath, dev } = options;
  let window: BrowserWindow | undefined;
  let height = 0;
  let width = PANEL_WIDTH;

  function place(): void {
    if (!window || height === 0) return;
    window.setBounds(
      placePanel(companion.getBounds(), { width, height }, workAreaOf(companion)),
    );
  }

  function open(): void {
    if (window) {
      if (window.isVisible()) window.focus();
      return;
    }
    const created = new BrowserWindow({
      ...floatingWindow("panel-preload.cjs", dev),
      title: "Tamarindo",
      icon: iconPath,
      width: PANEL_WIDTH,
      height: PANEL_WIDTH,
      skipTaskbar: true,
      backgroundColor: "#FBF7EE",
    });
    window = created;
    height = 0;
    width = PANEL_WIDTH;
    created.on("closed", () => {
      if (window === created) window = undefined;
    });
    void created.loadURL(PANEL_PAGE);
  }

  function close(): void {
    const closing = window;
    window = undefined;
    closing?.destroy();
  }

  screen.on("display-metrics-changed", place);
  screen.on("display-removed", place);

  return {
    open,
    close,
    toggle(): void {
      if (window) close();
      else open();
    },
    place,
    /** The page calls it after drawing, so the window never shows up empty. */
    fit(contentHeight: number): void {
      if (!window) return;
      height = contentHeight;
      place();
      if (!window.isVisible()) window.show();
    },
    setWide(wide: boolean): void {
      width = wide ? WIDE_PANEL_WIDTH : PANEL_WIDTH;
      place();
    },
    notifyChange(change: PanelChange): void {
      window?.webContents.send("panel:changed", change);
    },
    bounds(): Rect | undefined {
      return window?.isVisible() ? window.getBounds() : undefined;
    },
    contentsId: () => window?.webContents.id,
    /** The parent of a dialog, so it does not open behind the panel. */
    window: () => window,
  };
}
