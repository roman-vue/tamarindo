import { Menu, nativeImage, Tray, type BrowserWindow, type MenuItemConstructorOptions } from "electron";
import { LOOKS, ONE_TIME, type Look, type OneTime } from "./look.ts";
import type { Messages } from "./messages.ts";

const ICON_SIZE = 32;

export interface TrayOptions {
  iconPath: string;
  window: BrowserWindow;
  /** The language may change. */
  messages(): Messages;
  openPanel(): void;
  quit(): void;
  /** Only in development. */
  preview?: ((animation: Look | OneTime) => void) | undefined;
}

export type AppTray = ReturnType<typeof createTray>;

export function createTray(options: TrayOptions) {
  const { iconPath, window, openPanel, quit, preview } = options;
  const icon = nativeImage.createFromPath(iconPath).resize({ width: ICON_SIZE, quality: "best" });
  const tray = new Tray(icon);
  const toggle = () => (window.isVisible() ? window.hide() : window.show());

  // Linux only shows a menu change after setting the menu again.
  function updateMenu(): void {
    const messages = options.messages();
    const items: MenuItemConstructorOptions[] = [
      { label: messages.openPanel, click: openPanel },
      { label: window.isVisible() ? messages.hide : messages.show, click: toggle },
    ];
    if (preview) {
      const submenu = [...LOOKS, ...ONE_TIME].map((name) => ({
        label: messages.looks[name],
        click: () => preview(name),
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
  return { updateMenu, destroy: () => tray.destroy() };
}
