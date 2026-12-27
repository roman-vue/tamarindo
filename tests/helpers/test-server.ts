import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { request, type OutgoingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { createLogger } from "../../src/server/logger.ts";
import { startServer, type ServerOptions } from "../../src/server/server.ts";

export interface TestResponse {
  status: number;
  headers: Record<string, unknown>;
  text: string;
  body: any;
}

export interface SendOptions {
  /** Sent as JSON, unless it is already a string. */
  body?: unknown;
  /** Replaces the default headers. Use undefined to remove one. */
  headers?: Record<string, string | undefined>;
}

export function createTempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "tamarindo-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** A real server on a free port, with a temporary database. */
export async function startTestServer(options: Partial<ServerOptions> = {}) {
  const dataDir = options.dataDir ?? createTempFolder();
  const logs: string[] = [];
  // It starts on Monday at 10:00 in Bogota and only moves when a test moves it.
  let time = new Date("2026-12-21T15:00:00.000Z");
  const server = await startServer({
    port: 0,
    allowedOrigins: [],
    timeZone: "America/Bogota",
    clock: () => time,
    logger: createLogger((line) => logs.push(line)),
    ...options,
    dataDir,
  });
  onTestFinished(() => server.close());
  const token = readFileSync(join(dataDir, "token"), "utf8");
  // Its name changes with each change of token.
  const mcpFile = readdirSync(dataDir).find((file) => file.startsWith("mcp-token"))!;
  const mcpToken = readFileSync(join(dataDir, mcpFile), "utf8");

  return {
    ...server,
    dataDir,
    token,
    mcpToken,
    logs,
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    send: (method: string, path: string, { body, headers }: SendOptions = {}) =>
      sendRequest(server.port, method, path, body, {
        authorization: `Bearer ${token}`,
        ...(body !== undefined && { "content-type": "application/json" }),
        ...headers,
      }),
  };
}

export type TestServer = Awaited<ReturnType<typeof startTestServer>>;

// Uses node:http because fetch does not allow a fake Host.
function sendRequest(
  port: number,
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string | undefined>,
): Promise<TestResponse> {
  const payload = body === undefined || typeof body === "string" ? body : JSON.stringify(body);
  const sent: OutgoingHttpHeaders = Object.fromEntries(
    Object.entries(headers).filter(([, value]) => value !== undefined),
  );
  if (payload !== undefined) sent["content-length"] = Buffer.byteLength(payload);

  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method, path, headers: sent, agent: false },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            body: JSON.parse(text),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}
