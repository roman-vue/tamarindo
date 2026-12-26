import type { Change } from "../core/changes.ts";
import type { CurrentState } from "../core/state.ts";

const POLL_INTERVAL_MS = 30_000;

export interface StatePollerOptions {
  readState(): Promise<CurrentState>;
  /** The change is only there if it was the reason to read. */
  onState(state: CurrentState, change?: Change): void;
  onError(error: unknown): void;
}

export type StatePoller = ReturnType<typeof createStatePoller>;

/** The poll only exists for what time changes, like the end of the schedule. */
export function createStatePoller({ readState, onState, onError }: StatePollerOptions) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastRead = 0;
  let lastShown = 0;

  async function read(isWanted: () => boolean, change?: Change): Promise<void> {
    const id = ++lastRead;
    try {
      const state = await readState();
      // Answers may arrive out of order: an old one must not hide a new one.
      if (!isWanted() || id < lastShown) return;
      lastShown = id;
      onState(state, change);
    } catch (error) {
      if (isWanted()) onError(error);
    }
  }

  function poll(): void {
    const startedBy = timer;
    // An answer that arrives after stopping is old.
    void read(() => timer !== undefined && timer === startedBy);
  }

  return {
    /** Reads the state now, and then every 30 seconds. */
    start(): void {
      if (timer !== undefined) return;
      timer = setInterval(poll, POLL_INTERVAL_MS);
      poll();
    },
    stop(): void {
      clearInterval(timer);
      timer = undefined;
    },
    /** Reads the state once, also while polling is stopped. */
    refresh(change?: Change): Promise<void> {
      return read(() => true, change);
    },
  };
}
