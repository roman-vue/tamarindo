import { describeServer, SERVER_INFO } from "../server/mcp-info.ts";
import { TOOLS } from "./tools.ts";

// The versions of the older protocol that the server accepts, newest first.
export const LEGACY_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
  "2024-10-07",
];

const METHOD_NOT_FOUND = -32601;
const NOT_AVAILABLE = -32000;

export interface OfflineRequest {
  method: string;
  params?: Record<string, unknown> | undefined;
  /** The protocol without a handshake wants these fields in each result. */
  modern: boolean;
}

type Answer =
  | { result: Record<string, unknown> }
  | { error: { code: number; message: string } };

/**
 * What the AI gets while Tamarindo cannot answer. The connection always works:
 * most AI programs try it once, and would forget Tamarindo until they restart.
 * Only using a tool says what is wrong.
 */
export function answerOffline({ method, params, modern }: OfflineRequest, reason: string): Answer {
  const complete = modern ? { resultType: "complete" } : {};
  switch (method) {
    case "initialize": {
      const asked = params?.["protocolVersion"];
      return {
        result: {
          protocolVersion: LEGACY_VERSIONS.find((version) => version === asked) ?? LEGACY_VERSIONS[0],
          // The real list may be different when Tamarindo opens.
          capabilities: { tools: { listChanged: true } },
          serverInfo: SERVER_INFO,
          instructions: describeServer(Intl.DateTimeFormat().resolvedOptions().timeZone),
        },
      };
    }
    case "server/discover":
      // The AI program then uses "initialize", which can say that the list changed.
      return { error: { code: METHOD_NOT_FOUND, message: "Method not found" } };
    case "ping":
      return { result: {} };
    case "tools/list":
      return {
        result: { tools: TOOLS, ...complete, ...(modern && { ttlMs: 0, cacheScope: "private" }) },
      };
    case "tools/call":
      // As a result and not as an error of the protocol, so the AI reads it.
      return { result: { content: [{ type: "text", text: reason }], isError: true, ...complete } };
    default:
      return { error: { code: NOT_AVAILABLE, message: reason } };
  }
}
