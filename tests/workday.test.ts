import { describe, expect, it } from "vitest";
import {
  ConflictError,
  DisabledError,
  NotFoundError,
  ValidationError,
} from "../src/core/errors.ts";
import {
  createWorkdayService,
  type ScheduleDay,
  type WorkSessionKind,
} from "../src/core/workday.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const BOGOTA = "America/Bogota";
const MONDAY: ScheduleDay = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const TUESDAY: ScheduleDay = { weekday: 2, startTime: "08:00", endTime: "12:00" };
const RANGE = { from: "2026-12-21", to: "2026-12-21" };

// The clock only moves when a test moves it. It starts on Monday at 10:00 in Bogota.
function setup() {
  let time = new Date("2026-12-21T15:00:00.000Z");
  const clock = () => time;
  const database = createTempDatabase();
  return {
    workday: createWorkdayService(createWorkdayRepository(database.db), BOGOTA, clock),
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    reopen: () => createWorkdayService(createWorkdayRepository(database.reopen()), BOGOTA, clock),
    storedSessions: () =>
      database.db
        .prepare("SELECT kind, started_at, ended_at FROM work_sessions ORDER BY id")
        .all()
        .map((row) => ({ ...row })),
  };
}

function setupEnabled() {
  const context = setup();
  context.workday.enable([MONDAY]);
  return context;
}

describe("turning tracking on and off", () => {
  it("is off by default and has no schedule", () => {
    const { workday } = setup();
    expect(workday.status()).toEqual({ enabled: false, schedule: [] });
  });

  it.each([
    ["start", (workday) => workday.start()],
    ["finish", (workday) => workday.finish()],
    ["current", (workday) => workday.current()],
    ["setSchedule", (workday) => workday.setSchedule([MONDAY])],
    ["overtimeReport", (workday) => workday.overtimeReport(RANGE)],
    ["disable", (workday) => workday.disable()],
  ] satisfies [string, (workday: ReturnType<typeof setup>["workday"]) => unknown][])(
    "%s gives a clear error when it is off",
    (_name, action) => {
      const { workday, storedSessions } = setup();
      expect(() => action(workday)).toThrow(DisabledError);
      expect(() => action(workday)).toThrow("Workday tracking is off");
      expect(storedSessions()).toEqual([]);
      expect(workday.status()).toEqual({ enabled: false, schedule: [] });
    },
  );

  it("stays off when the schedule is empty", () => {
    const { workday } = setup();
    expect(() => workday.enable([])).toThrow(ValidationError);
    expect(workday.status().enabled).toBe(false);
  });

  it("stays on after closing and reopening the database", () => {
    const { workday, reopen } = setup();
    // The days come back in week order.
    const status = workday.enable([TUESDAY, MONDAY]);
    expect(status).toEqual({ enabled: true, schedule: [MONDAY, TUESDAY] });
    expect(reopen().status()).toEqual(status);
  });

  it("rejects turning it on twice and keeps the first schedule", () => {
    const { workday } = setupEnabled();
    expect(() => workday.enable([TUESDAY])).toThrow(ConflictError);
    expect(workday.status().schedule).toEqual([MONDAY]);
  });

  it("cannot be turned off during a session", () => {
    const { workday } = setupEnabled();
    const session = workday.start();
    expect(() => workday.disable()).toThrow(ConflictError);
    expect(workday.current()).toEqual(session);
  });

  it("keeps the schedule and the sessions when turned off", () => {
    const { workday, setTime } = setupEnabled();
    workday.start();
    setTime("2026-12-21T18:00:00-05:00");
    workday.finish();
    const report = workday.overtimeReport(RANGE);

    expect(workday.disable()).toEqual({ enabled: false, schedule: [MONDAY] });
    workday.enable([MONDAY]);
    expect(report.total.normalMs).toBe(3_600_000);
    expect(workday.overtimeReport(RANGE)).toEqual(report);
  });
});

describe("schedule", () => {
  it("replaces the whole schedule, so a day can be removed", () => {
    const { workday } = setupEnabled();
    expect(workday.setSchedule([TUESDAY]).schedule).toEqual([TUESDAY]);
  });

  it.each([
    ["no days", []],
    ["an end before the start", [{ ...MONDAY, endTime: "07:00" }]],
    ["an end equal to the start", [{ ...MONDAY, endTime: "07:30" }]],
    ["a time without two digits", [{ ...MONDAY, startTime: "7:30" }]],
    ["an impossible time", [{ ...MONDAY, endTime: "24:00" }]],
    ["an impossible weekday", [{ ...MONDAY, weekday: 7 }]],
    ["a repeated weekday", [MONDAY, MONDAY]],
    ["one bad day after a good one", [TUESDAY, { ...MONDAY, endTime: "07:00" }]],
  ])("rejects %s and keeps the old one", (_problem, schedule) => {
    const { workday } = setupEnabled();
    expect(() => workday.setSchedule(schedule)).toThrow(ValidationError);
    expect(workday.status().schedule).toEqual([MONDAY]);
  });
});

