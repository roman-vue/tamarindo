import { describe, expect, it } from "vitest";
import { ExpiredError, NotFoundError, OverlapError, ValidationError } from "../src/core/errors.ts";
import { createHistoryService } from "../src/core/history.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createTasksService } from "../src/core/tasks.ts";
import { createWorkdayService, type WorkSessionKind } from "../src/core/workday.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createTasksRepository } from "../src/db/tasks-repository.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const HOUR_MS = 3_600_000;
const WEEK = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  startTime: "07:30",
  endTime: "17:00",
}));

// It starts on Sunday, December 27, at 12:00 in Bogota.
function setup({ timeZone = "America/Bogota", now = "2026-12-27T12:00-05:00" } = {}) {
  let time = new Date(now);
  let deletesBefore: string | null = null;
  const clock = () => time;
  const { db } = createTempDatabase();
  const pomodoros = createPomodorosService(createPomodorosRepository(db), clock);
  const workday = createWorkdayService(
    createWorkdayRepository(db),
    timeZone,
    clock,
    undefined,
    () => deletesBefore,
  );
  const tasks = createTasksService(createTasksRepository(db), clock);
  workday.enable(WEEK);
  /** Does something at another moment, and comes back. */
  const at = <T>(iso: string, action: () => T): T => {
    const before = time;
    time = new Date(iso);
    const result = action();
    time = before;
    return result;
  };
  return {
    workday,
    pomodoros,
    tasks,
    history: createHistoryService(pomodoros, workday, tasks, timeZone, clock),
    /** Adds a task and marks it as done at another moment. */
    doTask: (content: string, created: string, done: string) => {
      const { id } = at(created, () => tasks.add(content));
      return at(done, () => tasks.markDone(id));
    },
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    setDeletesBefore: (iso: string | null) => {
      deletesBefore = iso;
    },
    work: (start: string, end: string, kind: WorkSessionKind = "normal") => {
      const { id } = at(start, () => workday.start({ kind }));
      at(end, () => workday.finish());
      return id;
    },
    focus: (start: string, end: string, plannedMinutes = 25) => {
      at(start, () => pomodoros.start({ plannedMinutes }));
      at(end, () => pomodoros.finish());
    },
  };
}

