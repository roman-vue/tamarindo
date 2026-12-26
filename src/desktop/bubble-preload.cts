const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

contextBridge.exposeInMainWorld("bubble", {
  text: () => ipcRenderer.invoke("bubble:text"),
  ready: () => ipcRenderer.invoke("bubble:ready"),
});
