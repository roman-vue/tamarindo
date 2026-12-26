import { Menu, nativeImage, Tray, type BrowserWindow, type MenuItemConstructorOptions } from "electron";
import type { Mood } from "../core/mood.ts";
import type { Messages } from "./messages.ts";
import { MOODS } from "./mood-poller.ts";

const ICON_SIZE = 32;

export interface TrayOptions {
  iconPath: string;
  window: BrowserWindow;
  messages: Messages;
  quit(): void;
  /** Only in development. */
  previewMood?: ((mood: Mood) => void) | undefined;
}

export function createTray({ iconPath, window, messages, quit, previewMood }: TrayOptions): Tray {
  const icon = nativeImage.createFromPath(iconPath).resize({ width: ICON_SIZE, quality: "best" });
  const tray = new Tray(icon);
  const toggle = () => (window.isVisible() ? window.hide() : window.show());

  // Linux only shows a menu change after setting the menu again.
  function updateMenu(): void {
    const items: MenuItemConstructorOptions[] = [
      { label: window.isVisible() ? messages.hide : messages.show, click: toggle },
    ];
    if (previewMood) {
      const submenu = MOODS.map((mood) => ({
        label: messages.moods[mood],
        click: () => previewMood(mood),
      }));
      items.push({ label: messages.preview, submenu });
    }
    items.push({ type: "separator" }, { label: messages.quit, click: quit });
    tray.setContextMenu(Menu.buildFromTemplate(items));
  }

  tray.setToolTip("Tamarindo");
  tray.on("click", toggle);
  window.on("show", updateMenu);
  window.on("hide", updateMenu);
  updateMenu();
  return tray;
}
