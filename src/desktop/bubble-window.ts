import { BrowserWindow } from "electron";
import { z } from "zod";
import { action, type Action } from "./ipc.ts";
import { PAGE_URL } from "./page-protocol.ts";
import { placeBubble, type Rect } from "./placement.ts";
import { floatingWindow, WITHOUT_SHADOW, workAreaOf } from "./window.ts";

export const BUBBLE_PAGE = `${PAGE_URL}bubble.html`;

const SIZE = { width: 152, height: 96 };
const VISIBLE_MS = 6_000;

export type BubbleWindow = ReturnType<typeof createBubbleWindow>;

/** The window only exists while Tamarindo is saying something. */
export function createBubbleWindow(options: {
  companion: BrowserWindow;
  dev: boolean;
  avoid(): Rect | undefined;
}) {
  const { companion, dev, avoid } = options;
  let window: BrowserWindow | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let text = "";

  function close(): void {
    clearTimeout(timer);
    timer = undefined;
    const closing = window;
    window = undefined;
    closing?.destroy();
  }

  const actions: Record<string, Action> = {
    "bubble:text": action(z.undefined(), () => text),
    "bubble:ready": action(z.undefined(), () => {
      if (!window || timer !== undefined) return;
      window.showInactive();
      timer = setTimeout(close, VISIBLE_MS);
    }),
  };

  return {
    say(phrase: string): void {
      close();
      text = phrase;
      const anchor = companion.getBounds();
      const { side, ...bounds } = placeBubble(anchor, SIZE, workAreaOf(companion), avoid());
      const created = new BrowserWindow({
        ...floatingWindow("bubble-preload.cjs", dev),
        ...WITHOUT_SHADOW,
        ...bounds,
        title: "Tamarindo",
        // It never takes the keyboard, not even with a click.
        focusable: false,
        skipTaskbar: true,
        transparent: true,
        backgroundColor: "#00000000",
      });
      window = created;
      created.setIgnoreMouseEvents(true);
      created.on("closed", () => {
        if (window === created) close();
      });
      const tail = Math.round(anchor.x + anchor.width / 2 - bounds.x);
      void created.loadURL(`${BUBBLE_PAGE}?side=${side}&tail=${tail}`);
    },
    close,
    actions,
    contentsId: () => window?.webContents.id,
  };
}
