import { describe, expect, it } from "vitest";
import { ValidationError } from "../src/core/errors.ts";
import { startOfWeek } from "../src/core/time-zone.ts";
import {
  createWorkdayService,
  type ScheduleDay,
  type WorkSessionKind,
} from "../src/core/workday.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const HOUR_MS = 3_600_000;
const WEEK: ScheduleDay[] = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  startTime: "07:30",
  endTime: "17:00",
}));

type Session = [start: string, end: string, kind?: WorkSessionKind];

// Records the sessions through the service, moving the clock like a real day.
function setup(sessions: Session[], { timeZone = "America/Bogota", schedule = WEEK } = {}) {
  let time = new Date(0);
  const { db } = createTempDatabase();
  const workday = createWorkdayService(createWorkdayRepository(db), timeZone, () => time);
  const setTime = (iso: string) => {
    time = new Date(iso);
  };

  workday.enable(schedule);
  for (const [start, end, kind = "normal"] of sessions) {
    setTime(start);
    workday.start({ kind });
    setTime(end);
    workday.finish();
  }

  return {
    workday,
    setTime,
    /** Each day as [date, normal hours, update hours]. */
    report: (from: string, to: string) => {
      const { days, total } = workday.overtimeReport({ from, to });
      return {
        days: days.map((day) => [day.date, day.normalMs / HOUR_MS, day.updateMs / HOUR_MS]),
        total: [total.normalMs / HOUR_MS, total.updateMs / HOUR_MS],
      };
    },
  };
}

// December 2026: Friday 18, Saturday 19, Monday 21, Tuesday 22.
const FROM = "2026-12-18";
const TO = "2026-12-24";

describe("overtime cases of the design", () => {
  it("normal day: Monday 7:30-17:00 has none", () => {
    const { report } = setup([["2026-12-21T07:30-05:00", "2026-12-21T17:00-05:00"]]);
    expect(report(FROM, TO)).toEqual({ days: [["2026-12-21", 0, 0]], total: [0, 0] });
  });

  it("late exit: Monday 7:30-18:00 has 1 hour", () => {
    const { report } = setup([["2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00"]]);
    expect(report(FROM, TO)).toEqual({ days: [["2026-12-21", 1, 0]], total: [1, 0] });
  });

  // 20:00 in Bogota is Tuesday in UTC, but everything belongs to Monday. The
  // gap from 18:00 to 20:00 does not count.
  it("back at night: 1 normal hour and 2 update hours, all on Monday", () => {
    const { report } = setup([
      ["2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00"],
      ["2026-12-21T20:00-05:00", "2026-12-21T22:00-05:00", "update"],
    ]);
    expect(report(FROM, TO)).toEqual({ days: [["2026-12-21", 1, 2]], total: [1, 2] });
  });

  it("early start: Tuesday 7:00-17:00 has half an hour", () => {
    const { report } = setup([["2026-12-22T07:00-05:00", "2026-12-22T17:00-05:00"]]);
    expect(report(FROM, TO)).toEqual({ days: [["2026-12-22", 0.5, 0]], total: [0.5, 0] });
  });

  it("Saturday: a day with no schedule counts completely", () => {
    const { report } = setup([["2026-12-19T09:00-05:00", "2026-12-19T11:00-05:00", "update"]]);
    expect(report(FROM, TO)).toEqual({ days: [["2026-12-19", 0, 2]], total: [0, 2] });
  });

  it("crossing midnight: 2 hours on Friday and half an hour on Saturday", () => {
    const { report } = setup([["2026-12-18T22:00-05:00", "2026-12-19T00:30-05:00", "update"]]);
    expect(report(FROM, TO)).toEqual({
      days: [
        ["2026-12-18", 0, 2],
        ["2026-12-19", 0, 0.5],
      ],
      total: [0, 2.5],
    });
  });
});

