import { expect, it } from "vitest";
import { isWorkdayChanged } from "../../src/desktop/page/workday-change.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const SUNDAY = { weekday: 0, startTime: "09:00", endTime: "11:00" };
const on = (...schedule: (typeof MONDAY)[]) => ({ enabled: true, schedule });
const off = (...schedule: (typeof MONDAY)[]) => ({ enabled: false, schedule });

it.each([
  ["nothing", on(MONDAY), on(MONDAY), false],
  // The server starts on Sunday, and the form on Monday.
  ["only the order", on(SUNDAY, MONDAY), on(MONDAY, SUNDAY), false],
  ["turning it on", off(), on(MONDAY), true],
  ["turning it off", on(MONDAY), off(MONDAY), true],
  ["an hour", on(MONDAY), on({ ...MONDAY, endTime: "16:00" }), true],
  ["one more day", on(MONDAY), on(MONDAY, SUNDAY), true],
  ["one day less", on(MONDAY, SUNDAY), on(MONDAY), true],
  // Saving it shows what is missing.
  ["a day without hours", on(MONDAY), on(MONDAY, { ...SUNDAY, startTime: "" }), true],
  ["the hidden schedule while it is off", off(MONDAY), off(), false],
])("shows the button after changing %s: %#", (_name, saved, edited, changed) => {
  expect(isWorkdayChanged(saved, edited)).toBe(changed);
});
