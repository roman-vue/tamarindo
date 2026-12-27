import { Router } from "express";
import type { PomodorosService } from "../../core/pomodoros.ts";
import { sendData } from "../responses.ts";
import { seenStepBody, startPomodoroBody } from "../validation.ts";

export function createPomodorosRoutes(pomodoros: PomodorosService): Router {
  const router = Router();

  router.post("/pomodoros", (req, res) => {
    sendData(res, pomodoros.start(startPomodoroBody.parse(req.body ?? {})), 201);
  });

  router.get("/pomodoros/last-routine", (_req, res) => {
    sendData(res, pomodoros.lastRoutineName());
  });

  router.post("/pomodoros/current/finish", (_req, res) => {
    sendData(res, pomodoros.finish());
  });

  router.post("/pomodoros/current/cancel", (_req, res) => {
    sendData(res, pomodoros.cancel());
  });

  router.post("/pomodoros/current/next", (req, res) => {
    sendData(res, pomodoros.next(seenStepBody.parse(req.body ?? {})));
  });

  router.post("/pomodoros/current/skip-break", (req, res) => {
    sendData(res, pomodoros.skipBreak(seenStepBody.parse(req.body ?? {})));
  });

  return router;
}
