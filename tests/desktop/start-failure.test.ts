import { expect, it, vi } from "vitest";
import { closeAfterFailedStart } from "../../src/desktop/start-failure.ts";

// app.exit() does not wait for the processes of Chromium. In the AppImage their
// files disappear with the main process, and the one that is left crashes.
it("shows the message and then quits in order, without app.exit", async () => {
  const calls: string[] = [];
  const exit = vi.fn();
  const app = {
    whenReady: async () => void calls.push("ready"),
    quit: () => calls.push("quit"),
    exit,
  };
  await closeAfterFailedStart({
    app,
    showMessage: () => calls.push("message"),
  });
  expect(exit).not.toHaveBeenCalled();
  expect(calls).toEqual(["ready", "message", "quit"]);
});
