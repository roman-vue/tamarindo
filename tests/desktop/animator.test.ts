import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnimator } from "../../src/desktop/page/animator.ts";
import type { SpriteSheet } from "../../src/desktop/page/sprite-player.ts";

const assets = new URL("../../src/desktop/assets/", import.meta.url);
const sheet = JSON.parse(readFileSync(new URL("tamarindo.json", assets), "utf8")) as SpriteSheet;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Like "feliz 0". The rest frame of a row is only known by its number. */
const nameOf = (x: number, y: number) => {
  const [name] = Object.entries(sheet.states).find(([, { row }]) => row * sheet.frameSize === y)!;
  return `${name} ${x / sheet.frameSize}`;
};
const row = (name: string) => [
  ...Array.from({ length: sheet.states[name]!.frames }, (_, frame) => `${name} ${frame}`),
  rest(name),
];
const rest = (name: string) => `${name} ${sheet.states[name]!.restFrame}`;

function setup({ look = "tranquilo" as string | null, reducedMotion = false } = {}) {
  const drawn: string[] = [];
  const heights: number[] = [];
  const animator = createAnimator({
    sheet,
    drawFrame: (x, y) => drawn.push(nameOf(x, y)),
    drawHeight: (height) => heights.push(height),
    prefersReducedMotion: () => reducedMotion,
  });
  /** What was drawn since the last call. */
  const seen = () => drawn.splice(0);
  const runAll = () => {
    vi.runAllTimers();
    return seen();
  };
  if (look !== null) {
    animator.setLook(look);
    runAll();
  }
  return { animator, heights, seen, runAll };
}

