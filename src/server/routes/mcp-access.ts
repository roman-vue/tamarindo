import { Router } from "express";
import type { McpAccess } from "../mcp-access.ts";
import { sendData } from "../responses.ts";

/** Only for the user: the token of the MCP does not work here. */
export function createMcpAccessRoutes(access: McpAccess): Router {
  const router = Router();

  router.get("/mcp-access", (_req, res) => {
    sendData(res, access.status());
  });

  router.post("/mcp-access/change-token", (_req, res) => {
    sendData(res, access.changeToken());
  });

  return router;
}