describe("one week", () => {
  // The example of the design: normal and update overtime are never mixed.
  it("shows each day and the total, with both kinds of overtime apart", () => {
    const { history, work, focus } = setup();
    work("2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00");
    work("2026-12-21T20:00-05:00", "2026-12-21T22:00-05:00", "update");
    focus("2026-12-21T09:10-05:00", "2026-12-21T09:35-05:00");
    work("2026-12-25T22:00-05:00", "2026-12-26T00:30-05:00", "update");
    const week = history.week();

    expect(week).toMatchObject({ from: "2026-12-21", to: "2026-12-27" });
    const summary = week.days.map(({ date, totals }) => [
      date,
      totals.pomodoros,
      totals.workedMs / HOUR_MS,
      totals.normalOvertimeMs / HOUR_MS,
      totals.updateOvertimeMs / HOUR_MS,
    ]);
    expect(summary).toEqual([
      ["2026-12-21", 1, 12.5, 1, 2],
      ["2026-12-25", 0, 2, 0, 2],
      ["2026-12-26", 0, 0.5, 0, 0.5],
    ]);
    expect(week.totals).toEqual({
      pomodoros: 1,
      focusMs: 25 * 60_000,
      workedMs: 15 * HOUR_MS,
      normalOvertimeMs: 1 * HOUR_MS,
      updateOvertimeMs: 4.5 * HOUR_MS,
    });
  });

  it("keeps the complete session next to its part of the day", () => {
    const { history, work } = setup();
    const id = work("2026-12-25T22:00-05:00", "2026-12-26T00:30-05:00");
    const [friday, saturday] = history.week().days;
    const whole = {
      id,
      startedAt: "2026-12-26T03:00:00.000Z",
      endedAt: "2026-12-26T05:30:00.000Z",
      edited: false,
    };
    const midnight = "2026-12-26T05:00:00.000Z";
    expect(friday!.sessions).toMatchObject([{ ...whole, partEnd: midnight }]);
    expect(saturday!.sessions).toMatchObject([{ ...whole, partStart: midnight }]);
  });

  it.each([
    ["the real time of a short one", "09:10", 10],
    ["the planned time of a forgotten one", "14:00", 25],
  ])("counts %s", (_case, end, minutes) => {
    const { history, focus } = setup();
    focus("2026-12-21T09:00-05:00", `2026-12-21T${end}-05:00`);
    expect(history.week().totals.focusMs).toBe(minutes * 60_000);
  });

  it("leaves out active and cancelled pomodoros", () => {
    const { history, pomodoros } = setup();
    pomodoros.start({});
    pomodoros.cancel();
    pomodoros.start({});
    expect(history.week().days).toEqual([]);
  });

  it("shows a task on the local day it was done, not on the one it was created", () => {
    const { history, tasks, doTask } = setup();
    tasks.add("Pending");
    const done = doTask("Late", "2026-12-21T09:00-05:00", "2026-12-22T23:30-05:00");
    doTask("Earlier", "2026-12-22T08:00-05:00", "2026-12-22T09:00-05:00");
    const { days, totals } = history.week();
    expect(days.map(({ date }) => date)).toEqual(["2026-12-22"]);
    expect(days[0]!.tasks.map(({ content }) => content)).toEqual(["Earlier", "Late"]);
    expect(days[0]!.tasks[1]).toEqual(done);
    // The time is already in the pomodoros and the sessions.
    expect(totals).toEqual({
      pomodoros: 0, focusMs: 0, workedMs: 0, normalOvertimeMs: 0, updateOvertimeMs: 0,
    });
  });

  it("shows an active session until now", () => {
    const { history, workday, setTime } = setup();
    workday.start();
    setTime("2026-12-27T13:00-05:00");
    const [day] = history.week().days;
    expect(day!.sessions).toMatchObject([{ endedAt: null, workedMs: HOUR_MS }]);
  });

  it("still shows the saved sessions when tracking is off", () => {
    const { history, workday, work } = setup();
    work("2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00");
    workday.disable();
    expect(history.week().totals.workedMs).toBe(10.5 * HOUR_MS);
  });

  // 21:00 on Sunday in Bogota is already Monday in UTC.
  it.each([
    ["America/Bogota", "2026-12-14"],
    ["UTC", "2026-12-21"],
    ["America/New_York", "2026-12-14"],
    ["Asia/Tokyo", "2026-12-21"],
  ])("decides the week with the local time of %s", (timeZone, monday) => {
    const { history, focus } = setup({ timeZone });
    focus("2026-12-20T21:00-05:00", "2026-12-20T21:25-05:00");
    expect(history.week(monday).totals.pomodoros).toBe(1);
    expect(history.week(monday).from).toBe(monday);
  });

  it("counts the real hours of a week when the clocks change", () => {
    const { history, work } = setup({ timeZone: "America/New_York" });
    // Sunday, November 1: one hour happens twice.
    work("2026-11-01T00:00-04:00", "2026-11-01T03:00-05:00");
    expect(history.week("2026-11-01").totals.workedMs).toBe(4 * HOUR_MS);
  });

  it("rejects a date that does not exist", () => {
    expect(() => setup().history.week("2026-02-30")).toThrow(ValidationError);
  });
});

describe("moving between weeks", () => {
  it("also finds a week where only a task was done", () => {
    const { history, doTask } = setup();
    doTask("Old", "2026-11-04T09:00-05:00", "2026-11-11T09:00-05:00");
    expect(history.week().previous).toBe("2026-11-09");
    doTask("New", "2026-11-04T09:00-05:00", "2026-12-09T09:00-05:00");
    expect(history.week("2026-11-11").next).toBe("2026-12-07");
  });

  it("jumps over the empty ones, and always comes back to the current one", () => {
    const { history, focus, work } = setup();
    focus("2026-11-04T09:00-05:00", "2026-11-04T09:25-05:00");
    work("2026-12-09T09:00-05:00", "2026-12-09T10:00-05:00");
    const moves = (date?: string) => {
      const { from, previous, next } = history.week(date);
      return [from, previous, next];
    };
    expect(moves()).toEqual(["2026-12-21", "2026-12-07", null]);
    expect(moves("2026-12-07")).toEqual(["2026-12-07", "2026-11-02", "2026-12-21"]);
    expect(moves("2026-11-02")).toEqual(["2026-11-02", null, "2026-12-07"]);
  });

  it("finds both weeks of a session that crosses Sunday night", () => {
    const { history, work } = setup();
    work("2026-12-13T23:00-05:00", "2026-12-14T01:00-05:00");
    expect(history.week().previous).toBe("2026-12-14");
    expect(history.week("2026-12-14").previous).toBe("2026-12-07");
    expect(history.week("2026-12-07").next).toBe("2026-12-14");
  });

  it("does not go to a week where a session only ends at midnight", () => {
    const { history, work } = setup();
    work("2026-12-13T23:00-05:00", "2026-12-14T00:00-05:00");
    expect(history.week().previous).toBe("2026-12-07");
    expect(history.week("2026-12-07").next).toBe("2026-12-21");
  });
});