describe("the look", () => {
  it("plays its row once when it changes, and leaves no timer", () => {
    const { animator, runAll, seen } = setup();
    animator.setLook("feliz");
    expect(runAll()).toEqual(row("feliz"));
    vi.advanceTimersByTime(3_600_000);
    expect(seen()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not play again when it is the same", () => {
    const { animator, runAll } = setup();
    animator.setLook("tranquilo");
    expect(runAll()).toEqual([]);
  });

  it("changes at once during the row of another look", () => {
    const { animator, runAll, seen } = setup();
    animator.setLook("feliz");
    vi.advanceTimersByTime(100);
    seen();
    animator.setLook("cansado");
    expect(runAll()).toEqual(row("cansado"));
  });
});

describe.each(["saludo", "celebra"] as const)("%s", (name) => {
  it("plays once and goes back to the rest frame of the look", () => {
    const { animator, runAll } = setup({ look: "feliz" });
    animator.playOnce(name);
    expect(runAll()).toEqual([...row(name), rest("feliz")]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("finishes before a new look, which plays its row", () => {
    const { animator, runAll } = setup();
    animator.playOnce(name);
    vi.advanceTimersByTime(120);
    animator.setLook("cansado");
    animator.setLook("concentrado");
    expect(runAll()).toEqual([...row(name), ...row("concentrado")]);
  });

  it("does not play a look that came and went meanwhile", () => {
    const { animator, runAll } = setup();
    animator.playOnce(name);
    animator.setLook("feliz");
    animator.setLook("tranquilo");
    expect(runAll()).toEqual([...row(name), rest("tranquilo")]);
  });

  it("interrupts the row of a look", () => {
    const { animator, runAll, seen } = setup();
    animator.setLook("cansado");
    vi.advanceTimersByTime(250);
    seen();
    animator.playOnce(name);
    expect(runAll()).toEqual([...row(name), rest("cansado")]);
  });

  it("does not start again while it plays", () => {
    const { animator, runAll } = setup();
    animator.playOnce(name);
    vi.advanceTimersByTime(300);
    animator.playOnce(name);
    expect(runAll()).toEqual([...row(name), rest("tranquilo")]);
  });

  it("stops with a drag, at the rest frame of the look", () => {
    const { animator, runAll, seen } = setup();
    animator.playOnce(name);
    vi.advanceTimersByTime(120);
    animator.setLook("feliz");
    seen();
    animator.startDrag();
    expect(vi.getTimerCount()).toBe(0);
    animator.endDrag();
    expect(runAll()).toEqual([rest("feliz")]);
  });

  it("is lost during a drag", () => {
    const { animator, runAll, seen } = setup();
    animator.startDrag();
    seen();
    animator.playOnce(name);
    animator.endDrag();
    expect(runAll()).toEqual([]);
  });

  it("ends a jump, and a click does not start one", () => {
    const { animator, heights, runAll } = setup();
    animator.jump();
    vi.advanceTimersByTime(50);
    animator.playOnce(name);
    expect(heights).toEqual([1, 2, 0]);
    animator.jump();
    runAll();
    expect(heights).toHaveLength(3);
  });

  it("is skipped with reduced motion", () => {
    const { animator, runAll } = setup({ reducedMotion: true });
    animator.playOnce(name);
    animator.setLook("feliz");
    expect(runAll()).toEqual([rest("feliz")]);
  });
});

describe("two animations of one time", () => {
  it("celebra takes the place of saludo", () => {
    const { animator, runAll, seen } = setup();
    animator.playOnce("saludo");
    vi.advanceTimersByTime(120);
    seen();
    animator.playOnce("celebra");
    expect(runAll()).toEqual([...row("celebra"), rest("tranquilo")]);
  });

  it("celebra ignores saludo", () => {
    const { animator, runAll } = setup();
    animator.playOnce("celebra");
    animator.playOnce("saludo");
    expect(runAll()).toEqual([...row("celebra"), rest("tranquilo")]);
  });

  it("both can play again later", () => {
    const { animator, runAll } = setup();
    animator.playOnce("celebra");
    runAll();
    animator.playOnce("saludo");
    expect(runAll()).toEqual([...row("saludo"), rest("tranquilo")]);
  });
});

describe("when the app opens", () => {
  it("greets first, and then plays the first look", () => {
    const { animator, runAll } = setup({ look: null });
    animator.playOnce("saludo");
    animator.setLook("cansado");
    expect(runAll()).toEqual([...row("saludo"), ...row("cansado")]);
  });

  it("waits still if the first look comes late, also after a drag", () => {
    const { animator, runAll } = setup({ look: null });
    animator.playOnce("saludo");
    animator.startDrag();
    animator.endDrag();
    expect(runAll()).toEqual(["saludo 0", rest("saludo")]);
    animator.setLook("feliz");
    expect(runAll()).toEqual(row("feliz"));
  });
});

describe("a drag", () => {
  it("stops the row of a look at its rest frame", () => {
    const { animator, runAll, seen } = setup();
    animator.setLook("feliz");
    vi.advanceTimersByTime(100);
    seen();
    animator.startDrag();
    expect(runAll()).toEqual([rest("feliz")]);
  });

  it("only shows the rest frame of a look that changes meanwhile", () => {
    const { animator, runAll } = setup();
    animator.startDrag();
    animator.setLook("cansado");
    animator.endDrag();
    expect(runAll()).toEqual([rest("tranquilo"), rest("cansado")]);
    animator.setLook("feliz");
    expect(runAll()).toEqual(row("feliz"));
  });

  it("puts him on the ground, and he does not jump until the drop", () => {
    const { animator, heights, runAll } = setup();
    animator.jump();
    animator.startDrag();
    animator.jump();
    expect(heights).toEqual([1, 0]);
    animator.endDrag();
    animator.jump();
    runAll();
    expect(heights.at(2)).toBe(1);
  });
});

describe("a click", () => {
  it.each(["tranquilo", "feliz", "cansado", "triste", "concentrado", "descanso"])(
    "jumps on the rest frame of %s, without changing it",
    (look) => {
      const { animator, heights, runAll } = setup({ look });
      animator.jump();
      expect(runAll()).toEqual([]);
      expect(heights).toEqual([1, 2, 3, 3, 2, 1, 0]);
    },
  );

  it("does nothing while a look plays, and a new look ends the jump", () => {
    const { animator, heights, runAll } = setup();
    animator.setLook("feliz");
    animator.jump();
    expect(heights).toEqual([]);
    runAll();
    animator.jump();
    animator.setLook("cansado");
    expect(heights).toEqual([1, 0]);
    expect(runAll()).toEqual(row("cansado"));
  });

  it("ends with a drag, also before the first look", () => {
    const { animator, heights } = setup({ look: null });
    animator.jump();
    animator.startDrag();
    expect(heights).toEqual([1, 0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does nothing with reduced motion", () => {
    const { animator, heights } = setup({ reducedMotion: true });
    animator.jump();
    expect(heights).toEqual([]);
  });
});
