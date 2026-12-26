import { Router } from "express";
import type { WorkdayService, WorkdayStatus } from "../../core/workday.ts";
import { sendData } from "../responses.ts";
import { finishWorkBody, overtimeQuery, scheduleBody, startWorkBody } from "../validation.ts";

export function createWorkdayRoutes(workday: WorkdayService): Router {
  const router = Router();

  router.post("/workday/start", (req, res) => {
    sendData(res, workday.start(startWorkBody.parse(req.body ?? {})), 201);
  });

  router.post("/workday/finish", (req, res) => {
    sendData(res, workday.finish(finishWorkBody.parse(req.body ?? {})));
  });

  router.get("/schedule", (_req, res) => {
    sendData(res, workday.status().schedule);
  });

  router.put("/schedule", (req, res) => {
    const { schedule } = scheduleBody.parse(req.body ?? {});
    sendData(res, workday.setSchedule(schedule).schedule);
  });

  router.get("/settings", (_req, res) => {
    sendData(res, toSettings(workday.status()));
  });

  router.post("/settings/workday/enable", (req, res) => {
    const { schedule } = scheduleBody.parse(req.body ?? {});
    sendData(res, toSettings(workday.enable(schedule)));
  });

  router.post("/settings/workday/disable", (_req, res) => {
    sendData(res, toSettings(workday.disable()));
  });

  router.get("/overtime", (req, res) => {
    sendData(res, workday.overtimeReport(overtimeQuery.parse(req.query)));
  });

  return router;
}

function toSettings({ enabled }: WorkdayStatus) {
  return { workday: { enabled } };
}
