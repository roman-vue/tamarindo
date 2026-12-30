import type { Clock } from "../core/clock.ts";
import type { AiUseRepository } from "../db/ai-use-repository.ts";
import { loadMcpToken, replaceMcpToken } from "./token.ts";

const SAVE_EVERY_MS = 60_000;

export interface McpAccessStatus {
  /** The AI programs read the token from here. The token itself never leaves the server. */
  tokenFile: string;
  /** The last time that an AI used a tool. */
  lastUsedAt: string | null;
  /** Whether to offer the connection. Once, and only if no AI ever used a tool. */
  invite: boolean;
}

export interface McpAccessOptions {
  dataDir: string;
  repository: AiUseRepository;
  clock?: Clock | undefined;
  /** Called at most once a minute. */
  onUse?: (() => void) | undefined;
}

export type McpAccess = ReturnType<typeof createMcpAccess>;

/** Who may use /mcp, and when it was last used. */
export function createMcpAccess(options: McpAccessOptions) {
  const { dataDir, repository, clock = () => new Date(), onUse } = options;
  let current = loadMcpToken(dataDir);

  const status = (): McpAccessStatus => ({
    tokenFile: current.path,
    lastUsedAt: repository.read(),
    invite: repository.read() === null && !repository.wasInvited(),
  });

  return {
    token: () => current.token,
    status,

    /** Cuts off every AI at once. */
    changeToken(): McpAccessStatus {
      // The old one stops working here, even if its file cannot be deleted.
      replaceMcpToken(dataDir, (next) => {
        current = next;
      });
      return status();
    },

    closeInvitation(): McpAccessStatus {
      repository.saveInvited();
      return status();
    },

    recordUse(): void {
      const now = clock();
      const last = repository.read();
      // An AI may use many tools in a row. The panel only shows minutes.
      if (last !== null && Math.abs(now.getTime() - Date.parse(last)) < SAVE_EVERY_MS) return;
      repository.save(now.toISOString());
      onUse?.();
    },
  };
}
