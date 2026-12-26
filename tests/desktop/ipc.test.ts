import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { action, handleActions, type IpcEvent } from "../../src/desktop/ipc.ts";

const PAGE = "tamarindo://app/panel.html";

function setup(contentsId: number | undefined = 7) {
  const run = vi.fn((id: number) => id * 2);
  const describeError = vi.fn(() => "Friendly text");
  const handlers = new Map<string, (event: IpcEvent, ...args: unknown[]) => unknown>();
  handleActions({
    ipc: { handle: (channel, listener) => void handlers.set(channel, listener) },
    page: { url: PAGE, contentsId: () => contentsId },
    actions: { double: action(z.int(), run) },
    describe: describeError,
  });
  const call = (event: IpcEvent, ...args: unknown[]) => handlers.get("double")!(event, ...args);
  return { call, run, describeError };
}

function eventFrom(url = PAGE, id = 7): IpcEvent {
  const frame = { url };
  return { sender: { id, mainFrame: frame }, senderFrame: frame };
}

describe("actions of a page", () => {
  it("runs a valid action", async () => {
    const { call } = setup();
    expect(await call(eventFrom(), 21)).toEqual({ ok: true, data: 42 });
    expect(await call(eventFrom(`${PAGE}?x=1#y`), 1)).toEqual({ ok: true, data: 2 });
  });

  it.each([
    ["another window", eventFrom(PAGE, 8)],
    ["another page", eventFrom("tamarindo://app/")],
    ["a web page", eventFrom("https://example.com/panel.html")],
    ["a page that only starts the same", eventFrom(`${PAGE}.evil`)],
    ["a frame inside the page", { ...eventFrom(), senderFrame: { url: PAGE } }],
    ["a frame that is gone", { ...eventFrom(), senderFrame: null }],
  ])("rejects %s", async (_name, event) => {
    const { call, run } = setup();
    await expect(call(event, 21)).rejects.toThrow("Not allowed");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects everyone while the window does not exist", async () => {
    const run = vi.fn();
    let handler: ((event: IpcEvent, ...args: unknown[]) => unknown) | undefined;
    handleActions({
      ipc: { handle: (_channel, listener) => void (handler = listener) },
      page: { url: PAGE, contentsId: () => undefined },
      actions: { any: action(z.undefined(), run) },
      describe: () => "",
    });
    await expect(handler!(eventFrom())).rejects.toThrow("Not allowed");
    expect(run).not.toHaveBeenCalled();
  });

  it.each([[["21"]], [[undefined]], [[1.5]], [[{ id: 1 }]], [[21, "extra"]]])(
    "does not run with the input %j",
    async (args) => {
      const { call, run } = setup();
      expect(await call(eventFrom(), ...args)).toEqual({ ok: false, error: "Friendly text" });
      expect(run).not.toHaveBeenCalled();
    },
  );

  it("never sends the message of an error to the page", async () => {
    const { call, run, describeError } = setup();
    run.mockImplementation(() => {
      throw new Error("private detail");
    });
    expect(await call(eventFrom(), 1)).toEqual({ ok: false, error: "Friendly text" });
    expect(describeError).toHaveBeenCalledWith("double", expect.any(Error));
  });
});
