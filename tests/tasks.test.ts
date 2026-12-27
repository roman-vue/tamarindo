import { describe, expect, it, vi } from "vitest";
import { NotFoundError, ValidationError } from "../src/core/errors.ts";
import { createPomodorosService } from "../src/core/pomodoros.ts";
import { createRoutinesService } from "../src/core/routines.ts";
import { createTasksService } from "../src/core/tasks.ts";
import { createWorkdayService } from "../src/core/workday.ts";
import { createPomodorosRepository } from "../src/db/pomodoros-repository.ts";
import { createRoutinesRepository } from "../src/db/routines-repository.ts";
import { createTasksRepository } from "../src/db/tasks-repository.ts";
import { createWorkdayRepository } from "../src/db/workday-repository.ts";
import { createTempDatabase } from "./helpers/temp-database.ts";

const NOWHERE = { routine: null, workday: null };

function setup() {
  let time = new Date("2026-12-21T13:00:00.000Z");
  const clock = () => time;
  const { db } = createTempDatabase();
  const onChange = vi.fn();
  const tasks = createTasksService(createTasksRepository(db), clock, onChange);
  const routines = createRoutinesService(createRoutinesRepository(db));
  const pomodoros = createPomodorosService(
    createPomodorosRepository(db),
    clock,
    undefined,
    routines.findByName,
    tasks.addOnce,
  );
  const workday = createWorkdayService(createWorkdayRepository(db), "America/Bogota", clock);
  workday.enable([{ weekday: 1, startTime: "07:30", endTime: "17:00" }]);
  return {
    tasks,
    routines,
    pomodoros,
    workday,
    onChange,
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    contents: (status: "pending" | "done") => tasks.list(status).map(({ content }) => content),
  };
}

describe("a task", () => {
  it("is added at any time, with its text trimmed", () => {
    const { tasks } = setup();
    expect(tasks.add("  Write tests \n")).toEqual({
      id: 1,
      content: "Write tests",
      createdAt: "2026-12-21T13:00:00.000Z",
      createdIn: NOWHERE,
      doneAt: null,
      doneIn: null,
    });
  });

  it("cannot be empty", () => {
    const { tasks, contents, onChange } = setup();
    expect(() => tasks.add(" \n")).toThrow(ValidationError);
    expect(contents("pending")).toEqual([]);
    tasks.add("One");
    onChange.mockClear();
    expect(() => tasks.edit(1, "  ")).toThrow(ValidationError);
    expect(contents("pending")).toEqual(["One"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is edited or deleted, also when it is done", () => {
    const { tasks, contents } = setup();
    tasks.add("One");
    tasks.add("Two");
    const done = tasks.markDone(1);
    expect(tasks.edit(1, " Changed ")).toEqual({ ...done, content: "Changed" });
    tasks.remove(2);
    expect([contents("pending"), contents("done")]).toEqual([[], ["Changed"]]);
  });

  it("goes back to pending, and forgets when it was done", () => {
    const { tasks } = setup();
    const task = tasks.add("One");
    tasks.markDone(1);
    expect(tasks.markPending(1)).toEqual(task);
    expect(tasks.list("pending")).toEqual([task]);
  });

  it("keeps its first date when it is marked twice, and says nothing", () => {
    const { tasks, setTime, onChange } = setup();
    tasks.add("One");
    const done = tasks.markDone(1);
    setTime("2026-12-22T13:00:00.000Z");
    onChange.mockClear();
    expect(tasks.markDone(1)).toEqual(done);
    tasks.markPending(1);
    tasks.markPending(1);
    expect(onChange.mock.calls).toEqual([["tasks"]]);
  });

  it("must exist", () => {
    const { tasks } = setup();
    for (const action of [tasks.markDone, tasks.markPending, tasks.remove]) {
      expect(() => action(9)).toThrow(NotFoundError);
    }
    expect(() => tasks.edit(9, "Text")).toThrow(NotFoundError);
  });

  it("is listed with the last one first", () => {
    const { tasks, contents, setTime } = setup();
    for (const content of ["A", "B", "C"]) tasks.add(content);
    tasks.markDone(3);
    setTime("2026-12-21T14:00:00.000Z");
    tasks.markDone(1);
    expect([contents("pending"), contents("done")]).toEqual([["B"], ["A", "C"]]);
  });
});

describe("where it was created and done", () => {
  it("remembers the routine and the workday of each moment", () => {
    const { tasks, pomodoros, workday, setTime } = setup();
    pomodoros.start({});
    tasks.add("One");
    pomodoros.finish();
    const session = workday.start({ kind: "update" });
    pomodoros.start({ routine: "Programar" });
    setTime("2026-12-21T13:25:00.000Z");
    tasks.markDone(1);
    expect(tasks.list("done")[0]).toMatchObject({
      createdIn: { routine: "free", workday: null },
      doneIn: {
        routine: "Programar",
        workday: { id: session.id, kind: "update", startedAt: session.startedAt },
      },
    });
  });

  it("knows the routine between two rounds too", () => {
    const { tasks, pomodoros } = setup();
    pomodoros.start({ routine: "Programar" });
    pomodoros.finish();
    expect(tasks.add("In the break").createdIn.routine).toBe("Programar");
    pomodoros.cancel();
    expect(tasks.add("After").createdIn).toEqual(NOWHERE);
  });

  it("keeps the name of a deleted routine, and no workday after it is deleted", () => {
    const { tasks, routines, pomodoros, workday, setTime } = setup();
    const session = workday.start({ kind: "normal" });
    pomodoros.start({ routine: "Programar" });
    tasks.add("One");
    tasks.markDone(1);
    pomodoros.finish();
    routines.remove(1);
    setTime("2026-12-21T14:00:00.000Z");
    workday.finish();
    workday.remove(session.id);
    const place = { routine: "Programar", workday: null };
    expect(tasks.list("done")).toMatchObject([{ content: "One", createdIn: place, doneIn: place }]);
  });
});

describe("a pomodoro", () => {
  it("adds its task inside it, and never finishes it", () => {
    const { tasks, pomodoros, contents, onChange } = setup();
    pomodoros.start({ task: " Focus ", routine: "Programar" });
    expect(tasks.list("pending")).toMatchObject([
      { content: "Focus", createdIn: { routine: "Programar" } },
    ]);
    pomodoros.finish();
    expect(contents("pending")).toEqual(["Focus"]);
    // The pomodoro reports its own change.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not add the task when it cannot start", () => {
    const { pomodoros, contents } = setup();
    pomodoros.start({});
    expect(() => pomodoros.start({ task: "Second" })).toThrow();
    expect(contents("pending")).toEqual([]);
  });

  it("remembers the last routine, also a deleted one", () => {
    const { pomodoros, routines } = setup();
    expect(pomodoros.lastRoutineName()).toBeNull();
    pomodoros.start({ routine: "Estudiar" });
    pomodoros.cancel();
    pomodoros.start({});
    pomodoros.finish();
    expect(pomodoros.lastRoutineName()).toBe("Estudiar");
    routines.remove(2);
    expect(pomodoros.lastRoutineName()).toBe("Estudiar");
  });
});
