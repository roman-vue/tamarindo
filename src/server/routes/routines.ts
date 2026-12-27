import { Router } from "express";
import type { RoutinesService } from "../../core/routines.ts";
import { sendData } from "../responses.ts";
import { idParams, routineBody } from "../validation.ts";

export function createRoutinesRoutes(routines: RoutinesService): Router {
  const router = Router();

  router.get("/routines", (_req, res) => {
    sendData(res, routines.list());
  });

  router.post("/routines", (req, res) => {
    sendData(res, routines.create(routineBody.parse(req.body ?? {})), 201);
  });

  router.put("/routines/:id", (req, res) => {
    const { id } = idParams.parse(req.params);
    sendData(res, routines.update(id, routineBody.parse(req.body ?? {})));
  });

  router.delete("/routines/:id", (req, res) => {
    routines.remove(idParams.parse(req.params).id);
    sendData(res, null);
  });

  return router;
}
