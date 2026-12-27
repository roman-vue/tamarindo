import { describe, expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

const MONDAY = { weekday: 1, startTime: "07:30", endTime: "17:00" };
const TUESDAY = { weekday: 2, startTime: "08:00", endTime: "12:00" };
const REPORT = "/overtime?from=2026-12-21&to=2026-12-21";

async function startEnabledServer() {
  const server = await startTestServer();
  const response = await server.send("POST", "/settings/workday/enable", {
    body: { schedule: [MONDAY] },
  });
  expect(response.status).toBe(200);
  return server;
}

describe("settings", () => {
  it("is off at first, and can be turned on and off keeping the schedule", async () => {
    const { send } = await startTestServer();
    const enabled = async () => (await send("GET", "/settings")).body.data;
    expect(await enabled()).toEqual({ workday: { enabled: false, answered: false } });

    await send("POST", "/settings/workday/enable", { body: { schedule: [MONDAY] } });
    expect(await enabled()).toEqual({ workday: { enabled: true, answered: true } });

    expect((await send("POST", "/settings/workday/disable")).status).toBe(200);
    expect(await enabled()).toEqual({ workday: { enabled: false, answered: true } });
    expect((await send("GET", "/schedule")).body.data).toEqual([MONDAY]);
  });

  it("remembers a no, so the app asks only once", async () => {
    const { send } = await startTestServer();
    const declined = await send("POST", "/settings/workday/decline");
    expect(declined.status).toBe(200);
    expect(declined.body.data).toEqual({ workday: { enabled: false, answered: true } });
    expect((await send("GET", "/settings")).body.data).toEqual(declined.body.data);
  });

  it("cannot decline when tracking is already on", async () => {
    const { send } = await startEnabledServer();
    expect((await send("POST", "/settings/workday/decline")).status).toBe(409);
    expect((await send("GET", "/settings")).body.data.workday.enabled).toBe(true);
  });

  it("does not let the MCP token decline", async () => {
    const { send, mcpToken } = await startTestServer();
    const response = await send("POST", "/settings/workday/decline", {
      headers: { authorization: `Bearer ${mcpToken}` },
    });
    expect(response.status).toBe(401);
    expect((await send("GET", "/settings")).body.data.workday.answered).toBe(false);
  });

  it("needs a schedule to turn tracking on", async () => {
    const { send } = await startTestServer();
    for (const body of [undefined, { schedule: [] }]) {
      expect((await send("POST", "/settings/workday/enable", { body })).status).toBe(400);
    }
    expect((await send("GET", "/settings")).body.data.workday.enabled).toBe(false);
  });

  it("cannot be turned off during a session", async () => {
    const { send } = await startEnabledServer();
    await send("POST", "/workday/start");
    expect((await send("POST", "/settings/workday/disable")).status).toBe(409);
  });

  it.each([
    ["POST", "/workday/start", undefined],
    ["POST", "/workday/finish", undefined],
    ["PUT", "/schedule", { schedule: [MONDAY] }],
    ["POST", "/settings/workday/disable", undefined],
    ["GET", REPORT, undefined],
  ])("%s %s gives a clear error when tracking is off", async (method, path, body) => {
    const { send } = await startTestServer();
    const response = await send(method, path, { body });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("WORKDAY_DISABLED");
  });
});

describe("schedule", () => {
  it("replaces the whole schedule", async () => {
    const { send } = await startEnabledServer();
    const replaced = await send("PUT", "/schedule", { body: { schedule: [TUESDAY] } });
    expect(replaced.status).toBe(200);
    expect(replaced.body.data).toEqual([TUESDAY]);
    expect((await send("GET", "/schedule")).body.data).toEqual([TUESDAY]);
  });

  it("says which field is wrong and keeps the old schedule", async () => {
    const { send } = await startEnabledServer();
    const response = await send("PUT", "/schedule", {
      body: { schedule: [{ ...TUESDAY, weekday: "2" }] },
    });
    expect(response.status).toBe(400);
    expect(response.body.errors).toMatchObject([{ field: "schedule.0.weekday" }]);
    expect((await send("GET", "/schedule")).body.data).toEqual([MONDAY]);
  });
});

describe("workday and overtime", () => {
  // The "back at night" case of the design: everything belongs to Monday.
  it("reports 1 normal hour and 2 update hours", async () => {
    const { send, setTime } = await startEnabledServer();
    setTime("2026-12-21T07:30:00-05:00");
    expect((await send("POST", "/workday/start")).status).toBe(201);
    setTime("2026-12-21T18:00:00-05:00");
    expect((await send("POST", "/workday/finish")).status).toBe(200);
    setTime("2026-12-21T20:00:00-05:00");
    await send("POST", "/workday/start", { body: { kind: "update" } });
    setTime("2026-12-21T22:00:00-05:00");
    await send("POST", "/workday/finish");

    const report = await send("GET", REPORT);
    expect(report.status).toBe(200);
    expect(report.body.data).toEqual({
      from: "2026-12-21",
      to: "2026-12-21",
      days: [{ date: "2026-12-21", normalMs: 3_600_000, updateMs: 7_200_000 }],
      total: { normalMs: 3_600_000, updateMs: 7_200_000 },
    });
  });

  it("accepts the time when the session really ended", async () => {
    const { send, setTime } = await startEnabledServer();
    await send("POST", "/workday/start");
    setTime("2026-12-22T08:00:00-05:00");
    const finished = await send("POST", "/workday/finish", {
      body: { endedAt: "2026-12-21T17:00:00-05:00" },
    });
    expect(finished.body.data.endedAt).toBe("2026-12-21T22:00:00.000Z");
  });

  it("rejects a second active session", async () => {
    const { send } = await startEnabledServer();
    await send("POST", "/workday/start");
    expect((await send("POST", "/workday/start")).status).toBe(409);
  });

  it("gives 404 when there is no session to finish", async () => {
    const { send } = await startEnabledServer();
    expect((await send("POST", "/workday/finish")).status).toBe(404);
  });

  it.each([
    ["an unknown kind", "POST", "/workday/start", { kind: "party" }],
    ["a date without offset", "POST", "/workday/finish", { endedAt: "2026-12-21T17:00:00" }],
    ["a report without dates", "GET", "/overtime", undefined],
    ["an impossible date", "GET", "/overtime?from=2026-02-30&to=2026-03-01", undefined],
  ])("rejects %s", async (_problem, method, path, body) => {
    const { send } = await startEnabledServer();
    if (path === "/workday/finish") await send("POST", "/workday/start");
    const response = await send(method, path, { body });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_ERROR");
  });
});
