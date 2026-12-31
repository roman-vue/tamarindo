const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

// One small function for each action. The page never gets ipcRenderer.
contextBridge.exposeInMainWorld("tamarindo", {
  onLook(listener: (look: string) => void): void {
    ipcRenderer.on("look", (_event, look: string) => listener(look));
  },
  onOneTime(listener: (animation: string) => void): void {
    ipcRenderer.on("one-time", (_event, animation: string) => listener(animation));
  },
  onScale(listener: (scale: number) => void): void {
    ipcRenderer.on("scale", (_event, scale: number) => listener(scale));
  },
  onSound(listener: () => void): void {
    ipcRenderer.on("sound", () => listener());
  },
  click: () => ipcRenderer.invoke("companion:click"),
  openMenu: () => ipcRenderer.invoke("companion:menu"),
  startDrag: (grip: unknown) => ipcRenderer.invoke("companion:drag-start", grip),
  moveDrag: () => ipcRenderer.invoke("companion:drag-move"),
  endDrag: () => ipcRenderer.invoke("companion:drag-end"),
});
