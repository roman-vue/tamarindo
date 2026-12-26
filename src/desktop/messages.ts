import type { Mood } from "../core/mood.ts";
import { DamagedTokenError } from "../server/token.ts";
import type { PanelTexts } from "./panel-contract.ts";

export interface Phrases {
  pomodoroStarted(minutes: number): string;
  pomodoroFinished: string;
  outsideSchedule(now: Date): string;
  unfocused: string;
}

export interface PanelErrors {
  failed: string;
  pomodoroActive: string;
  workActive: string;
  finishWorkFirst: string;
  notActive: string;
  invalidEnd: string;
  invalidSchedule: string;
  invalidPomodoro: string;
  invalidNote: string;
}

export interface Messages {
  openPanel: string;
  show: string;
  hide: string;
  quit: string;
  preview: string;
  moods: Record<Mood, string>;
  timeUpTitle: string;
  timeUpBody: string;
  phrases: Phrases;
  panel: PanelTexts;
  errors: PanelErrors;
  startFailed: string;
  portInUse(port: number): string;
  damagedToken(path: string): string;
  unknownError(detail: string): string;
}

const es: Messages = {
  openPanel: "Abrir panel",
  show: "Mostrar",
  hide: "Ocultar",
  quit: "Salir",
  preview: "Ver ánimo",
  moods: { calm: "Tranquilo", happy: "Feliz", tired: "Cansado", sad: "Triste" },
  timeUpTitle: "Se acabó el tiempo",
  timeUpBody: "Tu pomodoro sigue activo. Termínalo cuando quieras.",
  phrases: {
    pomodoroStarted: (minutes) =>
      `Listo. Solo esto por ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
    pomodoroFinished: "Una menos. Estira un rato.",
    outsideSchedule: (now) => `Ya son las ${formatTime(now, "es")}. ¿Cerramos?`,
    unfocused: "¿En qué andas? Empecemos con algo pequeño.",
  },
  panel: {
    settings: "Ajustes",
    back: "Volver",
    close: "Cerrar",
    save: "Guardar",
    yes: "Sí",
    no: "No",
    noteTitle: "Nota rápida",
    notePlaceholder: "Escribe y pulsa Enter",
    noteSaved: "Nota guardada",
    searchPlaceholder: "Buscar en tus notas",
    noNotes: "Aún no tienes notas.",
    noMatches: "Ninguna nota coincide.",
    archive: "Archivar",
    pomodoroTitle: "Pomodoro",
    taskPlaceholder: "Tarea",
    minutes: "min",
    start: "Empezar",
    finish: "Terminar",
    cancel: "Cancelar",
    timeLeft: "Tiempo restante",
    timeUp: "Se acabó el tiempo. Termínalo cuando quieras.",
    workdayTitle: "Jornada",
    startWork: "Empezar jornada",
    finishWork: "Terminar jornada",
    workingSince: "En jornada desde las",
    updateSince: "En actualización desde las",
    weekOvertime: "Horas extra esta semana",
    ofUpdates: "de actualización",
    askUpdate: "Estás fuera de tu horario. ¿Es una actualización?",
    welcomeTitle: "¿Quieres registrar tu jornada?",
    welcomeText:
      "Tamarindo puede contar tus horas extra según tu horario. Es opcional y puedes cambiarlo en Ajustes.",
    settingsTitle: "Ajustes",
    trackWorkday: "Registrar mi jornada",
    scheduleHelp: "Marca los días que trabajas y pon tu horario.",
    dayStart: "Entrada",
    dayEnd: "Salida",
    finishTitle: "¿A qué hora terminaste?",
    finishText: "Tamarindo se cerró con una jornada abierta. Empezó:",
    keepWorking: "Sigo trabajando",
  },
  errors: {
    failed: "No se pudo. Inténtalo de nuevo.",
    pomodoroActive: "Ya hay un pomodoro activo.",
    workActive: "Ya hay una jornada activa.",
    finishWorkFirst: "Termina la jornada activa antes de apagar el registro.",
    notActive: "Eso ya no está activo.",
    invalidEnd: "La hora debe ser después del inicio y no puede ser futura.",
    invalidSchedule: "Elige al menos un día. La salida va después de la entrada.",
    invalidPomodoro: "Escribe una tarea y de 1 a 180 minutos.",
    invalidNote: "La nota está vacía o es demasiado larga.",
  },
  startFailed: "Tamarindo no pudo arrancar",
  portInUse: (port) =>
    `El puerto ${port} está ocupado por otro programa. Ciérralo y vuelve a abrir Tamarindo.`,
  damagedToken: (path) =>
    `El archivo del token está dañado. Bórralo y vuelve a abrir Tamarindo para crear otro:\n${path}`,
  unknownError: (detail) => `El servidor local no arrancó.\n\nDetalle: ${detail}`,
};

const en: Messages = {
  openPanel: "Open panel",
  show: "Show",
  hide: "Hide",
  quit: "Quit",
  preview: "Preview mood",
  moods: { calm: "Calm", happy: "Happy", tired: "Tired", sad: "Sad" },
  timeUpTitle: "Time is up",
  timeUpBody: "Your pomodoro is still active. Finish it when you want.",
  phrases: {
    pomodoroStarted: (minutes) =>
      `Okay. Just this for ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
    pomodoroFinished: "One down. Go stretch.",
    outsideSchedule: (now) => `It's ${formatTime(now, "en")} already. Wrap up?`,
    unfocused: "What are you on? Let's start small.",
  },
  panel: {
    settings: "Settings",
    back: "Back",
    close: "Close",
    save: "Save",
    yes: "Yes",
    no: "No",
    noteTitle: "Quick note",
    notePlaceholder: "Write and press Enter",
    noteSaved: "Note saved",
    searchPlaceholder: "Search your notes",
    noNotes: "You have no notes yet.",
    noMatches: "No note matches.",
    archive: "Archive",
    pomodoroTitle: "Pomodoro",
    taskPlaceholder: "Task",
    minutes: "min",
    start: "Start",
    finish: "Finish",
    cancel: "Cancel",
    timeLeft: "Time left",
    timeUp: "Time is up. Finish it when you want.",
    workdayTitle: "Workday",
    startWork: "Start workday",
    finishWork: "Finish workday",
    workingSince: "Working since",
    updateSince: "On an update since",
    weekOvertime: "Overtime this week",
    ofUpdates: "of updates",
    askUpdate: "You are outside your schedule. Is it an update?",
    welcomeTitle: "Do you want to track your workday?",
    welcomeText:
      "Tamarindo can count your overtime from your schedule. It is optional and you can change it in Settings.",
    settingsTitle: "Settings",
    trackWorkday: "Track my workday",
    scheduleHelp: "Check the days you work and set your hours.",
    dayStart: "Start",
    dayEnd: "End",
    finishTitle: "What time did you finish?",
    finishText: "Tamarindo closed with an open workday. It started:",
    keepWorking: "I'm still working",
  },
  errors: {
    failed: "That did not work. Try again.",
    pomodoroActive: "There is already an active pomodoro.",
    workActive: "There is already an active workday.",
    finishWorkFirst: "Finish the active workday before you turn tracking off.",
    notActive: "That is not active any more.",
    invalidEnd: "The time must be after the start and not in the future.",
    invalidSchedule: "Choose at least one day. The end goes after the start.",
    invalidPomodoro: "Write a task and from 1 to 180 minutes.",
    invalidNote: "The note is empty or too long.",
  },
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

function formatTime(date: Date, language: "es" | "en"): string {
  return new Intl.DateTimeFormat(language, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: language === "es" ? "h23" : "h12",
  }).format(date);
}
