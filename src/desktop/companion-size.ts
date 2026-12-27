import { screen, type BrowserWindow } from "electron";
import { DEFAULT_SCALE, type CompanionSizes, type Scale } from "../core/companion.ts";
import { placeCompanion } from "./placement.ts";

export interface CompanionSizeOptions {
  window: BrowserWindow;
  frameSize: number;
  sizes: CompanionSizes;
  save(display: string, scale: Scale): Promise<CompanionSizes>;
}

export type CompanionSize = ReturnType<typeof createCompanionSize>;

/** Each monitor has its own size, because the same pixels measure more on some of them. */
export function createCompanionSize({ window, frameSize, save, ...options }: CompanionSizeOptions) {
  let { sizes } = options;
  let shown = scaleOf(sizes, currentDisplay());

  function currentDisplay(): Electron.Display {
    return screen.getDisplayMatching(window.getBounds());
  }

  /** The size of the monitor where he is, with the whole window inside it. */
  function settle(): void {
    const display = currentDisplay();
    const scale = scaleOf(sizes, display);
    window.setBounds(placeCompanion(window.getBounds(), frameSize * scale, display.workArea));
    if (scale === shown) return;
    shown = scale;
    window.webContents.send("scale", scale);
  }

  return {
    settle,
    current: () => scaleOf(sizes, currentDisplay()),
    async choose(scale: Scale): Promise<void> {
      sizes = await save(String(currentDisplay().id), scale);
      settle();
    },
  };
}

export function scaleOf(sizes: CompanionSizes, display: Electron.Display): Scale {
  return sizes[String(display.id)] ?? DEFAULT_SCALE;
}
