import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mood } from "../../src/core/mood.ts";
import { createMoodPoller, fetchMood } from "../../src/desktop/mood-poller.ts";
import { startTestServer } from "../helpers/test-server.ts";

describe("mood poller", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(readMood = vi.fn(async (): Promise<Mood> => "calm")) {
    const onMood = vi.fn();
    const onError = vi.fn();
    return { poller: createMoodPoller({ readMood, onMood, onError }), readMood, onMood, onError };
  }

  it("reads the mood at once and then every 30 seconds", async () => {
    const { poller, readMood, onMood } = setup();
    poller.start();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(readMood).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(readMood).toHaveBeenCalledTimes(2);
    expect(onMood).toHaveBeenLastCalledWith("calm");
  });

  it("does not poll twice if it starts twice", async () => {
    const { poller, readMood } = setup();
    poller.start();
    poller.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(readMood).toHaveBeenCalledTimes(2);
  });

  it("leaves no timer after stopping, and reads at once when it starts again", async () => {
    const { poller, readMood } = setup();
    poller.start();
    poller.stop();
    expect(vi.getTimerCount()).toBe(0);
    poller.start();
    expect(readMood).toHaveBeenCalledTimes(2);
  });

  it("ignores an answer that arrives after stopping", async () => {
    const answer = Promise.withResolvers<Mood>();
    const { poller, onMood } = setup(vi.fn(() => answer.promise));
    poller.start();
    poller.stop();
    answer.resolve("happy");
    await vi.advanceTimersByTimeAsync(0);
    expect(onMood).not.toHaveBeenCalled();
  });

  it("keeps polling after an error", async () => {
    const readMood = vi.fn(async (): Promise<Mood> => "sad");
    readMood.mockRejectedValueOnce(new Error("no answer"));
    const { poller, onMood, onError } = setup(readMood);
    poller.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onMood).toHaveBeenCalledWith("sad");
  });
});

describe("fetchMood", () => {
  it("reads the mood of the real server", async () => {
    const server = await startTestServer();
    expect(await fetchMood(server.port, server.token)).toBe("calm");
    await server.send("POST", "/pomodoros", { body: { task: "Test" } });
    await server.send("POST", "/pomodoros/current/finish");
    expect(await fetchMood(server.port, server.token)).toBe("happy");
  });

  it("fails with a wrong token", async () => {
    const server = await startTestServer();
    await expect(fetchMood(server.port, "wrong")).rejects.toThrow(/401/);
  });
});
