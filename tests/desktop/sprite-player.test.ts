import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSpritePlayer, type SpriteSheet } from "../../src/desktop/page/sprite-player.ts";

const assets = new URL("../../src/desktop/assets/", import.meta.url);
const sheet = JSON.parse(readFileSync(new URL("tamarindo.json", assets), "utf8")) as SpriteSheet;
const names = Object.keys(sheet.states);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup({ reducedMotion = false } = {}) {
  const drawn: string[] = [];
  const player = createSpritePlayer({
    sheet,
    draw: (x, y) => drawn.push(`${x},${y}`),
    prefersReducedMotion: () => reducedMotion,
  });
  return { player, drawn };
}

describe("sprite sheet", () => {
  it("has the rows, times and rest frames of the design", () => {
    const summary = names.map((name) => {
      const { row, durationsMs, restFrame } = sheet.states[name]!;
      return [name, row, durationsMs, restFrame];
    });
    expect(summary).toEqual([
      ["tranquilo", 0, [120, 90, 120, 150], 0],
      ["feliz", 1, [100, 100, 100, 100, 100, 100], 5],
      ["cansado", 2, [250, 300, 500, 300, 250], 4],
      ["triste", 3, [250, 250, 300, 300], 3],
      ["concentrado", 4, [150, 120, 120, 120, 120, 150], 5],
      ["descanso", 5, [200, 250, 500, 250, 200], 4],
      ["saludo", 6, [120, 120, 120, 120, 120, 120], 5],
      ["celebra", 7, [120, 110, 140, 110, 140, 200], 5],
    ]);
  });

  it("fits in the image", () => {
    const png = readFileSync(new URL(sheet.image, assets));
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    for (const { row, frames, durationsMs } of Object.values(sheet.states)) {
      expect(durationsMs).toHaveLength(frames);
      expect(frames * sheet.frameSize).toBeLessThanOrEqual(width);
      expect((row + 1) * sheet.frameSize).toBeLessThanOrEqual(height);
    }
  });
});

describe("sprite player", () => {
  it.each(names)("plays %s once, rests and leaves no timer", (name) => {
    const { row, frames, durationsMs, restFrame } = sheet.states[name]!;
    const { player, drawn } = setup();
    player.play(name);
    for (const duration of durationsMs) {
      expect(player.isPlaying()).toBe(true);
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(duration);
    }
    const order = [...Array(frames).keys(), restFrame];
    expect(drawn).toEqual(order.map((frame) => `${frame * 64},${row * 64}`));
    expect(player.isPlaying()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(drawn).toHaveLength(frames + 1);
  });

  it("keeps each frame for its own time", () => {
    const { player, drawn } = setup();
    player.play("tranquilo");
    vi.advanceTimersByTime(119);
    expect(drawn).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(drawn).toHaveLength(2);
    vi.advanceTimersByTime(90);
    expect(drawn).toHaveLength(3);
  });

  it("cancels the current animation when another state arrives", () => {
    const { player, drawn } = setup();
    player.play("cansado");
    vi.advanceTimersByTime(300);
    drawn.length = 0;
    player.play("feliz");
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(drawn).toHaveLength(7);
    expect(drawn.every((frame) => frame.endsWith(",64"))).toBe(true);
  });

  it("goes to a rest frame at once, and tells nobody that a row ended", () => {
    const { player, drawn } = setup();
    const onEnd = vi.fn();
    player.play("saludo", onEnd);
    vi.advanceTimersByTime(120);
    player.rest("feliz");
    expect(drawn.at(-1)).toBe("320,64");
    expect(vi.getTimerCount()).toBe(0);
    expect(onEnd).not.toHaveBeenCalled();
    player.play("saludo", onEnd);
    vi.runAllTimers();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("shows only the rest frame with reduced motion", () => {
    const { player, drawn } = setup({ reducedMotion: true });
    player.play("triste");
    expect(drawn).toEqual(["192,192"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an unknown state", () => {
    expect(() => setup().player.play("unknown")).toThrow(/Unknown sprite state/);
  });
});
