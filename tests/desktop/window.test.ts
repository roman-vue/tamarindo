import { beforeEach, describe, expect, it, vi } from "vitest";

const cursor = vi.hoisted(() => ({ x: 0, y: 0 }));
vi.mock("electron", () => ({
  app: {},
  BrowserWindow: class {},
  session: {},
  screen: { getCursorScreenPoint: () => ({ ...cursor }) },
}));
const { createCompanionActions } = await import("../../src/desktop/window.ts");

function setup() {
  let bounds = { x: 500, y: 500, width: 192, height: 192 };
  const window = {
    getBounds: () => bounds,
    setBounds: (next: typeof bounds) => void (bounds = next),
  };
  // Electron gives back an object that cannot travel to the page.
  const calls = { onClick: vi.fn(), onMenu: vi.fn(() => ({ close() {} })) };
  const actions = createCompanionActions({
    ...calls,
    window: window as never,
    frameSize: 64,
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
  });
  return {
    ...calls,
    actions,
    call: (name: string, input?: unknown) => actions[`companion:${name}`]!.run(input),
    bounds: () => bounds,
  };
}

beforeEach(() => void Object.assign(cursor, { x: 0, y: 0 }));

describe("companion actions", () => {
  it("opens the menu without sending it to the page", () => {
    const { call, onMenu } = setup();
    expect(call("menu")).toBeUndefined();
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it("drags him from the point that was pressed, with the size of the moment", () => {
    const { call, bounds } = setup();
    call("drag-start", { x: 150, y: 20 });
    Object.assign(cursor, { x: 2000, y: 300 });
    call("drag-move");
    expect(bounds()).toEqual({ x: 1850, y: 280, width: 192, height: 192 });
    call("drag-end");
    Object.assign(cursor, { x: 0, y: 0 });
    call("drag-move");
    expect(bounds().x).toBe(1850);
  });

  it("accepts a grip anywhere in the biggest size, and nothing outside", () => {
    const { input } = setup().actions["companion:drag-start"]!;
    expect(input.safeParse({ x: 192, y: 192 }).success).toBe(true);
    expect(input.safeParse({ x: 193, y: 0 }).success).toBe(false);
    expect(input.safeParse({ x: 0, y: -1 }).success).toBe(false);
  });
});
