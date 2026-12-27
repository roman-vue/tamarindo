/** How many sprite pixels up he is in each step. Every rest frame has 4 free rows on top. */
export const JUMP_STEPS: readonly number[] = [1, 2, 3, 3, 2, 1];
export const JUMP_STEP_MS = 50;

export interface JumpOptions {
  /** Receives the height in whole sprite pixels. Zero is the ground. */
  draw(height: number): void;
  prefersReducedMotion(): boolean;
}

export type Jump = ReturnType<typeof createJump>;

/** Only moves the frame that is on screen: the mood does not change. */
export function createJump({ draw, prefersReducedMotion }: JumpOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function playFrom(step: number): void {
    const height = JUMP_STEPS[step];
    if (height === undefined) {
      timer = undefined;
      draw(0);
      return;
    }
    draw(height);
    timer = setTimeout(() => playFrom(step + 1), JUMP_STEP_MS);
  }

  return {
    start(): void {
      if (timer === undefined && !prefersReducedMotion()) playFrom(0);
    },
    /** Puts him back on the ground at once. */
    cancel(): void {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      draw(0);
    },
  };
}
