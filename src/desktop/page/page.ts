import type { Look, OneTime } from "../look.ts";
import { CELEBRATION, createAnimator, GREETING } from "./animator.ts";
import { playChime } from "./chime.ts";
import { createPressTracker, type Grip } from "./drag.ts";
import type { SpriteSheet } from "./sprite-player.ts";

declare global {
  interface Window {
    tamarindo: {
      onLook(listener: (look: Look) => void): void;
      onOneTime(listener: (animation: OneTime) => void): void;
      onSound(listener: () => void): void;
      onScale(listener: (scale: number) => void): void;
      click(): Promise<unknown>;
      openMenu(): Promise<unknown>;
      startDrag(grip: Grip): Promise<unknown>;
      moveDrag(): Promise<unknown>;
      endDrag(): Promise<unknown>;
    };
  }
}

// The sheet comes from the artist with Spanish names.
const LOOK_NAMES: Record<Look, string> = {
  tired: "cansado",
  focus: "concentrado",
  break: "descanso",
  happy: "feliz",
  sad: "triste",
  calm: "tranquilo",
};
const ONE_TIME_NAMES = { greet: GREETING, celebrate: CELEBRATION } as const;

const sprite = document.querySelector<HTMLElement>("#sprite")!;
const companion = loadSheet().then(createCompanion);
// Subscribes before the sheet is ready, so the first look is never lost.
window.tamarindo.onLook(async (look) => (await companion).setLook(LOOK_NAMES[look]));
window.tamarindo.onOneTime(async (name) => (await companion).playOnce(ONE_TIME_NAMES[name]));
window.tamarindo.onScale(async (scale) => (await companion).setScale(scale));
window.tamarindo.onSound(() => playChime());

listenToPointer();

function listenToPointer(): void {
  const { click, openMenu, startDrag, moveDrag, endDrag } = window.tamarindo;
  const press = createPressTracker({
    onClick: clickCompanion,
    onDragStart: (grip) => {
      void companion.then(({ startDrag: stop }) => stop());
      void startDrag(grip);
    },
    onDragMove: () => void moveDrag(),
    onDragEnd: () => {
      void companion.then(({ endDrag: resume }) => resume());
      void endDrag();
    },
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
    clickCompanion();
  });

  function clickCompanion(): void {
    void companion.then(({ jump }) => jump());
    void click();
  }
}

async function loadSheet(): Promise<SpriteSheet> {
  const response = await fetch("/assets/tamarindo.json");
  return (await response.json()) as SpriteSheet;
}

function createCompanion(sheet: SpriteSheet) {
  const columns = Math.max(...Object.values(sheet.states).map((state) => state.frames));
  let scale = Number(new URLSearchParams(location.search).get("scale"));
  let frame = { x: 0, y: 0 };
  let height = 0;
  sprite.style.backgroundImage = `url("/assets/${sheet.image}")`;

  function draw(): void {
    const size = `${sheet.frameSize * scale}px`;
    sprite.style.width = size;
    sprite.style.height = size;
    sprite.style.backgroundSize = `${columns * sheet.frameSize * scale}px auto`;
    sprite.style.backgroundPosition = `${-frame.x * scale}px ${-frame.y * scale}px`;
    // Moves the whole box: another background position would show the next row.
    sprite.style.transform = height === 0 ? "" : `translateY(${-height * scale}px)`;
  }

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const animator = createAnimator({
    sheet,
    drawFrame: (x, y) => {
      frame = { x, y };
      draw();
    },
    drawHeight: (newHeight) => {
      height = newHeight;
      draw();
    },
    prefersReducedMotion: () => motion.matches,
  });

  return {
    ...animator,
    setScale(newScale: number): void {
      scale = newScale;
      draw();
    },
  };
}
