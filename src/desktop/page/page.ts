import type { Mood } from "../../core/mood.ts";
import { createSpritePlayer, type SpriteSheet } from "./sprite-player.ts";

declare global {
  interface Window {
    tamarindo: { onMood(listener: (mood: Mood) => void): void };
  }
}

// The sheet comes from the artist with Spanish names.
const SPRITE_NAMES: Record<Mood, string> = {
  calm: "tranquilo",
  happy: "feliz",
  tired: "cansado",
  sad: "triste",
};

const player = loadSheet().then(createPlayer);
// Subscribes before the sheet is ready, so the first mood is never lost.
window.tamarindo.onMood(async (mood) => (await player).play(SPRITE_NAMES[mood]));

async function loadSheet(): Promise<SpriteSheet> {
  const response = await fetch("/assets/tamarindo.json");
  return (await response.json()) as SpriteSheet;
}

function createPlayer(sheet: SpriteSheet) {
  const scale = Number(new URLSearchParams(location.search).get("scale"));
  const sprite = document.querySelector<HTMLElement>("#sprite")!;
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
