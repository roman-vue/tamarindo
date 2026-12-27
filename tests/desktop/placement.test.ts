import { describe, expect, it } from "vitest";
import { placeBubble, placeCompanion, placePanel, type Rect } from "../../src/desktop/placement.ts";

const PANEL = { width: 340, height: 520 };
const BUBBLE = { width: 152, height: 96 };
// A desktop bar takes the first 28 pixels.
const SCREENS: [string, Rect][] = [
  ["the main screen", { x: 0, y: 28, width: 1920, height: 1052 }],
  ["a second screen on the right", { x: 1920, y: 28, width: 1920, height: 1052 }],
  ["a second screen up and to the left", { x: -1280, y: -200, width: 1280, height: 720 }],
];

const companionAt = (x: number, y: number): Rect => ({ x, y, width: 128, height: 128 });

function isInside(rect: Rect, area: Rect): boolean {
  return (
    rect.x >= area.x &&
    rect.y >= area.y &&
    rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height
  );
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

describe.each(SCREENS)("on %s", (_name, area) => {
  const right = area.x + area.width - 128;
  const bottom = area.y + area.height - 128;
  const middleX = area.x + area.width / 2 - 64;
  const middleY = area.y + area.height / 2 - 64;
  const places = [area.x, middleX, right].flatMap((x) =>
    [area.y, middleY, bottom].map((y) => companionAt(x, y)),
  );

  it.each([128, 192])("keeps Tamarindo inside at %d px, from every corner and beyond", (size) => {
    const outside = [companionAt(area.x - 90, area.y - 90), companionAt(right + 90, bottom + 90)];
    for (const companion of [...places, ...outside]) {
      const placed = placeCompanion(companion, size, area);
      expect(isInside(placed, area)).toBe(true);
      expect(placed).toMatchObject({ width: size, height: size });
    }
  });

  it("changes his size from the feet, and back to the same place", () => {
    const before = companionAt(middleX, middleY);
    const big = placeCompanion(before, 192, area);
    expect(big).toEqual({ x: middleX - 32, y: middleY - 64, width: 192, height: 192 });
    expect(placeCompanion(big, 128, area)).toEqual(before);
    expect(placeCompanion(before, 128, area)).toEqual(before);
  });

  it("keeps the panel inside and beside Tamarindo, from every corner", () => {
    for (const companion of places) {
      const panel = placePanel(companion, PANEL, area);
      expect(isInside(panel, area)).toBe(true);
      expect(overlaps(panel, companion)).toBe(false);
      expect(panel).toMatchObject(PANEL);
    }
  });

  it("keeps the panel inside when Tamarindo is half out of the screen", () => {
    for (const companion of [
      companionAt(area.x - 100, area.y - 100),
      companionAt(right + 100, bottom + 100),
    ]) {
      expect(isInside(placePanel(companion, PANEL, area), area)).toBe(true);
    }
  });

  it("keeps the bubble inside and away from Tamarindo, from every corner", () => {
    for (const companion of places) {
      const bubble = placeBubble(companion, BUBBLE, area);
      expect(isInside(bubble, area)).toBe(true);
      expect(overlaps(bubble, companion)).toBe(false);
    }
  });

  it("does not cover the panel with the bubble in the starting corner", () => {
    const companion = companionAt(right - 24, bottom - 24);
    const panel = placePanel(companion, PANEL, area);
    const bubble = placeBubble(companion, BUBBLE, area, panel);
    expect(overlaps(bubble, panel)).toBe(false);
    expect(isInside(bubble, area)).toBe(true);
  });
});

it("makes a panel shorter when it is taller than the screen", () => {
  const area = { x: 0, y: 0, width: 800, height: 400 };
  const panel = placePanel(companionAt(600, 200), PANEL, area);
  expect(panel.height).toBeLessThan(400);
  expect(isInside(panel, area)).toBe(true);
});

it("puts the bubble below when there is no room above", () => {
  const area = { x: 0, y: 28, width: 1920, height: 1052 };
  expect(placeBubble(companionAt(500, 500), BUBBLE, area).side).toBe("above");
  expect(placeBubble(companionAt(500, 28), BUBBLE, area).side).toBe("below");
});
