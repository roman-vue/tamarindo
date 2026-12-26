import { Router } from "express";
import type { NotesService } from "../../core/notes.ts";
import { sendData } from "../responses.ts";
import { createNoteBody, idParams, listNotesQuery, updateNoteBody } from "../validation.ts";

export function createNotesRoutes(notes: NotesService): Router {
  const router = Router();

  router.get("/notes", (req, res) => {
    const { q } = listNotesQuery.parse(req.query);
    sendData(res, q === undefined ? notes.list() : notes.search(q));
  });

  router.post("/notes", (req, res) => {
    sendData(res, notes.create(createNoteBody.parse(req.body ?? {})), 201);
  });

  router.patch("/notes/:id", (req, res) => {
    const { id } = idParams.parse(req.params);
    sendData(res, notes.update(id, updateNoteBody.parse(req.body ?? {})));
  });

  router.post("/notes/:id/archive", (req, res) => {
    sendData(res, notes.archive(idParams.parse(req.params).id));
  });

  return router;
}
