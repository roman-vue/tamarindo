import { describe, expect, it } from "vitest";
import { ValidationError } from "../src/core/errors.ts";
import { createNotesService } from "../src/core/notes.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createSummaryService } from "../src/core/summary.ts";
import { createTasksService } from "../src/core/tasks.ts";
import { createWorkdayService, type WorkSessionKind } from "../src/core/workday.ts";
import { createNotesRepository } from "../src/db/notes-repository.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createTasksRepository } from "../src/db/tasks-repository.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const TIME_ZONE = "America/Bogota";
const HOUR_MS = 3_600_000;
const SUNDAY = "2026-12-20";
const MONDAY = "2026-12-21";
const TUESDAY = "2026-12-22";
const WEEK = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  startTime: "07:30",
  endTime: "17:00",
}));

function setup({ tracking = true } = {}) {
  let time = new Date(0);
  const clock = () => time;
  const { db } = createTempDatabase();
  const notes = createNotesService(createNotesRepository(db), clock);
  const pomodoros = createPomodorosService(createPomodorosRepository(db), clock);
  const workday = createWorkdayService(createWorkdayRepository(db), TIME_ZONE, clock);
  const tasks = createTasksService(createTasksRepository(db), clock);
  const summary = createSummaryService(notes, pomodoros, workday, tasks, TIME_ZONE, clock);
  if (tracking) workday.enable(WEEK);

  const at = (local: string) => {
    time = new Date(`${local}-05:00`);
  };
  return {
    notes,
    pomodoros,
    workday,
    tasks,
    summary,
    at,
    work: (start: string, end: string, kind: WorkSessionKind = "normal") => {
      at(start);
      workday.start({ kind });
      at(end);
      workday.finish();
    },
    contentsOf: (date: string) => summary.ofDay(date).notes.map(({ content }) => content),
  };
}

describe("the local day", () => {
  it("includes its first instant and excludes the first one of the next day", () => {
    const { notes, at, contentsOf } = setup();
    for (const time of [
      "2026-12-20T23:59:59.999",
      "2026-12-21T00:00:00.000",
      // Already Tuesday in UTC.
      "2026-12-21T20:00:00.000",
      "2026-12-21T23:59:59.999",
      "2026-12-22T00:00:00.000",
    ]) {
      at(time);
      notes.create({ content: time });
    }
    expect(contentsOf(SUNDAY)).toEqual(["2026-12-20T23:59:59.999"]);
    expect(contentsOf(MONDAY)).toEqual([
      "2026-12-21T23:59:59.999",
      "2026-12-21T20:00:00.000",
      "2026-12-21T00:00:00.000",
    ]);
    expect(contentsOf(TUESDAY)).toEqual(["2026-12-22T00:00:00.000"]);
  });

  it("is the current one by default, also when UTC is already in the next", () => {
    const { summary, at } = setup();
    at("2026-12-21T20:00");
    expect(summary.ofDay()).toMatchObject({ date: MONDAY, timeZone: TIME_ZONE });
  });

  it.each(["2026-02-30", "21/12/2026", ""])("rejects %j", (date) => {
    expect(() => setup().summary.ofDay(date)).toThrow(ValidationError);
  });
});

it("leaves archived notes out", () => {
  const { notes, at, contentsOf } = setup();
  at("2026-12-21T10:00");
  notes.create({ content: "Kept" });
  notes.archive(notes.create({ content: "Archived" }).id);
  expect(contentsOf(MONDAY)).toEqual(["Kept"]);
});

it("counts finished pomodoros on the day they ended", () => {
  const { pomodoros, summary, at } = setup();
  // The minutes tell them apart.
  const start = (time: string, plannedMinutes: number) => {
    at(time);
    pomodoros.start({ plannedMinutes });
  };
  start("2026-12-21T09:00", 1);
  at("2026-12-21T09:25");
  pomodoros.finish();
  start("2026-12-21T10:00", 2);
  pomodoros.cancel();
  start("2026-12-21T23:50", 3);
  at("2026-12-22T00:15");
  pomodoros.finish();
  start("2026-12-22T09:00", 4);

  const minutesOf = (date: string) =>
    summary.ofDay(date).pomodoros.map(({ plannedMinutes }) => plannedMinutes);
  expect(minutesOf(MONDAY)).toEqual([1]);
  expect(minutesOf(TUESDAY)).toEqual([3]);
});

it("has the tasks done that day, and the ones that were already there and still wait", () => {
  const { tasks, summary, at } = setup();
  at("2026-12-20T10:00");
  const old = tasks.add("Old");
  tasks.add("Waiting");
  at("2026-12-21T23:30");
  tasks.markDone(old.id);
  tasks.add("Late");
  at("2026-12-22T09:00");
  tasks.add("Tuesday");
  const tasksOf = (date: string) => {
    const { tasksDone, tasksPending } = summary.ofDay(date);
    return [tasksDone, tasksPending].map((list) => list.map(({ content }) => content));
  };
  expect(tasksOf(SUNDAY)).toEqual([[], ["Waiting"]]);
  expect(tasksOf(MONDAY)).toEqual([["Old"], ["Late", "Waiting"]]);
  expect(tasksOf(TUESDAY)).toEqual([[], ["Tuesday", "Late", "Waiting"]]);
});

describe("work", () => {
  // The "back at night" case of the design.
  it("separates work time and overtime, and normal work from updates", () => {
    const { summary, work } = setup();
    work("2026-12-21T07:30", "2026-12-21T18:00");
    work("2026-12-21T20:00", "2026-12-21T22:00", "update");
    expect(summary.ofDay(MONDAY).work).toEqual({
      worked: { normalMs: 10.5 * HOUR_MS, updateMs: 2 * HOUR_MS },
      overtime: { normalMs: HOUR_MS, updateMs: 2 * HOUR_MS },
    });
  });

  // The "crosses midnight" case of the design: Friday 22:00 to 00:30.
  it("gives each day its part of a session that crosses midnight", () => {
    const { summary, work } = setup();
    work("2026-12-18T22:00", "2026-12-19T00:30", "update");
    const friday = { normalMs: 0, updateMs: 2 * HOUR_MS };
    const saturday = { normalMs: 0, updateMs: 0.5 * HOUR_MS };
    expect(summary.ofDay("2026-12-18").work).toEqual({ worked: friday, overtime: friday });
    expect(summary.ofDay("2026-12-19").work).toEqual({ worked: saturday, overtime: saturday });
  });

  it("counts an active session up to now", () => {
    const { summary, workday, at } = setup();
    at("2026-12-21T08:00");
    workday.start();
    at("2026-12-21T10:00");
    expect(summary.ofDay().work).toEqual({
      worked: { normalMs: 2 * HOUR_MS, updateMs: 0 },
      overtime: { normalMs: 0, updateMs: 0 },
    });
  });

  it("is null when tracking is off, even with old sessions", () => {
    const { summary, workday, work } = setup();
    work("2026-12-21T08:00", "2026-12-21T10:00");
    workday.disable();
    expect(summary.ofDay(MONDAY).work).toBeNull();
  });
});
