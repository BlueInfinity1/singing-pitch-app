const { contextBridge, ipcRenderer } = require('electron');
const features = Object.freeze({ ai: process.argv.includes('--feathersing-ai=1') && !process.argv.includes('--feathersing-ai=0') });

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  versions: process.versions,
  features,
  ...(features.ai ? {
    lyricAiStatus: () => ipcRenderer.invoke('lyrics-ai:status'),
    setLyricAiKey: key => ipcRenderer.invoke('lyrics-ai:key', key),
    runLyricAi: (id, request) => ipcRenderer.invoke('lyrics-ai:run', id, request),
    cancelLyricAi: id => ipcRenderer.invoke('lyrics-ai:cancel', id),
    copyLyricAiDebug: context => ipcRenderer.invoke('lyrics-ai:copy-debug', context),
  } : {}),
  listMidiFiles: () => ipcRenderer.invoke('midi:list'),
  openMidiFile: () => ipcRenderer.invoke('midi:open'),
  openKnownMidiFile: (filePath) => ipcRenderer.invoke('midi:open-known', filePath),
  openProject: () => ipcRenderer.invoke('project:open'),
  saveProject: (contents, name, existingPath) => ipcRenderer.invoke('project:save', contents, name, existingPath),
  acceptFile: filePath => ipcRenderer.invoke('files:accepted', filePath),
  pickQuickFile: () => ipcRenderer.invoke('library:pick'),
  pinFile: filePath => ipcRenderer.invoke('library:pin', filePath),
  removeQuickFile: filePath => ipcRenderer.invoke('library:remove', filePath),
});
