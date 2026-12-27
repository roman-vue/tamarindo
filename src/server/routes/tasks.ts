import { Router } from "express";
import type { TasksService } from "../../core/tasks.ts";
import { sendData } from "../responses.ts";
import { idParams, listTasksQuery, taskBody } from "../validation.ts";

/** Only for the user: an AI can only add a task when it starts a pomodoro. */
export function createTasksRoutes(tasks: TasksService): Router {
  const router = Router();

  router.get("/tasks", (req, res) => {
    sendData(res, tasks.list(listTasksQuery.parse(req.query).status ?? "pending"));
  });

  router.post("/tasks", (req, res) => {
    sendData(res, tasks.add(taskBody.parse(req.body ?? {}).content), 201);
  });

  router.patch("/tasks/:id", (req, res) => {
    const { id } = idParams.parse(req.params);
    sendData(res, tasks.edit(id, taskBody.parse(req.body ?? {}).content));
  });

  router.delete("/tasks/:id", (req, res) => {
    tasks.remove(idParams.parse(req.params).id);
    sendData(res, null);
  });

  router.post("/tasks/:id/done", (req, res) => {
    sendData(res, tasks.markDone(idParams.parse(req.params).id));
  });

  router.post("/tasks/:id/undone", (req, res) => {
    sendData(res, tasks.markPending(idParams.parse(req.params).id));
  });

  return router;
}
