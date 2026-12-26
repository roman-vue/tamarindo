const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

// The only thing the page can do is listen. It cannot send anything back.
contextBridge.exposeInMainWorld("tamarindo", {
  onMood(listener: (mood: string) => void): void {
    ipcRenderer.on("mood", (_event, mood: string) => listener(mood));
  },
});
