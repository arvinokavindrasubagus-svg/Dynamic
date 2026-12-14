const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dynamic', {
  listFiles: () => ipcRenderer.invoke('files:list'),
  readFile: (name) => ipcRenderer.invoke('files:read', name),
  writeFile: (name, content) => ipcRenderer.invoke('files:write', name, content),
  createFile: (name, content) => ipcRenderer.invoke('files:create', name, content),
  deleteFile: (name) => ipcRenderer.invoke('files:delete', name),
  revealNotes: () => ipcRenderer.invoke('files:reveal'),
  openExternal: () => ipcRenderer.invoke('dialog:open-external'),

  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),

  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  compileExtension: (opts) => ipcRenderer.invoke('ext:compile', opts),
  importExtension: () => ipcRenderer.invoke('ext:import'),
  listExtensions: () => ipcRenderer.invoke('ext:list'),
  openExtension: (id) => ipcRenderer.invoke('ext:open', id),

  platform: process.platform
});