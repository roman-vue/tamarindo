import { expect, it, vi } from "vitest";
import { connectMcp } from "../helpers/mcp-client.ts";
import { startTestServer } from "../helpers/test-server.ts";

const PATH = "/settings/language";

it("is automatic until the user chooses, and is remembered after closing", async () => {
  const onChange = vi.fn();
  const first = await startTestServer({ onChange });
  expect((await first.send("GET", PATH)).body.data).toBe("automatic");
  expect((await first.send("PUT", PATH, { body: { language: "en" } })).body.data).toBe("en");
  expect(onChange.mock.calls).toEqual([["language"]]);
  await first.close();

  const second = await startTestServer({ dataDir: first.dataDir });
  expect((await second.send("GET", PATH)).body.data).toBe("en");
});

it.each([{ language: "fr" }, { language: "" }, { language: 1 }, {}, { language: "es", x: 1 }])(
  "rejects %j and saves nothing",
  async (body) => {
    const { send } = await startTestServer();
    const response = await send("PUT", PATH, { body });
    expect([response.status, response.body.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect((await send("GET", PATH)).body.data).toBe("automatic");
  },
);

it("gives the AI no tool for the language or for opening a page", async () => {
  const mcp = await connectMcp(await startTestServer());
  const { tools } = await mcp.client.listTools();
  expect(tools.length).toBeGreaterThan(0);
  expect(JSON.stringify(tools)).not.toMatch(/language|github|browser|https?:\/\/github/i);
});
