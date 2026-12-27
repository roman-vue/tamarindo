import { createJump } from "./jump.ts";
import { createSpritePlayer, type SpriteSheet } from "./sprite-player.ts";

/** The names that the artist gave to the rows of the sheet. */
export const GREETING = "saludo";
export const CELEBRATION = "celebra";

export interface AnimatorOptions {
  sheet: SpriteSheet;
  /** Receives the top left corner of the frame in the sheet, in sheet pixels. */
  drawFrame(x: number, y: number): void;
  /** Receives how high he is, in whole sprite pixels. */
  drawHeight(height: number): void;
  prefersReducedMotion(): boolean;
}

export type Animator = ReturnType<typeof createAnimator>;

/** Decides what moves: the look, an animation of one time, the jump or nothing. */
export function createAnimator(options: AnimatorOptions) {
  const { sheet, drawFrame, drawHeight, prefersReducedMotion } = options;
  const player = createSpritePlayer({ sheet, draw: drawFrame, prefersReducedMotion });
  const jump = createJump({ draw: drawHeight, prefersReducedMotion });
  /** The one that applies now, and the last one whose row was played. */
  let look: string | undefined;
  let shown: string | undefined;
  let oneTime: string | undefined;
  let dragging = false;

  function showLook(): void {
    if (look === undefined) return;
    jump.cancel();
    if (dragging || look === shown) player.rest(look);
    else player.play(look);
    shown = look;
  }

  return {
    /** Waits for an animation of one time to finish. */
    setLook(name: string): void {
      if (name === look) return;
      look = name;
      if (oneTime === undefined) showLook();
    },

    playOnce(name: typeof GREETING | typeof CELEBRATION): void {
      if (dragging || prefersReducedMotion()) return;
      if (oneTime === CELEBRATION || oneTime === name) return;
      jump.cancel();
      oneTime = name;
      player.play(name, () => {
        oneTime = undefined;
        showLook();
      });
    },

    // Some frames of a row touch the top, and there he is moving already.
    jump(): void {
      if (!dragging && !player.isPlaying()) jump.start();
    },

    /** Everything stops until the user drops him. */
    startDrag(): void {
      dragging = true;
      jump.cancel();
      const current = look ?? oneTime;
      oneTime = undefined;
      if (look !== undefined) showLook();
      else if (current !== undefined) player.rest(current);
    },
    endDrag(): void {
      dragging = false;
    },
  };
}
