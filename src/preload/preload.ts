import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('zarpa', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('call', name, ...args),
  on: (name: string, fn: (...args: unknown[]) => void) => {
    const h = (_e: unknown, n: string, ...args: unknown[]) => { if (n === name) fn(...args); };
    ipcRenderer.on('event', h);
    return () => { ipcRenderer.off('event', h); };
  },
  drag: (id: string) => ipcRenderer.send('drag', id),
  pathOf: (f: File) => webUtils.getPathForFile(f),
  platform: process.platform,
});
