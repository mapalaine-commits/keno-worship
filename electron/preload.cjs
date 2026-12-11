const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("keno", {
  openProjector: () => ipcRenderer.invoke("open-projector"),
  saveFile: (name, data) => ipcRenderer.invoke("save-file", { name, data }),
  commitLocal: (name, data) => ipcRenderer.invoke("commit-local", { name, data }),
});
