import { Router } from "express";
import type { LanguageService } from "../../core/language.ts";
import { sendData } from "../responses.ts";
import { languageBody } from "../validation.ts";

export function createLanguageRoutes(language: LanguageService): Router {
  const router = Router();

  router.get("/settings/language", (_req, res) => {
    sendData(res, language.current());
  });

  router.put("/settings/language", (req, res) => {
    sendData(res, language.choose(languageBody.parse(req.body ?? {}).language));
  });

  return router;
}
