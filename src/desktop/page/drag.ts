/** A hand always shakes a little: less than this is still a click. */
export const DRAG_THRESHOLD_PX = 4;

export interface PointerPosition {
  screenX: number;
  screenY: number;
  /** The same point, but from the corner of the window. */
  clientX: number;
  clientY: number;
}

/** Where the hand holds the window. */
export interface Grip {
  x: number;
  y: number;
}

export interface PressOptions {
  onClick(): void;
  onDragStart(grip: Grip): void;
  onDragMove(): void;
  onDragEnd(): void;
}

export type PressTracker = ReturnType<typeof createPressTracker>;

/** Tells a click from a drag. The caller only sends it the left button. */
export function createPressTracker(options: PressOptions) {
  let start: PointerPosition | undefined;
  let dragging = false;

  function reset(): boolean {
    const wasDragging = dragging;
    start = undefined;
    dragging = false;
    return wasDragging;
  }

  return {
    down({ screenX, screenY, clientX, clientY }: PointerPosition): void {
      start = { screenX, screenY, clientX, clientY };
    },
    move({ screenX, screenY }: PointerPosition): void {
      if (!start) return;
      if (!dragging) {
        const distance = Math.hypot(screenX - start.screenX, screenY - start.screenY);
        if (distance <= DRAG_THRESHOLD_PX) return;
        dragging = true;
        // Not the current point: a fast hand is already far from it.
        options.onDragStart({ x: Math.round(start.clientX), y: Math.round(start.clientY) });
      }
      options.onDragMove();
    },
    up(): void {
      if (!start) return;
      if (reset()) options.onDragEnd();
      else options.onClick();
    },
    /** The system took the pointer away: it is never a click. */
    cancel(): void {
      if (reset()) options.onDragEnd();
    },
  };
}
