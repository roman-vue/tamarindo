import { describe, expect, it } from "vitest";
import type { CurrentState } from "../../src/core/state.ts";
import { chooseLook } from "../../src/desktop/look.ts";
import { startTestServer } from "../helpers/test-server.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };

/** The look from the real state, at local times of Monday, December 21. */
async function setup() {
  const { send, setTime } = await startTestServer();
  const at = (time: string) => setTime(`2026-12-21T${time}-05:00`);
  const post = async (path: string, body: object = {}) => {
    const { status } = await send("POST", path, { body });
    expect(status).toBeLessThan(300);
  };
  const look = async () => chooseLook((await send("GET", "/state")).body.data as CurrentState);
  const step = async (action: string) => {
    const { round, step: name, waiting } = (await send("GET", "/state")).body.data.routine;
    await post(`/pomodoros/current/${action}`, { round, step: name, waiting });
  };
  at("08:00:00");
  await post("/settings/workday/enable", { schedule: [MONDAY] });
  return {
    at,
    look,
    step,
    post,
    work: (kind = "normal") => post("/workday/start", { kind }),
    focus: (input: object = { routine: "Programar" }) => post("/pomodoros", input),
    finish: () => post("/pomodoros/current/finish"),
    cancel: () => post("/pomodoros/current/cancel"),
  };
}

describe("each look", () => {
  it("is calm without anything else", async () => {
    const { look, work } = await setup();
    expect(await look()).toBe("calm");
    await work();
    expect(await look()).toBe("calm");
  });

  it("is tired in a normal workday outside the schedule, but not in an update", async () => {
    const { at, look, work } = await setup();
    await work();
    at("16:59:59");
    expect(await look()).not.toBe("tired");
    at("17:00:00");
    expect(await look()).toBe("tired");
    const update = await setup();
    await update.work("update");
    update.at("18:00:00");
    expect(await update.look()).toBe("calm");
  });

  it.each([[{ routine: "Programar" }], [{ plannedMinutes: 25 }]])(
    "is focused with %j until the user ends it, also after its time",
    async (input) => {
      const { at, look, focus, finish, cancel } = await setup();
      await focus(input);
      expect(await look()).toBe("focus");
      at("09:30:00");
      expect(await look()).toBe("focus");
      await cancel();
      // A cancelled one does not make him happy, but this round was over in a routine.
      expect(await look()).toBe("routine" in input ? "happy" : "calm");
      await focus({ plannedMinutes: 25 });
      await finish();
      expect(await look()).toBe("happy");
    },
  );

  it("rests in a short break until its time ends, without a click", async () => {
    const { at, look, focus, finish, step } = await setup();
    await focus();
    at("08:25:00");
    await finish();
    // It waits for a click, so it has not started.
    expect(await look()).toBe("happy");
    await step("next");
    expect(await look()).toBe("break");
    at("08:29:59");
    expect(await look()).toBe("break");
    at("08:30:00");
    expect(await look()).toBe("happy");
    at("09:30:00");
    expect(await look()).toBe("calm");
  });

  it("rests in a long break too", async () => {
    const { look, focus, step, post } = await setup();
    const routine = { name: "One", focusMinutes: 5, shortBreakMinutes: 0, longBreakMinutes: 15, rounds: 1 };
    await post("/routines", routine);
    await focus({ routine: "One" });
    await step("next");
    expect(await look()).toBe("break");
  });

  it.each([
    ["skip-break", "focus"],
    ["cancel", "happy"],
  ])("stops resting with %s", async (action, next) => {
    const { look, focus, step, cancel } = await setup();
    await focus();
    await step("next");
    expect(await look()).toBe("break");
    await (action === "cancel" ? cancel() : step(action));
    expect(await look()).toBe(next);
  });

  it("is happy for 30 minutes after a focus", async () => {
    const { at, look, focus, finish } = await setup();
    await focus({});
    await finish();
    at("08:30:00");
    expect(await look()).toBe("happy");
    at("08:30:01");
    expect(await look()).toBe("calm");
  });

  it("is sad after more than 3 hours of work without a focus", async () => {
    const { at, look, work } = await setup();
    await work();
    at("11:00:00");
    expect(await look()).toBe("calm");
    at("11:00:01");
    expect(await look()).toBe("sad");
  });
});

// Happy and sad, or a focus and a break, can never be true together.
describe("two looks at the same time", () => {
  it("tired wins over a focus", async () => {
    const { at, look, work, focus } = await setup();
    await work();
    await focus();
    at("17:00:00");
    expect(await look()).toBe("tired");
  });

  it("tired wins over a break, and over a focus that just finished", async () => {
    const { at, look, work, focus, step, cancel } = await setup();
    await work();
    at("16:58:00");
    await focus();
    await step("next");
    expect(await look()).toBe("break");
    at("17:00:00");
    expect(await look()).toBe("tired");
    await cancel();
    expect(await look()).toBe("tired");
  });

  it("tired wins over sad", async () => {
    const { at, look, work } = await setup();
    await work();
    at("16:59:00");
    expect(await look()).toBe("sad");
    at("17:00:00");
    expect(await look()).toBe("tired");
  });

  it("a focus and a break win over happy", async () => {
    const { look, focus, step, finish } = await setup();
    await focus({});
    await finish();
    expect(await look()).toBe("happy");
    await focus();
    expect(await look()).toBe("focus");
    await step("next");
    expect(await look()).toBe("break");
  });

  it("a focus and a break win over sad", async () => {
    const { at, look, work, focus, step } = await setup();
    await work();
    at("12:00:00");
    expect(await look()).toBe("sad");
    await focus();
    expect(await look()).toBe("focus");
    await step("next");
    expect(await look()).toBe("break");
  });
});
