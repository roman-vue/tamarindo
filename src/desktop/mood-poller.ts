import type { Mood } from "../core/mood.ts";

const POLL_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 5_000;

export const MOODS = ["calm", "happy", "tired", "sad"] as const satisfies readonly Mood[];

export interface MoodPollerOptions {
  readMood(): Promise<Mood>;
  onMood(mood: Mood): void;
  onError(error: unknown): void;
}

export type MoodPoller = ReturnType<typeof createMoodPoller>;

export function createMoodPoller({ readMood, onMood, onError }: MoodPollerOptions) {
  let timer: ReturnType<typeof setInterval> | undefined;

  async function poll(): Promise<void> {
    const startedBy = timer;
    try {
      const mood = await readMood();
      // An answer that arrives after stopping is old.
      if (timer !== undefined && timer === startedBy) onMood(mood);
    } catch (error) {
      if (timer !== undefined && timer === startedBy) onError(error);
    }
  }

  return {
    /** Reads the mood now, and then every 30 seconds. */
    start(): void {
      if (timer !== undefined) return;
      timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
      void poll();
    },
    stop(): void {
      clearInterval(timer);
      timer = undefined;
    },
  };
}

export async function fetchMood(port: number, token: string): Promise<Mood> {
  const response = await fetch(`http://127.0.0.1:${port}/state`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GET /state answered ${response.status}`);
  const body = (await response.json()) as { data?: { mood?: unknown } };
  const mood = MOODS.find((known) => known === body.data?.mood);
  if (!mood) throw new Error("GET /state answered an unknown mood");
  return mood;
}
