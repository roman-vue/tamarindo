import { Router } from "express";
import type { NotesService } from "../../core/notes.ts";
import { sendData } from "../responses.ts";
import { createNoteBody, idParams, listNotesQuery, updateNoteBody } from "../validation.ts";

export function createNotesRoutes(notes: NotesService): Router {
  const router = Router();

  router.get("/notes", (req, res) => {
    const { q = "", status } = listNotesQuery.parse(req.query);
    sendData(res, status === undefined ? notes.search(q) : notes.withStatus(status, q));
  });

  router.post("/notes", (req, res) => {
    sendData(res, notes.create(createNoteBody.parse(req.body ?? {})), 201);
  });

  router.patch("/notes/:id", (req, res) => {
    const { id } = idParams.parse(req.params);
    sendData(res, notes.update(id, updateNoteBody.parse(req.body ?? {})));
  });

  router.post("/notes/:id/done", (req, res) => {
    sendData(res, notes.markDone(idParams.parse(req.params).id));
  });

  router.post("/notes/:id/undone", (req, res) => {
    sendData(res, notes.markPending(idParams.parse(req.params).id));
  });

  router.post("/notes/:id/archive", (req, res) => {
    sendData(res, notes.archive(idParams.parse(req.params).id));
  });

  router.post("/notes/:id/restore", (req, res) => {
    sendData(res, notes.restore(idParams.parse(req.params).id));
  });

  return router;
}
