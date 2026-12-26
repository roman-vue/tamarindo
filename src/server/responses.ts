import type { Response } from "express";

export function sendData(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ success: true, data });
}