describe("correcting a session", () => {
  function setupTwo() {
    const context = setup();
    const id = context.work("2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00");
    context.work("2026-12-21T20:00-05:00", "2026-12-21T22:00-05:00", "update");
    return { ...context, id };
  }

  it("changes only what it gets, counts again and marks it as edited", () => {
    const { workday, history, id } = setupTwo();
    expect(workday.correct(id, { endedAt: "2026-12-21T17:30-05:00" })).toEqual({
      id,
      kind: "normal",
      startedAt: "2026-12-21T12:30:00.000Z",
      endedAt: "2026-12-21T22:30:00.000Z",
      editedAt: "2026-12-27T17:00:00.000Z",
    });
    const [day] = history.week().days;
    expect(day!.totals.normalOvertimeMs).toBe(0.5 * HOUR_MS);
    expect(day!.sessions.map(({ edited }) => edited)).toEqual([true, false]);
  });

  it("does not mark it when nothing changes", () => {
    const { workday, id } = setupTwo();
    expect(workday.correct(id, {}).editedAt).toBeNull();
    expect(workday.correct(id, { endedAt: "2026-12-21T18:00-05:00" }).editedAt).toBeNull();
  });

  it("can touch another session, but not overlap it", () => {
    const { workday, history, id } = setupTwo();
    const overlap = () => workday.correct(id, { endedAt: "2026-12-21T20:01-05:00" });
    expect(overlap).toThrow(OverlapError);
    // It says which one, to explain it.
    expect(overlap).toThrow(expect.objectContaining({ startedAt: "2026-12-22T01:00:00.000Z" }));
    // Also when the other one is completely inside.
    expect(() => workday.correct(id, { endedAt: "2026-12-21T23:00-05:00" })).toThrow(OverlapError);
    expect(history.week().days[0]!.sessions[0]!.edited).toBe(false);
    expect(workday.correct(id, { endedAt: "2026-12-21T20:00-05:00" }).editedAt).not.toBeNull();
  });

  it("cannot overlap the active one", () => {
    const { workday, setTime, id } = setupTwo();
    workday.start();
    setTime("2026-12-27T14:00-05:00");
    const moved = { startedAt: "2026-12-27T11:00-05:00", endedAt: "2026-12-27T13:00-05:00" };
    expect(() => workday.correct(id, moved)).toThrow(OverlapError);
  });

  it.each([
    ["ends in the future", { endedAt: "2026-12-27T12:01-05:00" }],
    ["ends before the start", { endedAt: "2026-12-21T07:00-05:00" }],
    ["ends at the start", { startedAt: "2026-12-21T18:00-05:00" }],
    ["has no time zone", { endedAt: "2026-12-21T17:00:00" }],
  ])("is rejected when it %s", (_case, input) => {
    const { workday, id } = setupTwo();
    expect(() => workday.correct(id, input)).toThrow(ValidationError);
  });

  // It would disappear without a yes.
  it("cannot move to a date that the retention deletes", () => {
    const { workday, setDeletesBefore, id } = setupTwo();
    setDeletesBefore("2026-12-21T05:00:00.000Z");
    const input = { startedAt: "2026-12-20T09:00-05:00", endedAt: "2026-12-20T10:00-05:00" };
    expect(() => workday.correct(id, input)).toThrow(ExpiredError);
    setDeletesBefore(null);
    expect(workday.correct(id, input).editedAt).not.toBeNull();
  });
});

describe("deleting a session", () => {
  it("removes only that one", () => {
    const { workday, history, work } = setup();
    const id = work("2026-12-21T07:30-05:00", "2026-12-21T18:00-05:00");
    const other = work("2026-12-22T07:30-05:00", "2026-12-22T17:00-05:00");
    workday.remove(id);
    expect(history.week().days.flatMap(({ sessions }) => sessions)).toMatchObject([{ id: other }]);
    expect(() => workday.remove(id)).toThrow(NotFoundError);
  });

  it("never touches the active one", () => {
    const { workday } = setup();
    const { id } = workday.start();
    expect(() => workday.remove(id)).toThrow(NotFoundError);
    expect(() => workday.correct(id, { startedAt: "2026-12-27T11:00-05:00" })).toThrow(
      NotFoundError,
    );
    expect(workday.current()?.id).toBe(id);
  });
});
