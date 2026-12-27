import { describe, expect, it } from "vitest";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createStateService } from "../src/core/state.ts";
import { createWorkdayService } from "../src/core/workday.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const TIME_ZONE = "America/Bogota";
const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };

const ROUTINE = {
  name: "Any",
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  rounds: 4,
};

// Monday 21 December 2026, unless the time has its own date.
function setup({ tracking = true } = {}) {
  let time = new Date(0);
  const clock = () => time;
  const { db } = createTempDatabase();
  const pomodoros = createPomodorosService(
    createPomodorosRepository(db),
    clock,
    undefined,
    () => ROUTINE,
  );
  const workday = createWorkdayService(createWorkdayRepository(db), TIME_ZONE, clock);
  const state = createStateService(pomodoros, workday, clock);
  if (tracking) workday.enable([MONDAY]);

  const at = (local: string) => {
    time = new Date(`${local.includes("T") ? local : `2026-12-21T${local}`}-05:00`);
  };
  return {
    pomodoros,
    workday,
    state,
    at,
    moodAt: (local: string) => {
      at(local);
      return state.current().mood;
    },
    finishPomodoro: (start: string, end: string) => {
      at(start);
      pomodoros.start({ task: "Focus" });
      at(end);
      pomodoros.finish();
    },
  };
}

describe("tired", () => {
  it("starts exactly at the end of the schedule", () => {
    const { workday, at, moodAt, finishPomodoro } = setup();
    at("14:30");
    workday.start();
    finishPomodoro("15:30", "16:00");
    expect(moodAt("16:59:59.999")).toBe("calm");
    expect(moodAt("17:00")).toBe("tired");
  });

  it("ends exactly at the start of the schedule", () => {
    const { workday, at, moodAt } = setup();
    at("07:00");
    workday.start();
    expect(moodAt("07:29:59.999")).toBe("tired");
    expect(moodAt("07:30")).toBe("calm");
  });

  it("covers the whole of a day without schedule", () => {
    const { workday, at, moodAt } = setup();
    at("2026-12-20T10:00");
    workday.start();
    expect(moodAt("2026-12-20T10:00")).toBe("tired");
  });

  it("wins over happy and sad", () => {
    const { workday, at, moodAt, finishPomodoro } = setup();
    at("12:00");
    workday.start();
    // Five hours without focus: it would be sad.
    expect(moodAt("17:00")).toBe("tired");
    finishPomodoro("17:05", "17:30");
    expect(moodAt("17:31")).toBe("tired");
  });

  it("needs an active session", () => {
    const { workday, at, moodAt } = setup();
    expect(moodAt("20:00")).toBe("calm");
    at("16:00");
    workday.start();
    at("18:00");
    workday.finish();
    expect(moodAt("18:01")).toBe("calm");
  });
});

describe("happy", () => {
  it("lasts exactly 30 minutes after finishing a pomodoro", () => {
    const { moodAt, finishPomodoro } = setup();
    finishPomodoro("09:00", "09:25");
    expect(moodAt("09:25")).toBe("happy");
    expect(moodAt("09:55")).toBe("happy");
    expect(moodAt("09:55:00.001")).toBe("calm");
  });

  it("ignores a cancelled pomodoro", () => {
    const { pomodoros, at, moodAt } = setup();
    at("09:00");
    pomodoros.start({ task: "Focus" });
    at("09:10");
    pomodoros.cancel();
    expect(moodAt("09:11")).toBe("calm");
  });
});

describe("sad", () => {
  it("needs more than 3 hours since the session started", () => {
    const { workday, at, moodAt } = setup();
    at("08:00");
    workday.start();
    expect(moodAt("11:00")).toBe("calm");
    expect(moodAt("11:00:00.001")).toBe("sad");
  });

  it("counts from the last finished pomodoro if it is later", () => {
    const { workday, at, moodAt, finishPomodoro } = setup();
    at("08:00");
    workday.start();
    finishPomodoro("09:00", "09:30");
    expect(moodAt("12:30")).toBe("calm");
    expect(moodAt("12:30:00.001")).toBe("sad");
  });

  it("counts from the session start if the pomodoro is older", () => {
    const { workday, at, moodAt, finishPomodoro } = setup();
    finishPomodoro("07:30", "08:00");
    at("10:00");
    workday.start();
    expect(moodAt("13:00")).toBe("calm");
    expect(moodAt("13:00:00.001")).toBe("sad");
  });

  it("never happens during a pomodoro, and a cancelled one does not reset the count", () => {
    const { workday, pomodoros, at, moodAt } = setup();
    at("08:00");
    workday.start();
    at("10:30");
    pomodoros.start({ task: "Long focus" });
    expect(moodAt("12:00")).toBe("calm");
    pomodoros.cancel();
    expect(moodAt("12:00")).toBe("sad");
  });

  // A forgotten break goes on, like a forgotten pomodoro.
  it("never happens during a break, and a break counts for nothing", () => {
    const { workday, pomodoros, at, moodAt } = setup();
    at("08:00");
    workday.start();
    pomodoros.start({ task: "Focus", routine: "any" });
    at("08:25");
    pomodoros.finish();
    // The break waits: it did not start, so the 3 hours still count.
    expect(moodAt("11:25")).toBe("calm");
    expect(moodAt("11:25:00.001")).toBe("sad");
    at("11:26");
    pomodoros.next({ round: 1, step: "short_break", waiting: true });
    expect(moodAt("12:00")).toBe("calm");
    at("12:01");
    pomodoros.next({ round: 1, step: "short_break", waiting: false });
    pomodoros.cancel();
    // If the break counted, it would be happy.
    expect(moodAt("12:02")).toBe("sad");
  });

  it("does not hide that it is late", () => {
    const { workday, pomodoros, at, moodAt } = setup();
    at("16:30");
    workday.start();
    pomodoros.start({ task: "Focus", routine: "any" });
    at("16:55");
    pomodoros.next({ round: 1, step: "focus", waiting: false });
    expect(moodAt("16:56")).toBe("happy");
    expect(moodAt("17:00")).toBe("tired");
  });
});

it("never makes Tamarindo tired or sad during an update", () => {
  const { workday, at, moodAt } = setup();
  at("08:00");
  workday.start({ kind: "update" });
  expect(moodAt("12:00")).toBe("calm");
  expect(moodAt("22:00")).toBe("calm");
});

it("is only happy or calm when tracking is off", () => {
  const { workday, state, at, moodAt, finishPomodoro } = setup();
  at("08:00");
  workday.start();
  at("09:00");
  workday.finish();
  workday.disable();
  expect(moodAt("16:00")).toBe("calm");
  finishPomodoro("20:00", "20:25");
  expect(moodAt("20:30")).toBe("happy");
  expect(moodAt("23:59")).toBe("calm");
  expect(state.current().workday).toEqual({
    enabled: false,
    session: null,
    outsideSchedule: false,
  });
});
