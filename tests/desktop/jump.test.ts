import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJump, JUMP_STEP_MS, JUMP_STEPS } from "../../src/desktop/page/jump.ts";
import type { SpriteSheet } from "../../src/desktop/page/sprite-player.ts";
import { readAlpha } from "../helpers/png.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup({ reducedMotion = false } = {}) {
  const heights: number[] = [];
  const jump = createJump({
    draw: (height) => heights.push(height),
    prefersReducedMotion: () => reducedMotion,
  });
  return { jump, heights };
}

describe("jump", () => {
  it("goes up 3 whole pixels at most, lands before 400 ms and leaves no timer", () => {
    const { jump, heights } = setup();
    jump.start();
    vi.advanceTimersByTime(399);
    expect(heights).toEqual([...JUMP_STEPS, 0]);
    expect(Math.max(...heights)).toBe(3);
    expect(heights.every(Number.isInteger)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(heights).toHaveLength(JUMP_STEPS.length + 1);
  });

  it("does not start again in the air, but can jump again after landing", () => {
    const { jump, heights } = setup();
    jump.start();
    vi.advanceTimersByTime(JUMP_STEP_MS);
    jump.start();
    expect(heights).toEqual([1, 2]);
    vi.runAllTimers();
    jump.start();
    expect(heights.at(-1)).toBe(1);
  });

  it("goes to the ground at once when it is cancelled", () => {
    const { jump, heights } = setup();
    jump.start();
    vi.advanceTimersByTime(2 * JUMP_STEP_MS);
    jump.cancel();
    expect(heights.at(-1)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("draws nothing when there is no jump to cancel", () => {
    const { jump, heights } = setup();
    jump.cancel();
    expect(heights).toEqual([]);
  });

  it("does not move with reduced motion", () => {
    const { jump, heights } = setup({ reducedMotion: true });
    jump.start();
    expect(heights).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// The window is as tall as the frame, so the jump only has the free rows on top.
it("fits above every rest frame, so nothing is cut", () => {
  const assets = new URL("../../src/desktop/assets/", import.meta.url);
  const sheet = JSON.parse(readFileSync(new URL("tamarindo.json", assets), "utf8")) as SpriteSheet;
  const { alphaAt } = readAlpha(readFileSync(new URL(sheet.image, assets)));
  const size = sheet.frameSize;
  for (const [name, { row, restFrame }] of Object.entries(sheet.states)) {
    const isEmpty = (y: number) =>
      Array.from({ length: size }, (_, x) => alphaAt(restFrame * size + x, row * size + y)).every(
        (alpha) => alpha === 0,
      );
    let free = 0;
    while (free < size && isEmpty(free)) free++;
    expect(free, name).toBeLessThan(size);
    expect(free, name).toBeGreaterThanOrEqual(Math.max(...JUMP_STEPS));
  }
});
