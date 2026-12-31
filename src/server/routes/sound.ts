import { Router } from "express";
import type { SoundService } from "../../core/sound.ts";
import { sendData } from "../responses.ts";
import { soundBody } from "../validation.ts";

export function createSoundRoutes(sound: SoundService): Router {
  const router = Router();

  router.get("/settings/sound", (_req, res) => {
    sendData(res, sound.isEnabled());
  });

  router.put("/settings/sound", (req, res) => {
    sendData(res, sound.choose(soundBody.parse(req.body ?? {}).enabled));
  });

  return router;
}
