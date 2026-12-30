import { existsSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { connectMcp } from "../helpers/mcp-client.ts";
import { startTestServer, type TestServer } from "../helpers/test-server.ts";

const access = async ({ send }: TestServer) => (await send("GET", "/mcp-access")).body.data;
const change = async ({ send }: TestServer) =>
  (await send("POST", "/mcp-access/change-token")).body.data;
const mcpFiles = (dataDir: string) =>
  readdirSync(dataDir).filter((file) => file.startsWith("mcp-token"));

describe("change of token", () => {
  it("cuts off a connected AI at once, and lets the new token in", async () => {
    const server = await startTestServer();
    const mcp = await connectMcp(server);
    await mcp.toolNames();
    const { tokenFile } = await change(server);

    await expect(mcp.toolNames()).rejects.toMatchObject({});
    await expect(connectMcp(server)).rejects.toMatchObject({});
    const mcpToken = readFileSync(tokenFile, "utf8");
    expect(mcpToken).toMatch(/^[\w-]{43}$/);
    expect(mcpToken).not.toBe(server.mcpToken);
    expect(await (await connectMcp({ ...server, mcpToken })).toolNames()).toContain("create_note");
    // The panel stays connected.
    expect((await server.send("GET", "/notes")).status).toBe(200);
  });

  // An AI reads its file again after a 401. The same name would let it back in.
  it("uses another file and deletes the old one, every time", async () => {
    const server = await startTestServer();
    const seen = [(await access(server)).tokenFile];
    for (let i = 0; i < 3; i++) {
      const { tokenFile } = await change(server);
      expect(seen).not.toContain(tokenFile);
      seen.push(tokenFile);
      expect(mcpFiles(server.dataDir)).toEqual([basename(tokenFile)]);
    }
    if (process.platform !== "win32") {
      expect((statSync(seen.at(-1)).mode & 0o777).toString(8)).toBe("600");
    }
  });

  it("is still changed after a restart", async () => {
    const first = await startTestServer();
    const { tokenFile } = await change(first);
    const token = readFileSync(tokenFile, "utf8");
    await first.close();
    writeFileSync(join(first.dataDir, "mcp-token"), first.mcpToken);
    utimesSync(join(first.dataDir, "mcp-token"), 1, 1);
    // The old file is back, as if the app had died before it was deleted.
    const second = await startTestServer({ dataDir: first.dataDir });
    expect((await access(second)).tokenFile).toBe(tokenFile);
    expect(existsSync(join(first.dataDir, "mcp-token"))).toBe(false);
    await expect(connectMcp({ port: second.port, mcpToken: first.mcpToken })).rejects.toMatchObject({});
    await connectMcp({ port: second.port, mcpToken: token });
  });

  it("never sends or logs a token", async () => {
    const server = await startTestServer();
    const before = await server.send("GET", "/mcp-access");
    const after = await server.send("POST", "/mcp-access/change-token");
    const created = readFileSync(after.body.data.tokenFile, "utf8");
    for (const text of [before.text, after.text, server.logs.join("\n")]) {
      for (const token of [server.token, server.mcpToken, created]) {
        expect(text).not.toContain(token);
      }
    }
  });

  it("has no MCP tool", async () => {
    const mcp = await connectMcp(await startTestServer());
    for (const name of await mcp.toolNames()) expect(name).not.toMatch(/token|connect|access|client/);
  });
});

describe("invitation to connect an AI", () => {
  const close = async ({ send }: TestServer) =>
    (await send("POST", "/mcp-access/close-invitation")).body.data;

  it("comes once, and not again after a restart", async () => {
    const first = await startTestServer();
    expect((await access(first)).invite).toBe(true);
    expect((await close(first)).invite).toBe(false);
    await first.close();
    const second = await startTestServer({ dataDir: first.dataDir });
    expect((await access(second)).invite).toBe(false);
  });

  it("does not come to someone who already uses an AI", async () => {
    const server = await startTestServer();
    const mcp = await connectMcp(server);
    await mcp.toolNames();
    expect((await access(server)).invite).toBe(true);
    await mcp.call("current_state");
    expect((await access(server)).invite).toBe(false);
  });

  it("cannot be closed by an AI", async () => {
    const server = await startTestServer();
    const headers = { authorization: `Bearer ${server.mcpToken}` };
    const { status } = await server.send("POST", "/mcp-access/close-invitation", { headers });
    expect(status).toBe(401);
    expect((await access(server)).invite).toBe(true);
  });
});

describe("last use by an AI", () => {
  it("only counts tools, not a connection test or the panel", async () => {
    const server = await startTestServer();
    const mcp = await connectMcp(server);
    await mcp.toolNames();
    await server.send("POST", "/notes", { body: { content: "Mine" } });
    expect((await access(server)).lastUsedAt).toBeNull();
    await mcp.call("current_state");
    expect((await access(server)).lastUsedAt).toBe("2026-12-21T15:00:00.000Z");
  });

  it("is saved once a minute, and tells it", async () => {
    const onAiUse = vi.fn();
    const server = await startTestServer({ onAiUse });
    const mcp = await connectMcp(server);
    const useAt = async (time: string) => {
      server.setTime(`2026-12-21T${time}.000Z`);
      await mcp.call("current_state");
      return (await access(server)).lastUsedAt;
    };
    expect(await useAt("15:00:00")).toBe("2026-12-21T15:00:00.000Z");
    expect(await useAt("15:00:59")).toBe("2026-12-21T15:00:00.000Z");
    expect(onAiUse).toHaveBeenCalledTimes(1);
    expect(await useAt("15:01:00")).toBe("2026-12-21T15:01:00.000Z");
    expect(onAiUse).toHaveBeenCalledTimes(2);
    // The clock of the computer went back: the time must not stay in the future.
    expect(await useAt("10:00:00")).toBe("2026-12-21T10:00:00.000Z");
  });

  it("also counts a tool that fails, and survives a restart", async () => {
    const first = await startTestServer();
    const mcp = await connectMcp(first);
    await expect(mcp.call("finish_pomodoro")).rejects.toThrow();
    await first.close();
    const second = await startTestServer({ dataDir: first.dataDir });
    expect((await access(second)).lastUsedAt).toBe("2026-12-21T15:00:00.000Z");
  });
});
