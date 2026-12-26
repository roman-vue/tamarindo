export type Countdown = ReturnType<typeof createCountdown>;

/** Has a timer only between start and the end of the time. */
export function createCountdown(draw: (remainingSeconds: number) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  return {
    start(remainingSeconds: number): void {
      stop();
      // Measures against a fixed end, so late ticks do not add up.
      const endsAt = Date.now() + remainingSeconds * 1000;
      const tick = () => {
        const leftMs = Math.max(0, endsAt - Date.now());
        draw(Math.ceil(leftMs / 1000));
        timer = leftMs > 0 ? setTimeout(tick, leftMs % 1000 || 1000) : undefined;
      };
      tick();
    },
    stop,
  };
}
