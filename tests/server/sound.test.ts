import { expect, it, vi } from "vitest";
import { connectMcp } from "../helpers/mcp-client.ts";
import { startTestServer } from "../helpers/test-server.ts";

const PATH = "/settings/sound";

it("is on until the user turns it off, and is remembered after closing", async () => {
  const onChange = vi.fn();
  const first = await startTestServer({ onChange });
  expect((await first.send("GET", PATH)).body.data).toBe(true);
  expect((await first.send("PUT", PATH, { body: { enabled: false } })).body.data).toBe(false);
  expect(onChange.mock.calls).toEqual([["sound"]]);
  await first.close();

  const second = await startTestServer({ dataDir: first.dataDir });
  expect((await second.send("GET", PATH)).body.data).toBe(false);
});

it.each([{ enabled: "no" }, { enabled: 0 }, {}, { enabled: false, x: 1 }])(
  "rejects %j and saves nothing",
  async (body) => {
    const { send } = await startTestServer();
    const response = await send("PUT", PATH, { body });
    expect([response.status, response.body.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect((await send("GET", PATH)).body.data).toBe(true);
  },
);

it("gives the AI no tool for the sound", async () => {
  const mcp = await connectMcp(await startTestServer());
  const { tools } = await mcp.client.listTools();
  expect(tools.length).toBeGreaterThan(0);
  expect(JSON.stringify(tools)).not.toMatch(/sound/i);
});
