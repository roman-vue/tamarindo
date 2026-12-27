import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCountdown } from "../../src/desktop/page/countdown.ts";
import { createPressTracker, DRAG_THRESHOLD_PX } from "../../src/desktop/page/drag.ts";
import {
  describeOvertime,
  formatCountdown,
  formatDuration,
  toLocalInput,
} from "../../src/desktop/page/format.ts";

describe("click or drag", () => {
  function setup() {
    const calls: string[] = [];
    const press = createPressTracker({
      onClick: () => calls.push("click"),
      onDragStart: ({ x, y }) => calls.push(`start ${x},${y}`),
      onDragMove: () => calls.push("move"),
      onDragEnd: () => calls.push("end"),
    });
    return { press, calls };
  }
  // The corner of the window is at 90, -20.
  const at = (screenX: number, screenY = 0) => ({
    screenX,
    screenY,
    clientX: screenX - 90,
    clientY: screenY + 20,
  });

  it("is a click with a small shake", () => {
    const { press, calls } = setup();
    press.down(at(100));
    press.move(at(100 + DRAG_THRESHOLD_PX));
    press.up();
    expect(calls).toEqual(["click"]);
  });

  it("is a drag after the threshold, and never a click", () => {
    const { press, calls } = setup();
    press.down(at(100));
    press.move(at(101 + DRAG_THRESHOLD_PX));
    press.move(at(100));
    press.up();
    expect(calls).toEqual(["start 10,20", "move", "move", "end"]);
  });

  // The first move of a fast hand can be far from where it pressed.
  it("holds the window from the point that was pressed", () => {
    const { press, calls } = setup();
    press.down(at(100));
    press.move(at(400, 300));
    expect(calls[0]).toBe("start 10,20");
  });

  it("ignores the pointer when no button is down", () => {
    const { press, calls } = setup();
    press.move(at(500));
    press.up();
    expect(calls).toEqual([]);
  });

  it("is not a click if the system cancels it", () => {
    const { press, calls } = setup();
    press.down(at(0));
    press.cancel();
    press.up();
    expect(calls).toEqual([]);
  });

  it("starts clean after a drag", () => {
    const { press, calls } = setup();
    press.down(at(100));
    press.move(at(150));
    press.up();
    press.down(at(150));
    press.up();
    expect(calls).toEqual(["start 10,20", "move", "end", "click"]);
  });
});

describe("countdown", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("counts every second down to zero and then has no timer", () => {
    const drawn: number[] = [];
    createCountdown((seconds) => drawn.push(seconds)).start(3);
    vi.advanceTimersByTime(10_000);
    expect(drawn).toEqual([3, 2, 1, 0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has no timer after stopping", () => {
    const countdown = createCountdown(() => {});
    countdown.start(60);
    expect(vi.getTimerCount()).toBe(1);
    countdown.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a single timer when it starts again", () => {
    const drawn: number[] = [];
    const countdown = createCountdown((seconds) => drawn.push(seconds));
    countdown.start(60);
    countdown.start(10);
    vi.advanceTimersByTime(1000);
    expect(drawn).toEqual([60, 10, 9]);
  });

  it("draws zero at once when the time is already over", () => {
    const draw = vi.fn();
    createCountdown(draw).start(0);
    expect(draw.mock.calls).toEqual([[0]]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("formats", () => {
  it.each([
    [0, "0:00"],
    [59, "0:59"],
    [1500, "25:00"],
    [10_800, "180:00"],
  ])("shows %d seconds as %s", (seconds, text) => {
    expect(formatCountdown(seconds)).toBe(text);
  });

  it.each([
    [0, "0 min"],
    [59_999, "0 min"],
    [3_600_000, "1 h"],
    [5_400_000, "1 h 30 min"],
  ])("shows %d ms as %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });

  it.each([
    ["only updates", 11, 11, "11 min", "all"],
    // 40 seconds of normal work do not change what is on screen.
    ["almost only updates", 11.7, 11, "11 min", "all"],
    ["both kinds", 180, 120, "3 h (2 h some)", ""],
    ["only normal work", 60, 0, "1 h", ""],
    ["less than a minute of updates", 60.5, 0.5, "1 h", ""],
    ["no overtime", 0, 0, "0 min", ""],
  ])("describes the overtime with %s", (_name, total, updates, amount, note) => {
    const time = { totalMs: total * 60_000, updateMs: updates * 60_000 };
    const texts = { ofUpdates: "some", allOfUpdates: "all" };
    expect(describeOvertime(time, texts)).toEqual({ amount, note });
  });

  it("writes local times that can be read back", () => {
    const date = new Date(2026, 0, 5, 7, 5);
    expect(toLocalInput(date)).toBe("2026-01-05T07:05");
    expect(new Date(toLocalInput(date))).toEqual(date);
  });
});
