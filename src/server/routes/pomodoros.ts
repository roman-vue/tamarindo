import { Router } from "express";
import type { PomodorosService } from "../../core/pomodoros.ts";
import { sendData } from "../responses.ts";
import { startPomodoroBody } from "../validation.ts";

export function createPomodorosRoutes(pomodoros: PomodorosService): Router {
  const router = Router();

  router.post("/pomodoros", (req, res) => {
    sendData(res, pomodoros.start(startPomodoroBody.parse(req.body ?? {})), 201);
  });

  router.post("/pomodoros/current/finish", (_req, res) => {
    sendData(res, pomodoros.finish());
  });

  router.post("/pomodoros/current/cancel", (_req, res) => {
    sendData(res, pomodoros.cancel());
  });

  return router;
}
