import { Router } from "express";
import type { StateService } from "../../core/state.ts";
import type { SummaryService } from "../../core/summary.ts";
import { sendData } from "../responses.ts";
import { summaryQuery } from "../validation.ts";

export function createOverviewRoutes(state: StateService, summary: SummaryService): Router {
  const router = Router();

  router.get("/state", (_req, res) => {
    sendData(res, state.current());
  });

  router.get("/summary", (req, res) => {
    sendData(res, summary.ofDay(summaryQuery.parse(req.query).date));
  });

  return router;
}
