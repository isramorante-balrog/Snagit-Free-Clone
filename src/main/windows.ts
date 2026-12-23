import { BrowserWindow, shell, type BrowserWindowConstructorOptions } from 'electron';
import path from 'node:path';

const PAGE = 'zarpa://app/';
export function open(page: string, o: BrowserWindowConstructorOptions) {
  const w = new BrowserWindow({
    show: false, autoHideMenuBar: true, icon: process.platform === 'linux' ? path.join(import.meta.dirname, '../renderer/icon.png') : undefined, ...o,
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, ...o.webPreferences },
  });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(PAGE)) e.preventDefault(); });
  void w.loadURL(PAGE + page);
  return w;
}
/** Small windows on top of everything: selection, countdown, controls. */
export const floating: BrowserWindowConstructorOptions = { frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, enableLargerThanScreen: true, roundedCorners: false };
export const send = (w: BrowserWindow | null | undefined, name: string, ...args: unknown[]) => { if (w && !w.isDestroyed()) w.webContents.send('event', name, ...args); };
