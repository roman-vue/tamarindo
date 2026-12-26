import type { Mood } from "../../core/mood.ts";
import { createPressTracker, type Grip } from "./drag.ts";
import { createSpritePlayer, type SpriteSheet } from "./sprite-player.ts";

declare global {
  interface Window {
    tamarindo: {
      onMood(listener: (mood: Mood) => void): void;
      click(): Promise<unknown>;
      openMenu(): Promise<unknown>;
      startDrag(grip: Grip): Promise<unknown>;
      moveDrag(): Promise<unknown>;
      endDrag(): Promise<unknown>;
    };
  }
}

// The sheet comes from the artist with Spanish names.
const SPRITE_NAMES: Record<Mood, string> = {
  calm: "tranquilo",
  happy: "feliz",
  tired: "cansado",
  sad: "triste",
};

const sprite = document.querySelector<HTMLElement>("#sprite")!;
const player = loadSheet().then(createPlayer);
// Subscribes before the sheet is ready, so the first mood is never lost.
window.tamarindo.onMood(async (mood) => (await player).play(SPRITE_NAMES[mood]));

listenToPointer();

function listenToPointer(): void {
  const { click, openMenu, startDrag, moveDrag, endDrag } = window.tamarindo;
  const press = createPressTracker({
    onClick: () => void click(),
    onDragStart: (grip) => void startDrag(grip),
    onDragMove: () => void moveDrag(),
    onDragEnd: () => void endDrag(),
  });

  sprite.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    // Keeps getting events when the cursor is faster than the window.
    sprite.setPointerCapture(event.pointerId);
    press.down(event);
  });
  sprite.addEventListener("pointermove", (event) => press.move(event));
  sprite.addEventListener("pointerup", (event) => {
    if (event.button === 0) press.up();
  });
  sprite.addEventListener("pointercancel", () => press.cancel());
  sprite.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    press.cancel();
    void openMenu();
  });
  sprite.addEventListener("keydown", (event) => {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    void click();
  });
}

async function loadSheet(): Promise<SpriteSheet> {
  const response = await fetch("/assets/tamarindo.json");
  return (await response.json()) as SpriteSheet;
}

function createPlayer(sheet: SpriteSheet) {
  const scale = Number(new URLSearchParams(location.search).get("scale"));
  const columns = Math.max(...Object.values(sheet.states).map((state) => state.frames));
  const size = `${sheet.frameSize * scale}px`;
  sprite.style.width = size;
  sprite.style.height = size;
  sprite.style.backgroundImage = `url("/assets/${sheet.image}")`;
  sprite.style.backgroundSize = `${columns * sheet.frameSize * scale}px auto`;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  return createSpritePlayer({
    sheet,
    draw: (x, y) => {
      sprite.style.backgroundPosition = `${-x * scale}px ${-y * scale}px`;
    },
    prefersReducedMotion: () => reducedMotion.matches,
  });
}
