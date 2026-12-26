'use strict';

require('@smartspectra/node-sdk/preload');
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('biodrift', {
    getStatus: () => ipcRenderer.invoke('biodrift:getStatus'),
    getApiKey: () => ipcRenderer.invoke('biodrift:getApiKey'),
    saveApiKey: (key) => ipcRenderer.invoke('biodrift:saveApiKey', key),
    checkOllama: () => ipcRenderer.invoke('biodrift:checkOllama'),
    askCoach: (payload) => ipcRenderer.invoke('biodrift:askCoach', payload),
    saveCsv: (csvText) => ipcRenderer.invoke('biodrift:saveCsv', csvText),
});