describe("starting a session", () => {
  it("is normal by default and stores the date in UTC", () => {
    const { workday, setTime } = setupEnabled();
    // 20:00 in Bogota is already the next day in UTC.
    setTime("2026-12-21T20:00:00-05:00");
    expect(workday.start()).toMatchObject({
      kind: "normal",
      startedAt: "2026-12-22T01:00:00.000Z",
      endedAt: null,
    });
  });

  it("can be an update", () => {
    const { workday } = setupEnabled();
    expect(workday.start({ kind: "update" }).kind).toBe("update");
  });

  // Types do not protect against what a client sends.
  it("rejects an unknown kind and stores nothing", () => {
    const { workday, storedSessions } = setupEnabled();
    expect(() => workday.start({ kind: "party" as WorkSessionKind })).toThrow(ValidationError);
    expect(storedSessions()).toEqual([]);
  });

  it("rejects a second active session, even of another kind", () => {
    const { workday, storedSessions } = setupEnabled();
    const first = workday.start();
    const startSecond = () => workday.start({ kind: "update" });
    expect(startSecond).toThrow(ConflictError);
    expect(startSecond).toThrow("There is already an active work session");
    expect(workday.current()).toEqual(first);
    expect(storedSessions()).toHaveLength(1);
  });

  it("allows many sessions in one day", () => {
    const { workday, setTime, storedSessions } = setupEnabled();
    workday.start();
    setTime("2026-12-21T16:00:00Z");
    workday.finish();
    setTime("2026-12-21T17:00:00Z");
    workday.start();
    expect(storedSessions()).toHaveLength(2);
  });
});

describe("finishing a session", () => {
  it("uses the current time by default", () => {
    const { workday, setTime, storedSessions } = setupEnabled();
    const started = workday.start();
    setTime("2026-12-21T16:00:00Z");

    const endedAt = "2026-12-21T16:00:00.000Z";
    expect(workday.finish()).toEqual({ ...started, endedAt });
    expect(storedSessions()).toEqual([
      { kind: "normal", started_at: started.startedAt, ended_at: endedAt },
    ]);
    expect(workday.current()).toBeNull();
  });

  // The app was closed at 17:00 and opened again the next day.
  it("accepts an earlier end after reopening the app, and stores it in UTC", () => {
    const { workday, setTime, reopen } = setupEnabled();
    const started = workday.start();
    setTime("2026-12-22T08:00:00-05:00");
    const reopened = reopen();
    expect(reopened.current()).toEqual(started);
    expect(reopened.finish({ endedAt: "2026-12-21T17:00:00-05:00" }).endedAt).toBe(
      "2026-12-21T22:00:00.000Z",
    );
  });

  it("accepts an end equal to the current time", () => {
    const { workday, setTime } = setupEnabled();
    workday.start();
    setTime("2026-12-21T16:00:00Z");
    expect(() => workday.finish({ endedAt: "2026-12-21T16:00:00Z" })).not.toThrow();
  });

  it.each([
    ["before the start", "2026-12-21T14:59:00Z"],
    ["equal to the start", "2026-12-21T15:00:00Z"],
    ["in the future", "2026-12-21T16:00:00.001Z"],
    // Without an offset, the result would depend on the computer's zone.
    ["without an offset", "2026-12-21T15:30:00"],
    ["on an impossible date", "2026-02-30T15:30:00Z"],
    ["that is not a date", "yesterday"],
  ])("rejects an end %s and keeps the session active", (_problem, endedAt) => {
    const { workday, setTime } = setupEnabled();
    const started = workday.start();
    setTime("2026-12-21T16:00:00Z");
    expect(() => workday.finish({ endedAt })).toThrow(ValidationError);
    expect(workday.current()).toEqual(started);
  });

  it("fails when none is active", () => {
    const { workday } = setupEnabled();
    expect(() => workday.finish()).toThrow(NotFoundError);
  });
});

it("rejects an unknown time zone", () => {
  const { db } = createTempDatabase();
  const create = () => createWorkdayService(createWorkdayRepository(db), "Mars/Olympus");
  expect(create).toThrow(ValidationError);
});
