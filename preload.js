const { contextBridge, ipcRenderer } = require('electron');

const db = {
  list: (key) => ipcRenderer.invoke('db-list', key),
  get: (key, id) => ipcRenderer.invoke('db-get', key, id),
  save: (key, item) => ipcRenderer.invoke('db-save', key, item),
  remove: (key, id) => ipcRenderer.invoke('db-remove', key, id),
  replaceAll: (key, items) => ipcRenderer.invoke('db-replace-all', key, items),
};

const saveFile = (filename, data) => ipcRenderer.invoke('save-file', filename, data);
const writeImageToClipboard = (data) => ipcRenderer.invoke('clipboard-write-image', data);
const generatePDF = (filename) => ipcRenderer.invoke('generate-pdf', filename);
const captureBill = (bounds) => ipcRenderer.invoke('capture-bill', bounds);

contextBridge.exposeInMainWorld('api', {
  db,
  saveFile,
  writeImageToClipboard,
  generatePDF,
  captureBill,
});
