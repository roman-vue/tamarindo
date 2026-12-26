import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentState } from "../../src/core/state.ts";
import { createStatePoller } from "../../src/desktop/state-poller.ts";
import { createState } from "../helpers/state.ts";

const CALM = createState();
const HAPPY = createState({ mood: "happy" });

describe("state poller", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(readState = vi.fn(async (): Promise<CurrentState> => CALM)) {
    const onState = vi.fn();
    const onError = vi.fn();
    const poller = createStatePoller({ readState, onState, onError });
    return { poller, readState, onState, onError };
  }

  it("reads the state at once and then every 30 seconds", async () => {
    const { poller, readState, onState } = setup();
    poller.start();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(readState).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(readState).toHaveBeenCalledTimes(2);
    expect(onState).toHaveBeenLastCalledWith(CALM, undefined);
  });

  it("does not poll twice if it starts twice", async () => {
    const { poller, readState } = setup();
    poller.start();
    poller.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(readState).toHaveBeenCalledTimes(2);
  });

  it("leaves no timer after stopping, and reads at once when it starts again", async () => {
    const { poller, readState } = setup();
    poller.start();
    poller.stop();
    expect(vi.getTimerCount()).toBe(0);
    poller.start();
    expect(readState).toHaveBeenCalledTimes(2);
  });

  it("ignores the answer of a poll that arrives after stopping", async () => {
    const answer = Promise.withResolvers<CurrentState>();
    const { poller, onState } = setup(vi.fn(() => answer.promise));
    poller.start();
    poller.stop();
    answer.resolve(HAPPY);
    await vi.advanceTimersByTimeAsync(0);
    expect(onState).not.toHaveBeenCalled();
  });

  it("keeps polling after an error", async () => {
    const readState = vi.fn(async (): Promise<CurrentState> => HAPPY);
    readState.mockRejectedValueOnce(new Error("no answer"));
    const { poller, onState, onError } = setup(readState);
    poller.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenCalledWith(HAPPY, undefined);
  });

  // This is how a hidden Tamarindo learns that the AI started a pomodoro.
  it("refreshes while it is stopped, without leaving a timer", async () => {
    const { poller, onState } = setup();
    await poller.refresh("pomodoro_started");
    expect(onState).toHaveBeenCalledWith(CALM, "pomodoro_started");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops an old answer that arrives after a newer one", async () => {
    const slow = Promise.withResolvers<CurrentState>();
    const readState = vi.fn(async (): Promise<CurrentState> => HAPPY);
    readState.mockReturnValueOnce(slow.promise);
    const { poller, onState } = setup(readState);
    poller.start();
    await poller.refresh();
    slow.resolve(CALM);
    await vi.advanceTimersByTimeAsync(0);
    expect(onState.mock.calls).toEqual([[HAPPY, undefined]]);
  });
});
