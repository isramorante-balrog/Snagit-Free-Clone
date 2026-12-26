import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setLang } from '../shared/i18n';
import type { Preset, Settings } from '../shared/types';

const file = () => path.join(app.getPath('userData'), 'settings.json');
const defaultPresets = (es: boolean): Preset[] => {
  const n = (a: string, b: string) => es ? a : b;
  return [
    { id: 'all', name: n('Todo en uno', 'All in one'), mode: 'all', hotkey: 'PrintScreen' },
    { id: 'region', name: n('Región', 'Region'), mode: 'region', hotkey: 'CommandOrControl+Shift+1' },
    { id: 'window', name: n('Ventana', 'Window'), mode: 'window', hotkey: 'CommandOrControl+Shift+2' },
    { id: 'full', name: n('Pantalla completa', 'Full screen'), mode: 'full', hotkey: 'CommandOrControl+Shift+3' },
    { id: 'scroll', name: n('Con desplazamiento', 'Scrolling'), mode: 'scroll', hotkey: 'CommandOrControl+Shift+4' },
    { id: 'text', name: n('Copiar texto', 'Grab text'), mode: 'text', hotkey: 'CommandOrControl+Shift+5' },
    { id: 'video', name: n('Grabar video', 'Record video'), mode: 'video', hotkey: 'CommandOrControl+Shift+6' },
    { id: 'last', name: n('Repetir última región', 'Repeat last region'), mode: 'last', hotkey: '' },
    { id: 'menu', name: n('Menú abierto (3 s)', 'Open menu (3 s)'), mode: 'all', delay: 3, hotkey: '' },
  ];
};
function defaults(): Settings {
  const es = !app.getLocale().toLowerCase().startsWith('en');
  const pictures = process.env.ZARPA_DATA_DIR ?? app.getPath('pictures');
  // Whoever used the app when it was called Zarpa keeps the same folder, with everything in it.
  const old = path.join(pictures, 'Zarpa'), home = existsSync(old) ? old : path.join(pictures, 'WaterMirror Capture');
  return {
    lang: es ? 'es' : 'en', theme: 'system',
    libraryDir: path.join(home, es ? 'Biblioteca' : 'Library'), exportDir: home,
    format: 'png', jpgQuality: 90, nameTemplate: es ? 'Captura {date} {time}' : 'Capture {date} {time}',
    after: 'editor', copyAlways: true, cursor: true, tray: true, startup: false, sound: false, autoOcr: true, updates: true,
    presets: defaultPresets(es), styles: [],
    palette: ['#e5341d', '#f2a007', '#1f9d61', '#1b76d2', '#7a4fd0', '#1c2024', '#ffffff'],
    recorder: { fps: 30, quality: 'high', mic: false, micId: '', system: process.platform === 'win32', cam: false, camId: '', camShape: 'circle', camSize: 22, camCorner: 'br', camBlur: false, highlight: true, clicks: true, countdown: 3 },
  };
}
let current: Settings | null = null;
/** Writes next to the target and renames, so a power cut never leaves half a file. */
export function writeSafe(p: string, data: string | Uint8Array) {
  mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, p);
}
export function settings(): Settings {
  if (current) return current;
  const base = defaults();
  let saved: Partial<Settings> = {};
  try { saved = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>; } catch { /* first start, or an unreadable file */ }
  if (typeof saved !== 'object' || saved === null) saved = {};
  current = { ...base, ...saved, recorder: { ...base.recorder, ...saved.recorder } };
  if (!Array.isArray(current.presets)) current.presets = base.presets;
  if (!Array.isArray(current.styles)) current.styles = [];
  setLang(current.lang);
  return current;
}
export function saveSettings(patch: Partial<Settings>) {
  current = { ...settings(), ...patch };
  setLang(current.lang);
  writeSafe(file(), JSON.stringify(current, null, 2));
  return current;
}
