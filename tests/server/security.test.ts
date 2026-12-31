import { networkInterfaces } from "node:os";
import { connect } from "node:net";
import { describe, expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

const PROTECTED_ROUTES = [
  ["GET", "/notes"],
  ["POST", "/notes"],
  ["PATCH", "/notes/1"],
  ["POST", "/notes/1/archive"],
  ["POST", "/notes/1/restore"],
  ["POST", "/notes/1/done"],
  ["POST", "/notes/1/undone"],
  ["GET", "/companion/sizes"],
  ["PUT", "/companion/sizes"],
  ["GET", "/tasks"],
  ["POST", "/tasks"],
  ["PATCH", "/tasks/1"],
  ["DELETE", "/tasks/1"],
  ["POST", "/tasks/1/done"],
  ["POST", "/tasks/1/undone"],
  ["GET", "/pomodoros/last-routine"],
  ["POST", "/pomodoros"],
  ["POST", "/pomodoros/current/finish"],
  ["POST", "/pomodoros/current/cancel"],
  ["POST", "/workday/start"],
  ["POST", "/workday/finish"],
  ["GET", "/schedule"],
  ["PUT", "/schedule"],
  ["GET", "/settings"],
  ["POST", "/settings/workday/enable"],
  ["POST", "/settings/workday/disable"],
  ["GET", "/settings/sound"],
  ["PUT", "/settings/sound"],
  ["GET", "/overtime"],
  ["GET", "/state"],
  ["GET", "/summary"],
  ["GET", "/mcp-access"],
  ["POST", "/mcp-access/change-token"],
  ["POST", "/mcp-access/close-invitation"],
  // Without a token, nobody can find out which routes exist.
  ["GET", "/unknown"],
] as const;

describe("token", () => {
  it.each(PROTECTED_ROUTES)("%s %s needs it", async (method, path) => {
    const { send } = await startTestServer();
    const response = await send(method, path, { headers: { authorization: undefined } });
    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      code: "UNAUTHORIZED",
      message: "Missing or invalid token",
    });
  });

  it.each(PROTECTED_ROUTES)("%s %s rejects the one of the MCP", async (method, path) => {
    const { send, mcpToken } = await startTestServer();
    const response = await send(method, path, {
      headers: { authorization: `Bearer ${mcpToken}` },
    });
    expect(response.status).toBe(401);
  });

  // timingSafeEqual throws on different lengths, which would give a 500.
  it.each([
    ["the same length", (token: string) => `Bearer ${"x".repeat(token.length)}`],
    ["one changed character", (token: string) => `Bearer ${token.slice(0, -1)}!`],
    ["a shorter length", (token: string) => `Bearer ${token.slice(0, -1)}`],
    ["a longer length", (token: string) => `Bearer ${token}x`],
    ["no value", () => "Bearer "],
    ["another scheme", (token: string) => `Basic ${token}`],
  ])("rejects one with %s", async (_problem, authorization) => {
    const { send, token } = await startTestServer();
    const response = await send("GET", "/notes", {
      headers: { authorization: authorization(token) },
    });
    expect(response.status).toBe(401);
  });

  it("is not needed for the health check", async () => {
    const { send } = await startTestServer();
    const response = await send("GET", "/health", { headers: { authorization: undefined } });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  // An oversized body gives 413 with a token, so 401 proves the order.
  it("is checked before the body is read", async () => {
    const { send } = await startTestServer();
    const body = { content: "x".repeat(200_000) };
    expect((await send("POST", "/notes", { body })).status).toBe(413);
    expect(
      (await send("POST", "/notes", { body, headers: { authorization: "Bearer bad" } })).status,
    ).toBe(401);
  });
});

describe("Host", () => {
  it.each(["/notes", "/health"])("rejects unknown values on %s", async (path) => {
    const { send, port } = await startTestServer();
    const hosts = ["evil.example", `evil.example:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`];
    for (const host of hosts) {
      const response = await send("GET", path, { headers: { host } });
      expect([host, response.status, response.body.code]).toEqual([host, 403, "HOST_NOT_ALLOWED"]);
    }
  });

  it("accepts localhost with the right port", async () => {
    const { send, port } = await startTestServer();
    const response = await send("GET", "/notes", { headers: { host: `localhost:${port}` } });
    expect(response.status).toBe(200);
  });
});

describe("Origin", () => {
  it.each(["/notes", "/health"])("rejects unknown values on %s", async (path) => {
    const { send } = await startTestServer({ allowedOrigins: ["http://localhost:5173"] });
    for (const origin of ["https://evil.example", "null", "http://localhost:5174"]) {
      const response = await send("GET", path, { headers: { origin } });
      expect([origin, response.status, response.body.code]).toEqual([
        origin,
        403,
        "ORIGIN_NOT_ALLOWED",
      ]);
    }
  });

  it("accepts one of the list", async () => {
    const origin = "http://localhost:5173";
    const { send } = await startTestServer({ allowedOrigins: [origin] });
    expect((await send("GET", "/notes", { headers: { origin } })).status).toBe(200);
  });
});

// Other devices reach this computer through these addresses.
const externalAddress = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === "IPv4" && !address.internal)?.address;

it.skipIf(!externalAddress)("does not listen on the network address", async () => {
  const { port } = await startTestServer();
  const result = await new Promise((resolve) => {
    const socket = connect(port, externalAddress!);
    socket.once("connect", () => {
      socket.destroy();
      resolve("connected");
    });
    socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code));
  });
  expect(result).toBe("ECONNREFUSED");
});
