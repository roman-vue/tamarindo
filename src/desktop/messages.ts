import type { Mood } from "../core/mood.ts";
import { DamagedTokenError } from "../server/token.ts";

export interface Messages {
  show: string;
  hide: string;
  quit: string;
  preview: string;
  moods: Record<Mood, string>;
  startFailed: string;
  portInUse(port: number): string;
  damagedToken(path: string): string;
  unknownError(detail: string): string;
}

const es: Messages = {
  show: "Mostrar",
  hide: "Ocultar",
  quit: "Salir",
  preview: "Ver ánimo",
  moods: { calm: "Tranquilo", happy: "Feliz", tired: "Cansado", sad: "Triste" },
  startFailed: "Tamarindo no pudo arrancar",
  portInUse: (port) =>
    `El puerto ${port} está ocupado por otro programa. Ciérralo y vuelve a abrir Tamarindo.`,
  damagedToken: (path) =>
    `El archivo del token está dañado. Bórralo y vuelve a abrir Tamarindo para crear otro:\n${path}`,
  unknownError: (detail) => `El servidor local no arrancó.\n\nDetalle: ${detail}`,
};

const en: Messages = {
  show: "Show",
  hide: "Hide",
  quit: "Quit",
  preview: "Preview mood",
  moods: { calm: "Calm", happy: "Happy", tired: "Tired", sad: "Sad" },
  startFailed: "Tamarindo could not start",
  portInUse: (port) =>
    `Port ${port} is in use by another program. Close it and open Tamarindo again.`,
  damagedToken: (path) =>
    `The token file is damaged. Delete it and open Tamarindo again to create a new one:\n${path}`,
  unknownError: (detail) => `The local server did not start.\n\nDetail: ${detail}`,
};

export function messagesFor(locale: string): Messages {
  return /^es\b/i.test(locale) ? es : en;
}

export function describeStartError(error: unknown, port: number, messages: Messages): string {
  if ((error as { code?: unknown } | null)?.code === "EADDRINUSE") return messages.portInUse(port);
  if (error instanceof DamagedTokenError) return messages.damagedToken(error.path);
  return messages.unknownError(error instanceof Error ? error.message : String(error));
}
