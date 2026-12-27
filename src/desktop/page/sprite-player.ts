export interface SpriteState {
  row: number;
  frames: number;
  durationsMs: number[];
  restFrame: number;
}

export interface SpriteSheet {
  frameSize: number;
  image: string;
  states: Record<string, SpriteState>;
}

export interface SpritePlayerOptions {
  sheet: SpriteSheet;
  /** Receives the top left corner of the frame in the sheet, in sheet pixels. */
  draw(x: number, y: number): void;
  prefersReducedMotion(): boolean;
}

export type SpritePlayer = ReturnType<typeof createSpritePlayer>;

export function createSpritePlayer({ sheet, draw, prefersReducedMotion }: SpritePlayerOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function findState(name: string): SpriteState {
    const state = sheet.states[name];
    if (!state) throw new Error(`Unknown sprite state: ${name}`);
    return state;
  }

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  function drawFrame(state: SpriteState, frame: number): void {
    draw(frame * sheet.frameSize, state.row * sheet.frameSize);
  }

  function playFrom(state: SpriteState, frame: number, onEnd?: () => void): void {
    if (frame >= state.frames) {
      timer = undefined;
      drawFrame(state, state.restFrame);
      onEnd?.();
      return;
    }
    drawFrame(state, frame);
    timer = setTimeout(() => playFrom(state, frame + 1, onEnd), state.durationsMs[frame]);
  }

  return {
    isPlaying: () => timer !== undefined,
    /** Plays the row once and stays on its rest frame. Cancels the current animation. */
    play(name: string, onEnd?: () => void): void {
      const state = findState(name);
      stop();
      playFrom(state, prefersReducedMotion() ? state.frames : 0, onEnd);
    },
    /** Goes to its rest frame at once. Cancels the current animation. */
    rest(name: string): void {
      const state = findState(name);
      stop();
      drawFrame(state, state.restFrame);
    },
  };
}
