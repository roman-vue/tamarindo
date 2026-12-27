import { Router } from "express";
import type { CompanionService } from "../../core/companion.ts";
import { sendData } from "../responses.ts";
import { companionSizeBody } from "../validation.ts";

export function createCompanionRoutes(companion: CompanionService): Router {
  const router = Router();

  router.get("/companion/sizes", (_req, res) => {
    sendData(res, companion.sizes());
  });

  router.put("/companion/sizes", (req, res) => {
    sendData(res, companion.setSize(companionSizeBody.parse(req.body ?? {})));
  });

  return router;
}
