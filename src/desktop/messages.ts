import type { Mood } from "../core/mood.ts";
import { BackupError } from "../db/backup.ts";
import { DamagedTokenError } from "../server/token.ts";
import type { PanelTexts } from "./panel-contract.ts";
import type { AlarmKind } from "./pomodoro-alarm.ts";

export interface Phrases {
  pomodoroStarted(minutes: number): string;
  pomodoroFinished: string;
  breakStarted(minutes: number): string;
  routineFinished: string;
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
  invalidRoutine: string;
  routineExists: string;
  routineMissing: string;
  stepChanged: string;
  noteArchived: string;
}

export interface Messages {
  openPanel: string;
  show: string;
  hide: string;
  size: string;
  quit: string;
  preview: string;
  moods: Record<Mood, string>;
  /** The notification when the time of something ends. */
  alarms: Record<AlarmKind, { title: string; body: string }>;
  phrases: Phrases;
  panel: PanelTexts;
  errors: PanelErrors;
  startFailed: string;
  portInUse(port: number): string;
  damagedToken(path: string): string;
  backupFailed(folder: string): string;
  unknownError(detail: string): string;
}

const es: Messages = {
  openPanel: "Abrir panel",
  show: "Mostrar",
  hide: "Ocultar",
  size: "Tamaño",
  quit: "Salir",
  preview: "Ver ánimo",
  moods: { calm: "Tranquilo", happy: "Feliz", tired: "Cansado", sad: "Triste" },
  alarms: {
    pomodoro: {
      title: "Se acabó el tiempo",
      body: "Tu pomodoro sigue activo. Termínalo cuando quieras.",
    },
    focus: { title: "Terminó el foco", body: "Abre el panel para seguir con la rutina." },
    break: { title: "Terminó el descanso", body: "Abre el panel para empezar la próxima ronda." },
    routine: { title: "Rutina completa", body: "Ese fue el último paso." },
  },
  phrases: {
    pomodoroStarted: (minutes) =>
      `Listo. Solo esto por ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
    pomodoroFinished: "Una menos. Estira un rato.",
    breakStarted: (minutes) =>
      `Descansa ${minutes} ${minutes === 1 ? "minuto" : "minutos"}. Yo te aviso.`,
    routineFinished: "Rutina completa. Eso era todo.",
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
    noNotes: "No tienes notas pendientes.",
    noMatches: "Ninguna nota coincide.",
    archive: "Archivar",
    allNotes: "Ver todas",
    notesTitle: "Notas",
    pending: "Pendientes",
    doneNotes: "Hechas",
    archived: "Archivadas",
    emptyList: "No hay notas aquí.",
    done: "Hecha",
    edit: "Editar",
    restore: "Restaurar",
    pomodoroTitle: "Pomodoro",
    taskPlaceholder: "Tarea",
    minutes: "min",
    start: "Empezar",
    finish: "Terminar",
    cancel: "Cancelar",
    timeLeft: "Tiempo restante",
    timeUp: "Se acabó el tiempo. Termínalo cuando quieras.",
    freePomodoro: "Libre",
    stepFocus: "Foco",
    stepShortBreak: "Descanso corto",
    stepLongBreak: "Descanso largo",
    roundOf: "ronda {round} de {rounds}",
    comesNext: "Sigue: ronda {round}",
    focusOver: "Se acabó el tiempo.",
    breakOver: "Se acabó el descanso.",
    startBreak: "Empezar descanso",
    startRound: "Empezar ronda {round}",
    skipBreak: "Saltar descanso",
    routineComplete: "Rutina completa.",
    endRoutine: "Listo",
    routinesTitle: "Rutinas",
    newRoutine: "Nueva rutina",
    editRoutine: "Editar rutina",
    noRoutines: "No tienes rutinas. Puedes usar Libre o crear una.",
    delete: "Borrar",
    confirmDelete: "¿Borrar?",
    routineName: "Nombre",
    focusMinutes: "Foco (min)",
    shortBreakMinutes: "Descanso corto (min)",
    longBreakMinutes: "Descanso largo (min)",
    rounds: "Rondas",
    zeroIsNoBreak: "0 minutos es sin descanso.",
    noBreaks: "sin descanso",
    breaksOf: "descansos {short} y {long}",
    workdayTitle: "Jornada",
    startWork: "Empezar jornada",
    finishWork: "Terminar jornada",
    workingSince: "En jornada desde las",
    updateSince: "En actualización desde las",
    weekOvertime: "Horas extra esta semana",
    ofUpdates: "de actualización",
    allOfUpdates: "todo de actualización",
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
    pomodoroActive: "Ya hay un pomodoro o una rutina en curso.",
    workActive: "Ya hay una jornada activa.",
    finishWorkFirst: "Termina la jornada activa antes de apagar el registro.",
    notActive: "Eso ya no está activo.",
    invalidEnd: "La hora debe ser después del inicio y no puede ser futura.",
    invalidSchedule: "Elige al menos un día. La salida va después de la entrada.",
    invalidPomodoro: "Escribe una tarea y de 1 a 180 minutos.",
    invalidNote: "La nota está vacía o es demasiado larga.",
    invalidRoutine:
      "Pon un nombre, foco de 1 a 180 min, descansos de 0 a 60 y de 1 a 12 rondas.",
    routineExists: "Ese nombre ya está en uso.",
    routineMissing: "Esa rutina ya no existe.",
    stepChanged: "La rutina ya cambió de paso.",
    noteArchived: "Esa nota está archivada. Restáurala primero.",
  },
  startFailed: "Tamarindo no pudo arrancar",
  portInUse: (port) =>
    `El puerto ${port} está ocupado por otro programa. Ciérralo y vuelve a abrir Tamarindo.`,
  damagedToken: (path) =>
    `El archivo del token está dañado. Bórralo y vuelve a abrir Tamarindo para crear otro:\n${path}`,
  backupFailed: (folder) =>
    `Esta versión debe actualizar tus datos, pero no pudo guardar antes una copia. No se cambió nada. Revisa el espacio y los permisos de esta carpeta, y vuelve a abrir Tamarindo:\n${folder}`,
  unknownError: (detail) => `El servidor local no arrancó.\n\nDetalle: ${detail}`,
};

const en: Messages = {
  openPanel: "Open panel",
  show: "Show",
  hide: "Hide",
  size: "Size",
  quit: "Quit",
  preview: "Preview mood",
  moods: { calm: "Calm", happy: "Happy", tired: "Tired", sad: "Sad" },
  alarms: {
    pomodoro: {
      title: "Time is up",
      body: "Your pomodoro is still active. Finish it when you want.",
    },
    focus: { title: "Focus is over", body: "Open the panel to go on with the routine." },
    break: { title: "The break is over", body: "Open the panel to start the next round." },
    routine: { title: "Routine complete", body: "That was the last step." },
  },
  phrases: {
    pomodoroStarted: (minutes) =>
      `Okay. Just this for ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
    pomodoroFinished: "One down. Go stretch.",
    breakStarted: (minutes) =>
      `Rest for ${minutes} ${minutes === 1 ? "minute" : "minutes"}. I'll let you know.`,
    routineFinished: "Routine complete. That was all.",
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
    noNotes: "You have no pending notes.",
    noMatches: "No note matches.",
    archive: "Archive",
    allNotes: "See all",
    notesTitle: "Notes",
    pending: "Pending",
    doneNotes: "Done",
    archived: "Archived",
    emptyList: "There are no notes here.",
    done: "Done",
    edit: "Edit",
    restore: "Restore",
    pomodoroTitle: "Pomodoro",
    taskPlaceholder: "Task",
    minutes: "min",
    start: "Start",
    finish: "Finish",
    cancel: "Cancel",
    timeLeft: "Time left",
    timeUp: "Time is up. Finish it when you want.",
    freePomodoro: "Free",
    stepFocus: "Focus",
    stepShortBreak: "Short break",
    stepLongBreak: "Long break",
    roundOf: "round {round} of {rounds}",
    comesNext: "Next: round {round}",
    focusOver: "Time is up.",
    breakOver: "The break is over.",
    startBreak: "Start break",
    startRound: "Start round {round}",
    skipBreak: "Skip break",
    routineComplete: "Routine complete.",
    endRoutine: "Done",
    routinesTitle: "Routines",
    newRoutine: "New routine",
    editRoutine: "Edit routine",
    noRoutines: "You have no routines. Use Free or create one.",
    delete: "Delete",
    confirmDelete: "Delete?",
    routineName: "Name",
    focusMinutes: "Focus (min)",
    shortBreakMinutes: "Short break (min)",
    longBreakMinutes: "Long break (min)",
    rounds: "Rounds",
    zeroIsNoBreak: "0 minutes means no break.",
    noBreaks: "no breaks",
    breaksOf: "breaks {short} and {long}",
    workdayTitle: "Workday",
    startWork: "Start workday",
    finishWork: "Finish workday",
    workingSince: "Working since",
    updateSince: "On an update since",
    weekOvertime: "Overtime this week",
    ofUpdates: "of updates",
    allOfUpdates: "all from updates",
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
    pomodoroActive: "There is already a pomodoro or a routine in progress.",
    workActive: "There is already an active workday.",
    finishWorkFirst: "Finish the active workday before you turn tracking off.",
    notActive: "That is not active any more.",
    invalidEnd: "The time must be after the start and not in the future.",
    invalidSchedule: "Choose at least one day. The end goes after the start.",
    invalidPomodoro: "Write a task and from 1 to 180 minutes.",
    invalidNote: "The note is empty or too long.",
    invalidRoutine:
      "Write a name, focus from 1 to 180 min, breaks from 0 to 60 and 1 to 12 rounds.",
    routineExists: "That name is already in use.",
    routineMissing: "That routine does not exist any more.",
    stepChanged: "The routine is already in another step.",
    noteArchived: "That note is archived. Restore it first.",
  },
  startFailed: "Tamarindo could not start",
  portInUse: (port) =>
    `Port ${port} is in use by another program. Close it and open Tamarindo again.`,
  damagedToken: (path) =>
    `The token file is damaged. Delete it and open Tamarindo again to create a new one:\n${path}`,
  backupFailed: (folder) =>
    `This version must upgrade your data, but it could not save a copy first. Nothing was changed. Check the space and the permissions of this folder, and open Tamarindo again:\n${folder}`,
  unknownError: (detail) => `The local server did not start.\n\nDetail: ${detail}`,
};

export function messagesFor(locale: string): Messages {
  return /^es\b/i.test(locale) ? es : en;
}

export function describeStartError(error: unknown, port: number, messages: Messages): string {
  if ((error as { code?: unknown } | null)?.code === "EADDRINUSE") return messages.portInUse(port);
  if (error instanceof DamagedTokenError) return messages.damagedToken(error.path);
  if (error instanceof BackupError) return messages.backupFailed(error.folder);
  return messages.unknownError(error instanceof Error ? error.message : String(error));
}

function formatTime(date: Date, language: "es" | "en"): string {
  return new Intl.DateTimeFormat(language, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: language === "es" ? "h23" : "h12",
  }).format(date);
}
