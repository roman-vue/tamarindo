import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };

it("GET /state has the mood, the pomodoro and the workday", async () => {
  const { send } = await startTestServer();
  expect((await send("GET", "/state")).body).toEqual({
    success: true,
    data: {
      mood: "calm",
      pomodoro: null,
      routine: null,
      workday: { enabled: false, session: null, outsideSchedule: false },
    },
  });

  await send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
  await send("POST", "/workday/start");
  await send("POST", "/pomodoros", { body: { task: "Focus" } });
  expect((await send("GET", "/state")).body.data).toMatchObject({
    mood: "calm",
    pomodoro: { routine: "free", remainingSeconds: 1500 },
    workday: { enabled: true, session: { kind: "normal", endedAt: null }, outsideSchedule: false },
  });

  await send("POST", "/pomodoros/current/finish");
  expect((await send("GET", "/state")).body.data).toMatchObject({ mood: "happy", pomodoro: null });
});

it("GET /summary uses today or the given date", async () => {
  const { send, setTime } = await startTestServer();
  await send("POST", "/notes", { body: { content: "Monday note" } });
  setTime("2026-12-22T09:00:00-05:00");
  expect((await send("GET", "/summary")).body).toEqual({
    success: true,
    data: {
      date: "2026-12-22",
      timeZone: "America/Bogota",
      notes: [],
      pomodoros: [],
      tasksDone: [],
      tasksPending: [],
      work: null,
    },
  });
  expect((await send("GET", "/summary?date=2026-12-21")).body.data).toMatchObject({
    date: "2026-12-21",
    notes: [{ content: "Monday note" }],
  });
});

it.each(["date=2026-02-30", "date=", "day=2026-12-21"])(
  "GET /summary rejects ?%s",
  async (query) => {
    const { send } = await startTestServer();
    const response = await send("GET", `/summary?${query}`);
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_ERROR");
  },
);
