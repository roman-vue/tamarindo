import { expect, it } from "vitest";
import { startTestServer } from "../helpers/test-server.ts";

it("remembers one size for each monitor, also after closing", async () => {
  const first = await startTestServer();
  expect((await first.send("GET", "/companion/sizes")).body.data).toEqual({});
  await first.send("PUT", "/companion/sizes", { body: { display: "18812", scale: 3 } });
  await first.send("PUT", "/companion/sizes", { body: { display: "95862", scale: 3 } });
  const changed = await first.send("PUT", "/companion/sizes", {
    body: { display: "95862", scale: 2 },
  });
  expect(changed.body.data).toEqual({ "18812": 3, "95862": 2 });
  await first.close();

  const second = await startTestServer({ dataDir: first.dataDir });
  expect((await second.send("GET", "/companion/sizes")).body.data).toEqual(changed.body.data);
});

it.each([
  { display: "1", scale: 1 },
  { display: "1", scale: 2.5 },
  { display: "1", scale: 4 },
  { display: "1", scale: "3" },
  { display: "", scale: 2 },
  { display: "__proto__", scale: 2 },
  { display: 1, scale: 2 },
  { display: "1" },
])("rejects %j and saves nothing", async (body) => {
  const { send } = await startTestServer();
  const response = await send("PUT", "/companion/sizes", { body });
  expect([response.status, response.body.code]).toEqual([400, "VALIDATION_ERROR"]);
  expect((await send("GET", "/companion/sizes")).body.data).toEqual({});
});
