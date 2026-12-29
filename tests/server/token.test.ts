import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadToken } from "../../src/server/token.ts";
import { createTempFolder, startTestServer } from "../helpers/test-server.ts";

const permissions = (path: string) => (statSync(path).mode & 0o777).toString(8);

it("is random, and different for each data folder", () => {
  const first = loadToken(createTempFolder());
  expect(first).toMatch(/^[\w-]{43}$/);
  expect(loadToken(createTempFolder())).not.toBe(first);
});

it("is different for the MCP, which also keeps its own", async () => {
  const first = await startTestServer();
  expect(first.mcpToken).toMatch(/^[\w-]{43}$/);
  expect(first.mcpToken).not.toBe(first.token);
  await first.close();
  const second = await startTestServer({ dataDir: first.dataDir });
  expect(second.mcpToken).toBe(first.mcpToken);
});

it("stays the same after a restart", async () => {
  const first = await startTestServer();
  await first.close();
  const second = await startTestServer({ dataDir: first.dataDir });
  expect(second.token).toBe(first.token);
  expect((await second.send("GET", "/notes")).status).toBe(200);
});

// Windows has no such permissions: there, the user's profile protects the files.
it.skipIf(process.platform === "win32")("only the user can read the data", async () => {
  const dataDir = join(createTempFolder(), "new", "tamarindo");
  await startTestServer({ dataDir });
  expect(permissions(dataDir)).toBe("700");
  expect(permissions(join(dataDir, "token"))).toBe("600");
  expect(permissions(join(dataDir, "mcp-token"))).toBe("600");
  expect(permissions(join(dataDir, "tamarindo.db"))).toBe("600");
});

it.skipIf(process.platform === "win32")("closes a token file that others could read", () => {
  const folder = createTempFolder();
  const token = loadToken(folder);
  chmodSync(join(folder, "token"), 0o644);
  expect(loadToken(folder)).toBe(token);
  expect(permissions(join(folder, "token"))).toBe("600");
});

it.skipIf(process.platform === "win32")("closes a database that others could read", async () => {
  const dataDir = createTempFolder();
  const path = join(dataDir, "tamarindo.db");
  await (await startTestServer({ dataDir })).close();
  chmodSync(path, 0o644);
  await startTestServer({ dataDir });
  expect(permissions(path)).toBe("600");
});

// An empty token would let anyone in.
it.each(["", "short"])("refuses to start with a damaged file: %j", async (content) => {
  const dataDir = createTempFolder();
  writeFileSync(join(dataDir, "token"), content);
  await expect(startTestServer({ dataDir })).rejects.toThrow(/token file is damaged/);
  expect(readFileSync(join(dataDir, "token"), "utf8")).toBe(content);
});
