import { readFile } from "node:fs/promises";
import type { AiConnection } from "./commands.ts";

const TIMEOUT_MS = 5_000;

/** How many tools an AI would see, or null if it cannot connect. A real MCP request. */
export async function countTools({ url, tokenFile }: AiConnection): Promise<number | null> {
  // Only when it is needed: the app must start fast.
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "tamarindo-check", version: "1.0.0" });
  try {
    // From the file, like the AI programs: this also proves that the file is right.
    const token = (await readFile(tokenFile, "utf8")).trim();
    const headers = { authorization: `Bearer ${token}` };
    const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } });
    await client.connect(transport, { timeout: TIMEOUT_MS });
    return (await client.listTools(undefined, { timeout: TIMEOUT_MS })).tools.length;
  } catch {
    // The user sees that it failed. The error may quote the request.
    return null;
  } finally {
    await client.close().catch(() => {});
  }
}
