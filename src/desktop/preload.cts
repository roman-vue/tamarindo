const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

// One small function for each action. The page never gets ipcRenderer.
contextBridge.exposeInMainWorld("tamarindo", {
  onMood(listener: (mood: string) => void): void {
    ipcRenderer.on("mood", (_event, mood: string) => listener(mood));
  },
  onScale(listener: (scale: number) => void): void {
    ipcRenderer.on("scale", (_event, scale: number) => listener(scale));
  },
  click: () => ipcRenderer.invoke("companion:click"),
  openMenu: () => ipcRenderer.invoke("companion:menu"),
  startDrag: (grip: unknown) => ipcRenderer.invoke("companion:drag-start", grip),
  moveDrag: () => ipcRenderer.invoke("companion:drag-move"),
  endDrag: () => ipcRenderer.invoke("companion:drag-end"),
});
