const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  /** @param {number} [step] */
  zoom: (step) => ipcRenderer.invoke('zoom', step),
  /** @param {(factor: number) => void} listener */
  onZoom: (listener) => {
    /** @param {unknown} _event @param {number} factor */
    const handler = (_event, factor) => listener(factor);
    ipcRenderer.on('zoom', handler);
    return () => ipcRenderer.off('zoom', handler);
  },
  update: () => ipcRenderer.invoke('update'),
  /** @param {() => void} listener */
  onAbout: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('about', handler);
    return () => ipcRenderer.off('about', handler);
  },
});
