const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

// One small function for each action. Their types are in PanelBridge.
// The main process checks every input, so here they are unknown.
contextBridge.exposeInMainWorld("panel", {
  load: () => ipcRenderer.invoke("panel:load"),
  findNotes: (text: unknown) => ipcRenderer.invoke("panel:find-notes", text),
  createNote: (content: unknown) => ipcRenderer.invoke("panel:create-note", content),
  archiveNote: (id: unknown) => ipcRenderer.invoke("panel:archive-note", id),
  listNotes: (input: unknown) => ipcRenderer.invoke("panel:list-notes", input),
  updateNote: (input: unknown) => ipcRenderer.invoke("panel:update-note", input),
  markNoteDone: (id: unknown) => ipcRenderer.invoke("panel:mark-note-done", id),
  markNotePending: (id: unknown) => ipcRenderer.invoke("panel:mark-note-pending", id),
  restoreNote: (id: unknown) => ipcRenderer.invoke("panel:restore-note", id),
  saveDraft: (text: unknown) => ipcRenderer.invoke("panel:save-draft", text),
  saveEditDraft: (draft: unknown) => ipcRenderer.invoke("panel:save-edit-draft", draft),
  startPomodoro: (input: unknown) => ipcRenderer.invoke("panel:start-pomodoro", input),
  finishPomodoro: () => ipcRenderer.invoke("panel:finish-pomodoro"),
  cancelPomodoro: () => ipcRenderer.invoke("panel:cancel-pomodoro"),
  nextStep: (seen: unknown) => ipcRenderer.invoke("panel:next-step", seen),
  skipBreak: (seen: unknown) => ipcRenderer.invoke("panel:skip-break", seen),
  createRoutine: (input: unknown) => ipcRenderer.invoke("panel:create-routine", input),
  updateRoutine: (routine: unknown) => ipcRenderer.invoke("panel:update-routine", routine),
  deleteRoutine: (id: unknown) => ipcRenderer.invoke("panel:delete-routine", id),
  startWork: (kind: unknown) => ipcRenderer.invoke("panel:start-work", kind),
  finishWork: () => ipcRenderer.invoke("panel:finish-work"),
  finishWorkAt: (endedAt: unknown) => ipcRenderer.invoke("panel:finish-work-at", endedAt),
  keepWorking: () => ipcRenderer.invoke("panel:keep-working"),
  declineWorkday: () => ipcRenderer.invoke("panel:decline-workday"),
  enableWorkday: (schedule: unknown) => ipcRenderer.invoke("panel:enable-workday", schedule),
  saveSchedule: (schedule: unknown) => ipcRenderer.invoke("panel:save-schedule", schedule),
  disableWorkday: () => ipcRenderer.invoke("panel:disable-workday"),
  fit: (height: unknown) => ipcRenderer.invoke("panel:fit", height),
  setWide: (wide: unknown) => ipcRenderer.invoke("panel:set-wide", wide),
  close: () => ipcRenderer.invoke("panel:close"),
  onChange(listener: (change: unknown) => void): void {
    ipcRenderer.on("panel:changed", (_event, change: unknown) => listener(change));
  },
});
