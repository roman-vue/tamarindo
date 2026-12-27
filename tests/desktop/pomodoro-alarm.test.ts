import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../src/desktop/api-client.ts";
import { createPomodoroAlarm } from "../../src/desktop/pomodoro-alarm.ts";
import { createStatePoller, type StatePoller } from "../../src/desktop/state-poller.ts";
import { connectMcp } from "../helpers/mcp-client.ts";
import { createPomodoro, createRoutine } from "../helpers/state.ts";
import { startTestServer } from "../helpers/test-server.ts";

describe("pomodoro alarm", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    const refresh = vi.fn();
    const ring = vi.fn();
    return { alarm: createPomodoroAlarm({ refresh, ring }), refresh, ring };
  }

  it("has no timer without a pomodoro", () => {
    const { alarm } = setup();
    alarm.update(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has only one timer, no matter how many states arrive", () => {
    const { alarm } = setup();
    alarm.update(createPomodoro({ remainingSeconds: 60 }));
    alarm.update(createPomodoro({ remainingSeconds: 30 }));
    expect(vi.getTimerCount()).toBe(1);
  });

  it("asks for the state when the time ends, and rings only if it is still active", () => {
    const { alarm, refresh, ring } = setup();
    alarm.update(createPomodoro({ remainingSeconds: 60 }));
    vi.advanceTimersByTime(59_999);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(ring).not.toHaveBeenCalled();
    alarm.update(createPomodoro({ remainingSeconds: 0 }));
    expect(ring).toHaveBeenCalledTimes(1);
  });

  it("rings once for each pomodoro", () => {
    const { alarm, ring } = setup();
    alarm.update(createPomodoro({ remainingSeconds: 0 }));
    alarm.update(createPomodoro({ remainingSeconds: 0 }));
    expect(ring).toHaveBeenCalledTimes(1);
    alarm.update(createPomodoro({ id: 2, remainingSeconds: 0 }));
    expect(ring).toHaveBeenCalledTimes(2);
  });

  it("says what ended", () => {
    const { alarm, ring } = setup();
    const over = { remainingSeconds: 0 };
    const focus = { step: "focus", next: { round: 1, step: "short_break" } } as const;
    alarm.update(createPomodoro({ id: 1, ...over }));
    alarm.update(createPomodoro({ id: 2, ...over }), createRoutine({ ...focus, ...over }));
    alarm.update(null, createRoutine(over));
    alarm.update(createPomodoro({ id: 3, ...over }), createRoutine({ ...focus, ...over, next: null }));
    alarm.update(null, createRoutine({ ...over, startedAt: "later", step: "long_break", next: null }));
    expect(ring.mock.calls.flat()).toEqual(["pomodoro", "focus", "break", "routine", "routine"]);
  });

  it("has one timer in a break, and rings once for each break", () => {
    const { alarm, refresh, ring } = setup();
    alarm.update(null, createRoutine({ remainingSeconds: 300 }));
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(300_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    alarm.update(null, createRoutine({ remainingSeconds: 0 }));
    alarm.update(null, createRoutine({ remainingSeconds: 0 }));
    expect(ring).toHaveBeenCalledTimes(1);
    alarm.update(null, createRoutine({ remainingSeconds: 0, round: 2, startedAt: "later" }));
    expect(ring).toHaveBeenCalledTimes(2);
  });

  it("is silent, without a timer, while a step waits for the user", () => {
    const { alarm, ring } = setup();
    alarm.update(null, createRoutine({ waiting: true, startedAt: null }));
    expect(vi.getTimerCount()).toBe(0);
    expect(ring).not.toHaveBeenCalled();
  });

  it.each(["finished or cancelled", "stopped"])("forgets the timer when it is %s", (how) => {
    const { alarm, refresh } = setup();
    alarm.update(createPomodoro());
    if (how === "stopped") alarm.stop();
    else alarm.update(null);
    vi.runAllTimers();
    expect(refresh).not.toHaveBeenCalled();
  });
});

// The poller never starts here, like when Tamarindo is hidden.
it("rings for a pomodoro that the AI starts, without polling", async () => {
  let poller: StatePoller | undefined;
  const server = await startTestServer({ onChange: (change) => void poller?.refresh(change) });
  const api = createApiClient(server.port, server.token);
  const rang = Promise.withResolvers<void>();
  const alarm = createPomodoroAlarm({
    refresh: () => void poller?.refresh(),
    ring: () => rang.resolve(),
  });
  const armed = Promise.withResolvers<number>();
  poller = createStatePoller({
    readState: api.state,
    onState: ({ pomodoro }, change) => {
      if (change) {
        armed.resolve(pomodoro!.remainingSeconds);
        // The server says that the minute is over, and only 10 ms really pass.
        server.setTime("2026-12-21T15:01:00.000Z");
        alarm.update({ ...pomodoro!, remainingSeconds: 0.01 });
      } else {
        alarm.update(pomodoro);
      }
    },
    onError: rang.reject,
  });

  const mcp = await connectMcp(server);
  await mcp.call("start_pomodoro", { task: "From the AI", plannedMinutes: 1 });
  expect(await armed.promise).toBe(60);
  await rang.promise;
  // It does not finish by itself.
  expect((await api.state()).pomodoro).toMatchObject({ status: "active", remainingSeconds: 0 });
});
