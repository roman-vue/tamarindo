import { Router } from "express";
import type { HistoryService } from "../../core/history.ts";
import type { RetentionService } from "../../core/retention.ts";
import type { WorkdayService } from "../../core/workday.ts";
import { sendData } from "../responses.ts";
import {
  correctWorkBody,
  historyWeekQuery,
  idParams,
  overtimeQuery,
  retentionBody,
  retentionPreviewQuery,
} from "../validation.ts";

/** Nothing here is for the AI: /mcp has none of it, and its token does not work here. */
export function createHistoryRoutes(
  history: HistoryService,
  workday: WorkdayService,
  retention: RetentionService,
): Router {
  const router = Router();

  router.get("/history", (req, res) => {
    sendData(res, history.between(overtimeQuery.parse(req.query)));
  });

  router.get("/history/week", (req, res) => {
    sendData(res, history.week(historyWeekQuery.parse(req.query).date));
  });

  router.patch("/work-sessions/:id", (req, res) => {
    const { id } = idParams.parse(req.params);
    sendData(res, workday.correct(id, correctWorkBody.parse(req.body ?? {})));
  });

  router.delete("/work-sessions/:id", (req, res) => {
    workday.remove(idParams.parse(req.params).id);
    sendData(res, null);
  });

  router.get("/retention", (_req, res) => {
    sendData(res, retention.status());
  });

  router.get("/retention/preview", (req, res) => {
    sendData(res, retention.preview(retentionPreviewQuery.parse(req.query).weeks));
  });

  router.put("/retention", (req, res) => {
    sendData(res, retention.choose(retentionBody.parse(req.body ?? {})));
  });

  router.post("/retention/postpone", (_req, res) => {
    sendData(res, retention.postpone());
  });

  return router;
}
