import type { CsvFormat } from "../core/history-csv.ts";
import { languageOf } from "../core/language.ts";
import { BackupError } from "../db/backup.ts";
import { DamagedTokenError } from "../server/token.ts";
import type { Look, OneTime } from "./look.ts";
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
  invalidTask: string;
  taskMissing: string;
  invalidNote: string;
  invalidRoutine: string;
  routineExists: string;
  routineMissing: string;
  stepChanged: string;
  noteArchived: string;
  invalidSession: string;
  sessionMissing: string;
  sessionExpired: string;
  /** Has {time}. */
  sessionOverlap: string;
  invalidDates: string;
  retentionChanged: string;
  aiNotReady: string;
  aiChanged: string;
  aiConnectFailed: string;
  aiReplaceFailed: string;
  aiDisconnectFailed: string;
}

export interface Messages {
  openPanel: string;
  show: string;
  hide: string;
  size: string;
  quit: string;
  preview: string;
  looks: Record<Look | OneTime, string>;
  /** The notification when the time of something ends. */
  alarms: Record<AlarmKind, { title: string; body: string }>;
  phrases: Phrases;
  panel: PanelTexts;
  errors: PanelErrors;
  csv: CsvFormat;
  fileExists: { message(name: string): string; replace: string; cancel: string };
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
  preview: "Ver animación",
  looks: {
    tired: "Cansado",
    focus: "Concentrado",
    break: "Descanso",
    happy: "Feliz",
    sad: "Triste",
    calm: "Tranquilo",
    greet: "Saludo",
    celebrate: "Celebra",
  },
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
    noteTitle: "Nota",
    notePlaceholder: "Algo para recordar",
    noteSaved: "Nota guardada",
    searchPlaceholder: "Buscar en tus notas",
    noMatches: "Ninguna nota coincide.",
    archive: "Archivar",
    allNotes: "Ver notas",
    notesTitle: "Notas",
    pending: "Pendientes",
    doneNotes: "Hechas",
    archived: "Archivadas",
    emptyList: "No hay notas aquí.",
    seeMore: "Ver más ({shown} de {total})",
    done: "Hecha",
    edit: "Editar",
    restore: "Restaurar",
    notDone: "Pendiente",
    pomodoroTitle: "Pomodoro",
    otherPomodoro: "Otra",
    editRoutines: "Editar rutinas",
    tasksTitle: "Tareas",
    allTasks: "Ver todas",
    noTasks: "No hay tareas aquí.",
    taskPlaceholder: "¿En qué estás trabajando?",
    add: "Agregar",
    taskCreated: "Creada",
    taskDone: "Hecha",
    taskOne: "tarea hecha",
    taskMany: "tareas hechas",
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
    roundOf: "{round} de {rounds}",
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
    noRoutines: "No tienes rutinas. Crea una.",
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
    startShort: "Empezar",
    workingSince: "Jornada desde las",
    updateSince: "Actualización desde las",
    weekOvertime: "Extra esta semana",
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
    historyTitle: "Historial",
    previousWeek: "Semana anterior con datos",
    nextWeek: "Semana siguiente",
    noHistory: "No hay nada guardado en esta semana.",
    pomodoroOne: "pomodoro",
    pomodoroMany: "pomodoros",
    ofFocus: "de foco",
    workedTime: "Jornada",
    normalOvertime: "Extra normal",
    updateOvertime: "Extra de actualización",
    updateSession: "Actualización",
    edited: "editada",
    now: "ahora",
    correct: "Corregir",
    correctTitle: "Corregir jornada",
    sessionStart: "Inicio",
    sessionEnd: "Fin",
    exportCsv: "Exportar CSV",
    thisWeek: "Esta semana",
    lastWeek: "Semana pasada",
    betweenDates: "Entre fechas",
    fromDate: "Desde",
    toDate: "Hasta",
    timeZone: "Zona horaria:",
    chooseFile: "Elegir dónde guardar",
    exported: "CSV guardado.",
    nothingToExport: "No hay nada terminado en esas fechas.",
    language: "Idioma",
    automatic: "Automático",
    githubInvite: "¿Encontraste un error o quieres aportar? Te espero en GitHub",
    keepHistory: "Conservar historial",
    weeks: "semanas",
    forever: "Para siempre",
    saved: "Guardado.",
    aboutCopies:
      "Las copias de la base pueden tener datos ya borrados aquí. No se limpian solas: quedan las 3 últimas. Puedes borrarlas en:",
    retentionTitle: "¿Borrar el historial antiguo?",
    retentionText: "Se borrará lo terminado o cancelado antes del",
    sessionsCount: "Jornadas",
    pomodorosCount: "Pomodoros",
    ofCancelled: "cancelados",
    tasksCount: "Tareas hechas",
    retentionKeeps:
      "El CSV no incluye los cancelados. Tus notas, rutinas y tareas pendientes no se tocan. Después se borrará solo, cada semana. Puedes cambiarlo en Ajustes.",
    exportFirst: "Exportar antes",
    confirmRetention: "Sí, borrar",
    notNow: "Ahora no",
    historyDeleted: "Historial antiguo borrado.",
    aiTitle: "Conectar IA",
    aiExplain:
      "La IA puede crear y buscar notas, usar el pomodoro y ver tu resumen. No puede editar ni archivar notas, ni cambiar tu jornada. Una IA en la nube recibe las notas y tareas que lee.",
    aiChecking: "Revisando…",
    aiNotInstalled: "no encontrado",
    aiNotConnected: "sin conectar",
    aiFound: "ya hay una conexión",
    aiWorking: "conectado",
    aiOther: "ya hay una conexión, pero no funciona con este Tamarindo",
    aiUnknown: "no pude revisarlo",
    aiConnect: "Conectar",
    aiReplace: "Reemplazar",
    aiDisconnect: "Desconectar",
    aiTest: "Probar conexión",
    aiSteps: "Ver pasos",
    aiConnectTitle: "¿Conectar {client}?",
    aiReplaceTitle: "¿Reemplazar la conexión?",
    aiDisconnectTitle: "¿Desconectar {client}?",
    aiAlreadyThere: "Ya existe \"{name}\" en {client}.",
    aiWillRun: "Se ejecutará:",
    aiTokenFile: "El token se lee de este archivo:",
    aiConnected: "Listo. Reinicia las sesiones abiertas de {client}.",
    aiDisconnected: "{client} ya no usa Tamarindo.",
    aiLastUsed: "Último uso por una IA:",
    today: "hoy",
    never: "nunca",
    aiChangeToken: "Cambiar token",
    aiChangeTitle: "¿Cambiar el token?",
    aiChangeText:
      "Todas las IA pierden el acceso ahora mismo. Después tendrás que conectarlas otra vez.",
    aiTokenChanged: "Token cambiado. Ninguna IA tiene acceso hasta que la conectes otra vez.",
    aiTestConnected: "Funciona: {client} se conectó. Tamarindo le ofrece {tools} herramientas.",
    aiTestFailed: "Tamarindo responde, pero {client} no pudo conectarse. Conéctalo otra vez.",
    aiTestMissing: "Tamarindo responde, pero {client} no tiene esta conexión.",
    aiTestUnchecked:
      "Tamarindo responde con {tools} herramientas. {client} no se puede comprobar desde aquí.",
    aiTestNoAnswer: "Tamarindo no respondió a la prueba.",
    aiStepsTitle: "Pasos para",
    aiStepsExisting: "Ya hay una conexión con ese nombre. Quítala antes de seguir estos pasos.",
    aiStepRemoveOld: "Si ya hay una conexión con ese nombre, quítala:",
    aiStepRemoveOldWindows: "En PowerShell, si ya hay una conexión con ese nombre, quítala:",
    aiStepAddWindows: "En PowerShell, crea la conexión y reinicia las sesiones abiertas:",
    aiStepAdd: "Crea la conexión y reinicia las sesiones abiertas:",
    aiStepAddFromHome: "Ejecuta esto en tu carpeta personal, no en la de un proyecto:",
    aiStepOpenCodeFile:
      "Agrega esto a ~/.config/opencode/opencode.json. Si ya tiene \"mcp\", pon dentro solo la conexión:",
    aiStepDeleteEntry: "Para desconectarla después, borra esa conexión de ~/.config/opencode.",
    aiStepCodexFile: "Agrega esto a ~/.codex/config.toml (probado con Codex 0.180):",
    aiStepRemove: "Para desconectarla después:",
    copy: "Copiar",
    copied: "Copiado.",
  },
  errors: {
    failed: "No se pudo. Inténtalo de nuevo.",
    pomodoroActive: "Ya hay un pomodoro o una rutina en curso.",
    workActive: "Ya hay una jornada activa.",
    finishWorkFirst: "Termina la jornada activa antes de apagar el registro.",
    notActive: "Eso ya no está activo.",
    invalidEnd: "La hora debe ser después del inicio y no puede ser futura.",
    invalidSchedule: "Elige al menos un día. La salida va después de la entrada.",
    invalidPomodoro: "Pon de 1 a 180 minutos.",
    invalidTask: "La tarea está vacía o es demasiado larga.",
    taskMissing: "Esa tarea ya no existe.",
    invalidNote: "La nota está vacía o es demasiado larga.",
    invalidRoutine:
      "Pon un nombre, foco de 1 a 180 min, descansos de 0 a 60 y de 1 a 12 rondas.",
    routineExists: "Ese nombre ya está en uso.",
    routineMissing: "Esa rutina ya no existe.",
    stepChanged: "La rutina ya cambió de paso.",
    noteArchived: "Esa nota está archivada. Restáurala primero.",
    invalidSession: "El fin va después del inicio y no puede ser futuro.",
    sessionMissing: "Esa jornada ya no existe.",
    sessionExpired: "Esa fecha es más antigua que el historial que conservas.",
    sessionOverlap: "Se cruza con otra jornada: {time}.",
    invalidDates: "Elige dos fechas. La primera va antes.",
    retentionChanged: "El historial cambió. Revisa los datos otra vez.",
    aiNotReady: "No pude revisar ese programa. Usa los pasos para copiar.",
    aiChanged: "La conexión cambió mientras tanto. Revísala otra vez.",
    aiConnectFailed: "El programa no aceptó el cambio. Todo sigue igual.",
    aiReplaceFailed:
      "La conexión anterior ya se quitó, pero la nueva no se pudo crear. Pulsa Conectar para intentarlo otra vez.",
    aiDisconnectFailed: "El programa no quitó la conexión.",
  },
  csv: {
    separator: ";",
    headers: {
      date: "Fecha",
      type: "Tipo",
      detail: "Detalle",
      start: "Inicio",
      end: "Fin",
      minutes: "Minutos",
      normalOvertime: "Extra normal (min)",
      updateOvertime: "Extra actualización (min)",
      edited: "Editada",
      timeZone: "Zona horaria",
      createdIn: "Creada en",
      doneIn: "Hecha en",
    },
    pomodoro: "Pomodoro",
    task: "Tarea",
    free: "Libre",
    session: "Jornada",
    update: "Actualización",
    yes: "Sí",
    no: "No",
  },
  fileExists: {
    message: (name) => `Ya existe ${name}. ¿Reemplazarlo?`,
    replace: "Reemplazar",
    cancel: "Cancelar",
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
  preview: "Preview animation",
  looks: {
    tired: "Tired",
    focus: "Focused",
    break: "On a break",
    happy: "Happy",
    sad: "Sad",
    calm: "Calm",
    greet: "Greeting",
    celebrate: "Celebration",
  },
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
    noteTitle: "Note",
    notePlaceholder: "Something to remember",
    noteSaved: "Note saved",
    searchPlaceholder: "Search your notes",
    noMatches: "No note matches.",
    archive: "Archive",
    allNotes: "See notes",
    notesTitle: "Notes",
    pending: "Pending",
    doneNotes: "Done",
    archived: "Archived",
    emptyList: "There are no notes here.",
    seeMore: "See more ({shown} of {total})",
    done: "Done",
    edit: "Edit",
    restore: "Restore",
    notDone: "Pending",
    pomodoroTitle: "Pomodoro",
    otherPomodoro: "Other",
    editRoutines: "Edit routines",
    tasksTitle: "Tasks",
    allTasks: "See all",
    noTasks: "There are no tasks here.",
    taskPlaceholder: "What are you working on?",
    add: "Add",
    taskCreated: "Created",
    taskDone: "Done",
    taskOne: "task done",
    taskMany: "tasks done",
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
    roundOf: "{round} of {rounds}",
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
    noRoutines: "You have no routines. Create one.",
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
    startShort: "Start",
    workingSince: "Workday since",
    updateSince: "Update since",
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
    historyTitle: "History",
    previousWeek: "Previous week with data",
    nextWeek: "Next week",
    noHistory: "There is nothing saved in this week.",
    pomodoroOne: "pomodoro",
    pomodoroMany: "pomodoros",
    ofFocus: "of focus",
    workedTime: "Workday",
    normalOvertime: "Normal overtime",
    updateOvertime: "Update overtime",
    updateSession: "Update",
    edited: "edited",
    now: "now",
    correct: "Correct",
    correctTitle: "Correct workday",
    sessionStart: "Start",
    sessionEnd: "End",
    exportCsv: "Export CSV",
    thisWeek: "This week",
    lastWeek: "Last week",
    betweenDates: "Between dates",
    fromDate: "From",
    toDate: "To",
    timeZone: "Time zone:",
    chooseFile: "Choose where to save",
    exported: "CSV saved.",
    nothingToExport: "There is nothing finished on those dates.",
    language: "Language",
    automatic: "Automatic",
    githubInvite: "Found a bug or want to contribute? Find me on GitHub",
    keepHistory: "Keep history",
    weeks: "weeks",
    forever: "Forever",
    saved: "Saved.",
    aboutCopies:
      "The copies of the database may have data that was deleted here. They are not cleaned: the last 3 stay. You can delete them in:",
    retentionTitle: "Delete the old history?",
    retentionText: "This deletes what was finished or cancelled before",
    sessionsCount: "Workdays",
    pomodorosCount: "Pomodoros",
    ofCancelled: "cancelled",
    tasksCount: "Done tasks",
    retentionKeeps:
      "The CSV leaves out the cancelled ones. Your notes, routines and pending tasks are not touched. Later it deletes by itself, every week. You can change it in Settings.",
    exportFirst: "Export first",
    confirmRetention: "Yes, delete",
    notNow: "Not now",
    historyDeleted: "Old history deleted.",
    aiTitle: "Connect an AI",
    aiExplain:
      "The AI can create and search notes, use the pomodoro and see your summary. It cannot edit or archive notes, or change your workday. A cloud AI receives the notes and tasks that it reads.",
    aiChecking: "Checking…",
    aiNotInstalled: "not found",
    aiNotConnected: "not connected",
    aiFound: "there is already a connection",
    aiWorking: "connected",
    aiOther: "there is a connection, but it does not work with this Tamarindo",
    aiUnknown: "could not check it",
    aiConnect: "Connect",
    aiReplace: "Replace",
    aiDisconnect: "Disconnect",
    aiTest: "Test connection",
    aiSteps: "See steps",
    aiConnectTitle: "Connect {client}?",
    aiReplaceTitle: "Replace the connection?",
    aiDisconnectTitle: "Disconnect {client}?",
    aiAlreadyThere: "\"{name}\" already exists in {client}.",
    aiWillRun: "This will run:",
    aiTokenFile: "The token is read from this file:",
    aiConnected: "Done. Restart the open sessions of {client}.",
    aiDisconnected: "{client} does not use Tamarindo any more.",
    aiLastUsed: "Last used by an AI:",
    today: "today",
    never: "never",
    aiChangeToken: "Change token",
    aiChangeTitle: "Change the token?",
    aiChangeText: "Every AI loses access right now. You will have to connect them again.",
    aiTokenChanged: "Token changed. No AI has access until you connect it again.",
    aiTestConnected: "It works: {client} connected. Tamarindo offers it {tools} tools.",
    aiTestFailed: "Tamarindo answers, but {client} could not connect. Connect it again.",
    aiTestMissing: "Tamarindo answers, but {client} does not have this connection.",
    aiTestUnchecked: "Tamarindo answers with {tools} tools. {client} cannot be checked from here.",
    aiTestNoAnswer: "Tamarindo did not answer the test.",
    aiStepsTitle: "Steps for",
    aiStepsExisting: "There is already a connection with that name. Remove it before you follow these steps.",
    aiStepRemoveOld: "If there is already a connection with that name, remove it:",
    aiStepRemoveOldWindows: "In PowerShell, if there is already a connection with that name, remove it:",
    aiStepAddWindows: "In PowerShell, create the connection and restart the open sessions:",
    aiStepAdd: "Create the connection and restart the open sessions:",
    aiStepAddFromHome: "Run this in your home folder, not in the one of a project:",
    aiStepOpenCodeFile:
      "Add this to ~/.config/opencode/opencode.json. If it already has \"mcp\", put only the connection inside:",
    aiStepDeleteEntry: "To disconnect it later, delete that connection from ~/.config/opencode.",
    aiStepCodexFile: "Add this to ~/.codex/config.toml (tested with Codex 0.180):",
    aiStepRemove: "To disconnect it later:",
    copy: "Copy",
    copied: "Copied.",
  },
  errors: {
    failed: "That did not work. Try again.",
    pomodoroActive: "There is already a pomodoro or a routine in progress.",
    workActive: "There is already an active workday.",
    finishWorkFirst: "Finish the active workday before you turn tracking off.",
    notActive: "That is not active any more.",
    invalidEnd: "The time must be after the start and not in the future.",
    invalidSchedule: "Choose at least one day. The end goes after the start.",
    invalidPomodoro: "Write from 1 to 180 minutes.",
    invalidTask: "The task is empty or too long.",
    taskMissing: "That task does not exist any more.",
    invalidNote: "The note is empty or too long.",
    invalidRoutine:
      "Write a name, focus from 1 to 180 min, breaks from 0 to 60 and 1 to 12 rounds.",
    routineExists: "That name is already in use.",
    routineMissing: "That routine does not exist any more.",
    stepChanged: "The routine is already in another step.",
    noteArchived: "That note is archived. Restore it first.",
    invalidSession: "The end goes after the start and cannot be in the future.",
    sessionMissing: "That workday does not exist any more.",
    sessionExpired: "That date is older than the history you keep.",
    sessionOverlap: "It overlaps another workday: {time}.",
    invalidDates: "Choose two dates. The first one goes before.",
    retentionChanged: "The history changed. Check the numbers again.",
    aiNotReady: "That program could not be checked. Use the steps to copy.",
    aiChanged: "The connection changed meanwhile. Check it again.",
    aiConnectFailed: "The program did not accept the change. Everything stays the same.",
    aiReplaceFailed:
      "The old connection was removed, but the new one could not be created. Press Connect to try again.",
    aiDisconnectFailed: "The program did not remove the connection.",
  },
  csv: {
    separator: ",",
    headers: {
      date: "Date",
      type: "Type",
      detail: "Detail",
      start: "Start",
      end: "End",
      minutes: "Minutes",
      normalOvertime: "Normal overtime (min)",
      updateOvertime: "Update overtime (min)",
      edited: "Edited",
      timeZone: "Time zone",
      createdIn: "Created in",
      doneIn: "Done in",
    },
    pomodoro: "Pomodoro",
    task: "Task",
    free: "Free",
    session: "Workday",
    update: "Update",
    yes: "Yes",
    no: "No",
  },
  fileExists: {
    message: (name) => `${name} already exists. Replace it?`,
    replace: "Replace",
    cancel: "Cancel",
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
  return languageOf(locale) === "es" ? es : en;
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
