import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { onTestFinished } from "vitest";

/** The official client of the SDK, over real HTTP. */
export async function connectMcp(
  server: { port: number; mcpToken: string },
  era: "modern" | "legacy" = "modern",
) {
  const client = new Client(
    { name: "tamarindo-tests", version: "1.0.0" },
    { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } },
  );
  const url = new URL(`http://127.0.0.1:${server.port}/mcp`);
  const headers = { authorization: `Bearer ${server.mcpToken}` };
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  onTestFinished(() => client.close());

  return {
    client,
    toolNames: async () => (await client.listTools()).tools.map(({ name }) => name),
    /** Returns the data of a tool, or throws its error. */
    call: async (name: string, input: Record<string, unknown> = {}): Promise<any> => {
      const { content, isError } = await client.callTool({ name, arguments: input });
      const [block] = content;
      if (block?.type !== "text") throw new Error("The tool did not return text");
      if (isError) throw new Error(block.text);
      return JSON.parse(block.text);
    },
  };
}