describe("overtime report", () => {
  it("counts the time before and after the schedule of one session", () => {
    const { report } = setup([["2026-12-21T06:30-05:00", "2026-12-21T19:00-05:00"]]);
    expect(report(FROM, TO).total).toEqual([3, 0]);
  });

  it("includes both dates and leaves out the time of other days", () => {
    const { report } = setup([
      ["2026-12-18T22:00-05:00", "2026-12-19T01:00-05:00"],
      ["2026-12-20T22:00-05:00", "2026-12-21T03:00-05:00"],
    ]);
    expect(report("2026-12-19", "2026-12-20")).toEqual({
      days: [
        ["2026-12-19", 1, 0],
        ["2026-12-20", 2, 0],
      ],
      total: [3, 0],
    });
    expect(report("2026-12-22", "2026-12-24")).toEqual({ days: [], total: [0, 0] });
  });

  it("counts an active session until now, without ending it", () => {
    const { workday, setTime, report } = setup([]);
    setTime("2026-12-21T16:00-05:00");
    const session = workday.start();
    setTime("2026-12-21T18:00-05:00");
    expect(report(FROM, TO).total).toEqual([1, 0]);
    setTime("2026-12-21T19:30-05:00");
    expect(report(FROM, TO).total).toEqual([2.5, 0]);
    expect(workday.current()).toEqual(session);
  });

  // Overtime is not stored, and the app keeps only one schedule.
  it("recalculates past days when the schedule changes", () => {
    const { workday, report } = setup([["2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00"]]);
    workday.setSchedule([{ weekday: 1, startTime: "07:30", endTime: "16:00" }]);
    expect(report(FROM, TO).total).toEqual([2, 0]);
  });

  it.each([
    ["the dates are reversed", "2026-12-22", "2026-12-21"],
    ["a date does not exist", "2026-02-30", "2026-03-01"],
    ["a date has another format", "21/12/2026", "2026-12-22"],
  ])("fails when %s", (_problem, from, to) => {
    const { workday } = setup([]);
    expect(() => workday.overtimeReport({ from, to })).toThrow(ValidationError);
  });
});

describe("daylight saving time", () => {
  const timeZone = "America/New_York";

  // Each session covers a whole Sunday, plus 2 hours before and 1 after.
  it.each([
    ["23 hours in spring", "2026-03-07T22:00-05:00", "2026-03-09T01:00-04:00", 23],
    ["25 hours in autumn", "2026-10-31T22:00-04:00", "2026-11-02T01:00-05:00", 25],
  ])("counts the real time of a day with %s", (_case, start, end, hours) => {
    const { report } = setup([[start, end]], { timeZone });
    const { days, total } = report(start.slice(0, 10), end.slice(0, 10));
    expect(days.map(([, normal]) => normal)).toEqual([2, hours, 1]);
    expect(total).toEqual([hours + 3, 0]);
  });

  it("applies the same local schedule in winter and in summer", () => {
    const { report } = setup(
      [
        ["2026-03-06T07:30-05:00", "2026-03-06T18:00-05:00"],
        ["2026-03-09T07:30-04:00", "2026-03-09T18:00-04:00"],
      ],
      { timeZone },
    );
    expect(report("2026-03-06", "2026-03-09").days).toEqual([
      ["2026-03-06", 1, 0],
      ["2026-03-09", 1, 0],
    ]);
  });

  // On March 8, 02:30 does not exist: the schedule starts at 03:30.
  it("moves a skipped schedule time forward", () => {
    const { report } = setup([["2026-03-08T03:00-04:00", "2026-03-08T05:00-04:00"]], {
      timeZone,
      schedule: [{ weekday: 0, startTime: "02:30", endTime: "05:00" }],
    });
    expect(report("2026-03-08", "2026-03-08").total).toEqual([0.5, 0]);
  });

  // In Santiago the clocks jump from 00:00 to 01:00, so that midnight is skipped.
  it("splits the session when midnight itself is skipped", () => {
    const { report } = setup([["2026-09-05T23:00-04:00", "2026-09-06T02:00-03:00"]], {
      timeZone: "America/Santiago",
    });
    expect(report("2026-09-05", "2026-09-06").days).toEqual([
      ["2026-09-05", 1, 0],
      ["2026-09-06", 1, 0],
    ]);
  });
});

it.each([
  ["2026-12-21", "2026-12-21"],
  ["2026-12-26", "2026-12-21"],
  ["2026-12-27", "2026-12-21"],
  ["2027-01-01", "2026-12-28"],
])("the week of %s starts on Monday %s", (date, monday) => {
  expect(startOfWeek(date)).toBe(monday);
});
