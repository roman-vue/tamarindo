import { expect, it, vi } from "vitest";
import { createAlarmSound } from "../../src/desktop/alarm-sound.ts";

it.each([
  { name: "plays when it is on", setting: "on", quitting: false, plays: 1, errors: 0 },
  { name: "is silent when it is off", setting: "off", quitting: false, plays: 0, errors: 0 },
  { name: "is silent while the app closes", setting: "on", quitting: true, plays: 0, errors: 0 },
  { name: "reports an error, and is silent", setting: "broken", quitting: false, plays: 0, errors: 1 },
  { name: "does not report an error of closing", setting: "broken", quitting: true, plays: 0, errors: 0 },
])("$name", async ({ setting, quitting, plays, errors }) => {
  const play = vi.fn();
  const onError = vi.fn();
  const sound = createAlarmSound({
    async isEnabled() {
      if (setting === "broken") throw new Error("no answer");
      return setting === "on";
    },
    isQuitting: () => quitting,
    play,
    onError,
  });
  await sound();
  expect(play).toHaveBeenCalledTimes(plays);
  expect(onError).toHaveBeenCalledTimes(errors);
});
