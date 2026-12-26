import { app, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, session, shell, systemPreferences, Tray, type BrowserWindow, type WebContents } from 'electron';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { t } from '../shared/i18n';
import { fileName, isId } from '../shared/names';
import type { AfterCapture, CaptureMode, CaptureRequest, Doc, Item, OverlayResult, Settings, Update } from '../shared/types';
import * as cap from './capture';
import * as library from './library';
import { native } from './native/client';
import { registerScheme, serve } from './protocol';
import * as rec from './record';
import { saveSettings, settings, writeSafe } from './settings';
import * as share from './share';
import { check, watchUpdates } from './update';
import { open, send } from './windows';

// The app was called Zarpa until 1.1. The settings folder keeps that name, so nothing is lost when updating.
app.setPath('userData', process.env.ZARPA_DATA_DIR ? path.join(process.env.ZARPA_DATA_DIR, 'profile') : path.join(app.getPath('appData'), 'Zarpa'));
app.setAppUserModelId('com.zarpa.app');
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
registerScheme();
if (!app.requestSingleInstanceLock()) app.exit(0);

let main: BrowserWindow | null = null, tray: Tray | null = null, quitting = false, badKeys: string[] = [], ready = false;
let update: Update | null = null, look: (() => Promise<void>) | null = null;
const queue: [string, ...unknown[]][] = [];
/** Events for the main window wait until its page is listening. */
const tell = (name: string, ...args: unknown[]) => { if (ready) send(main, name, ...args); else queue.push([name, ...args]); };
const notify = (text: string) => {
  if (main?.isVisible() && !main.isMinimized()) tell('toast', text);
  else if (Notification.isSupported()) new Notification({ title: 'WaterMirror Capture', body: text, silent: true }).show();
};
/** Shows the notice in the window, and once per version as a system notice when the window is hidden. */
function found(u: Update) {
  const known = update?.version === u.version;
  update = u; tell('update', u);
  if (known || (main?.isVisible() && !main.isMinimized()) || !Notification.isSupported()) return;
  const n = new Notification({ title: t(`WaterMirror Capture ${u.version} está disponible`, `WaterMirror Capture ${u.version} is available`), body: t('Haz clic para descargarla', 'Click to download it'), silent: true });
  n.on('click', () => void shell.openExternal(u.url)); n.show();
}
function showMain() {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show(); main.focus();
}
function createMain() {
  main = open('app.html', { width: 1320, height: 860, minWidth: 900, minHeight: 600, title: 'WaterMirror Capture', backgroundColor: nativeTheme.shouldUseDarkColors ? '#15181b' : '#f2f4f5' });
  main.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) main?.show(); });
  main.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    if (settings().tray && tray) { tell('flush'); main?.hide(); } else quit();
  });
  main.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && !quitting) { ready = false; main?.webContents.reload(); } });
}
/** The editor saves what is pending before the program ends. */
function quit() {
  if (quitting) return;
  quitting = true;
  const end = () => { rec.close(); native.stop(); share.cleanTemp(); app.exit(0); };
  if (!ready || !main) { end(); return; }
  flushed = end; tell('flush');
  setTimeout(end, 4000);
}
let flushed = () => {};

const run = (req: CaptureRequest) => {
  if (rec.active()) { notify(t('Termina la grabación antes de hacer otra captura.', 'Finish the recording before taking another capture.')); return Promise.resolve(null); }
  return cap.capture(req);
};
function hotkeys() {
  globalShortcut.unregisterAll();
  badKeys = [];
  for (const p of settings().presets) {
    if (!p.hotkey) continue;
    let ok = false;
    try { ok = globalShortcut.register(p.hotkey, () => void run(p)); } catch { /* not a valid shortcut */ }
    if (!ok) badKeys.push(p.id);
  }
}
function trayMenu() {
  if (!settings().tray) { tray?.destroy(); tray = null; return; }
  try { tray ??= new Tray(nativeImage.createFromPath(path.join(import.meta.dirname, '../renderer', process.platform === 'win32' ? 'icon.ico' : 'tray.png'))); } catch { return; }
  tray.setToolTip('WaterMirror Capture');
  tray.removeAllListeners();
  tray.on('click', () => showMain());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('Abrir WaterMirror Capture', 'Open WaterMirror Capture'), click: showMain },
    { type: 'separator' },
    ...settings().presets.map(p => ({ label: p.name, accelerator: p.hotkey || undefined, registerAccelerator: false, click: () => void run(p) })),
    { type: 'separator' },
    { label: t('Salir', 'Quit'), click: quit },
  ]));
}
function applySettings() {
  const s = settings();
  nativeTheme.themeSource = s.theme;
  hotkeys(); trayMenu();
  if (app.isPackaged && process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: s.startup, args: ['--hidden'] });
}

cap.setHost({
  hide: async () => {
    if (!main?.isVisible() || main.isMinimized()) return () => {};
    main.hide();
    await new Promise(r => setTimeout(r, process.platform === 'win32' ? 260 : 350));
    return () => main?.show();
  },
  opened: (item, after) => { if (after === 'editor') showMain(); tell('captured', item, after); },
  text: data => { showMain(); tell('text', data); },
  record: target => rec.start(target, () => { if (!quitting) showMain(); }),
  webcam: () => { showMain(); tell('webcam'); },
  notify,
  owns: p => [main, ...rec.windows(), ...cap.ownWindows()].some(w => { if (!w || w.isDestroyed() || !w.isVisible()) return false; const b = w.getBounds(); return p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height; }),
});

const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg'], VIDEOS = ['mp4', 'webm', 'mov', 'mkv', 'm4v'];
type Pick = { name: string; ext: string; path: string; data?: Uint8Array };
const pick = (files: string[]): Pick[] => files.filter(f => existsSync(f)).map(f => {
  const ext = path.extname(f).slice(1).toLowerCase();
  return { name: path.basename(f, path.extname(f)), ext, path: f, data: VIDEOS.includes(ext) ? undefined : new Uint8Array(readFileSync(f)) };
});
const EXPORT_TYPES: Record<string, string> = { png: 'PNG', jpg: 'JPEG', webp: 'WebP', pdf: 'PDF', gif: 'GIF', mp4: 'MP4', webm: 'WebM', html: 'HTML', md: 'Markdown', docx: 'Word', zarpa: 'WaterMirror Capture', txt: 'TXT', json: 'JSON' };
async function askPath(name: string, exts: string[]) {
  const s = settings();
  const r = await dialog.showSaveDialog(main!, { defaultPath: path.join(s.exportDir, `${name}.${exts[0]}`), filters: exts.map(e => ({ name: EXPORT_TYPES[e] ?? e, extensions: [e] })) });
  if (r.canceled || !r.filePath) return null;
  return path.extname(r.filePath) ? r.filePath : `${r.filePath}.${exts[0]}`;
}
/** Paths that the person chose or this program made. The interface cannot open or write anything else. */
const allowed = new Set<string>();
const allow = <T extends string | null>(p: T) => { if (p) allowed.add(p); return p; };
const need = (p: string) => { if (!allowed.has(p)) throw new Error('path not allowed'); return p; };

type Api = Record<string, (wc: WebContents, ...a: never[]) => unknown>;
const api: Api = {
  'app:ready': () => { ready = true; for (const [n, ...a] of queue.splice(0)) send(main, n, ...a); },
  'app:flushed': () => { if (quitting) flushed(); },
  'app:info': () => ({ version: app.getVersion(), update, electron: process.versions.electron, badKeys, wayland: process.platform === 'linux' && !!process.env.WAYLAND_DISPLAY, screen: process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted' }),
  'app:url': (_w, url: string) => { if (/^(https:\/\/|mailto:)/.test(url)) return shell.openExternal(url); },
  'app:update': async () => { const u = await check(); if (u) found(u); return u; },
  'native:status': () => native.status(),
  'settings:get': () => settings(),
  'settings:set': (_w, p: Partial<Settings>) => {
    const moved = p.libraryDir && p.libraryDir !== settings().libraryDir;
    if (moved) need(p.libraryDir!);
    const s = saveSettings(p);
    applySettings();
    if (p.updates) void look?.();
    if (moved) library.reload();
    tell('settings', s, badKeys);
    return s;
  },
  'settings:keys': (_w, on: boolean) => { if (on) hotkeys(); else globalShortcut.unregisterAll(); },
  'pick:dir': async () => { const r = await dialog.showOpenDialog(main!, { properties: ['openDirectory', 'createDirectory'] }); return allow(r.filePaths[0] ?? null); },
  'pick:open': async (_w, kind: 'any' | 'image' | 'project') => {
    const filters = kind === 'project' ? [{ name: 'WaterMirror Capture', extensions: ['zarpa', 'json'] }] : [{ name: t('Imágenes, PDF y video', 'Images, PDF and video'), extensions: kind === 'image' ? IMAGES : [...IMAGES, 'pdf', 'zarpa', ...VIDEOS] }];
    const r = await dialog.showOpenDialog(main!, { properties: ['openFile', 'multiSelections'], filters });
    r.filePaths.forEach(allow);
    return pick(r.filePaths);
  },
  'pick:dropped': (_w, files: string[]) => { const ok = files.filter(f => [...IMAGES, ...VIDEOS, 'pdf', 'zarpa'].includes(path.extname(f).slice(1).toLowerCase())); ok.forEach(allow); return pick(ok); },

  'capture': (_w, req: CaptureRequest) => run(req),
  'overlay:init': w => cap.overlayInit(w.id),
  'overlay:ready': w => cap.overlayReady(w.id),
  'overlay:done': (w, r: OverlayResult | null) => { if (r?.color) void clipboard.writeText(r.color); cap.overlayDone(w.id, r); if (r?.color) notify(t(`Color ${r.color} copiado`, `Color ${r.color} copied`)); },
  'hud:state': () => cap.hudState(),
  'hud:stop': () => cap.stop(),

  'lib:list': () => library.list(),
  'lib:get': (_w, id: string) => library.get(id),
  'lib:patch': (_w, id: string, p: Partial<Item>) => library.patch(id, p),
  'lib:remove': (_w, ids: string[]) => library.remove(ids),
  'lib:duplicate': (_w, id: string) => library.duplicate(id),
  'lib:json': (_w, id: string, name: string) => library.readJson(id, name),
  'lib:write': (_w, id: string, name: string, data: Uint8Array | string) => library.write(id, name, data),
  'lib:prune': (_w, id: string, keep: string[]) => library.prune(id, keep),
  'lib:image': (_w, png: Uint8Array, w: number, h: number, p: Partial<Item>, doc?: Partial<Doc>, extra?: Record<string, Uint8Array>) => library.addImage(png, w, h, p, doc, extra),
  'lib:blank': (_w, type: Item['type'], p: Partial<Item>, files: Record<string, Uint8Array | string>) => {
    const it = library.blank(type, p);
    for (const [n, d] of Object.entries(files)) writeSafe(library.filePath(it.id, n), d);
    return library.put(it);
  },
  'lib:video': (_w, file: string, p: Partial<Item>) => {
    const ext = path.extname(need(file)).slice(1).toLowerCase(), it = library.blank('video', { ...p, file: `video.${ext === 'webm' || ext === 'mkv' ? 'webm' : 'mp4'}` });
    writeSafe(library.filePath(it.id, 'note.json'), '{}');
    copyFileSync(file, library.filePath(it.id, it.file!));
    return library.put(it);
  },
  'lib:show': (_w, id: string) => { if (isId(id)) shell.showItemInFolder(library.filePath(id, 'item.json')); },
  'lib:unfinished': () => library.unfinished(),
  'lib:discard': (_w, id: string) => rec.discard(id),

  'clip:image': (_w, png: Uint8Array) => share.copyImage(png),
  'clip:text': (_w, s: string) => clipboard.writeText(s),
  'clip:read': () => share.pasteImage(),

  /** Saves bytes with a dialog, or straight into the export folder. */
  'save': async (_w, name: string, exts: string[], data: Uint8Array | string, how: 'ask' | 'auto') => {
    const p = how === 'ask' ? await askPath(name, exts) : share.unique(path.join(settings().exportDir, `${name}.${exts[0]}`));
    if (!p) return null;
    writeSafe(p, data);
    return allow(p);
  },
  'save:path': async (_w, name: string, exts: string[]) => allow(await askPath(name, exts)),
  'save:to': (_w, p: string, data: Uint8Array | string) => { writeSafe(need(p), data); return p; },
  'save:in': (_w, dir: string, name: string, data: Uint8Array) => {
    if (!share.clouds().some(c => c.dir === dir)) need(dir);
    const p = share.unique(path.join(dir, path.basename(name)));
    writeFileSync(p, data);
    return allow(p);
  },
  'show': (_w, p: string) => shell.showItemInFolder(need(p)),
  'share:clouds': () => share.clouds(),
  'share:open': (_w, name: string, data: Uint8Array, target: Parameters<typeof share.openWith>[1]) => share.openWith(share.tempFile(name, data), target),
  'share:email': async (_w, data: Uint8Array, subject: string) => {
    // Mail links cannot carry files, so the picture travels in the clipboard.
    await share.copyImage(data);
    await shell.openExternal(`mailto:?subject=${encodeURIComponent(subject)}`);
  },
  'paper': (_w, html: string, print: boolean) => share.paper(html, print),

  'rec:target': () => rec.current(),
  'rec:allow': (_w, what: 'microphone' | 'camera') => process.platform !== 'darwin' || systemPreferences.askForMediaAccess(what),
  'rec:begin': () => {
    const it = library.blank('video');
    return { id: it.id, out: rec.openOut(library.filePath(it.id, 'raw.mp4')) };
  },
  'rec:track': (_w, on: boolean) => rec.track(on),
  'rec:draw': (_w, tool: string | null, color: string) => rec.draw(tool, color),
  'rec:frame': (_w, name: string, ...a: unknown[]) => rec.frameEvent(name, ...a),
  'rec:finish': (_w, id: string, info: Partial<Item>) => { const it = rec.finish(id, info); tell('captured', it, 'editor'); return it; },
  'rec:close': () => rec.close(),
  'rec:resize': (w, height: number) => { const b = rec.windows().find(x => x.webContents === w); if (b) { const r = b.getBounds(); b.setBounds({ ...r, y: r.y + r.height - height, height }); } },
  'out:library': (_w, id: string, name: string) => rec.openOut(library.filePath(id, name)),
  'out:path': (_w, p: string) => rec.openOut(need(p)),
  'out:write': (_w, h: number, at: number, data: Uint8Array) => rec.writeOut(h, at, data),
  'out:close': (_w, h: number, keep: boolean) => allow(rec.closeOut(h, keep)),
};
ipcMain.handle('call', (e, name: string, ...args) => {
  if (!e.senderFrame?.url.startsWith('zarpa://app/') || !Object.hasOwn(api, name)) throw new Error('not allowed');
  return api[name](e.sender, ...args as never[]);
});
ipcMain.on('drag', (e, id: string) => {
  const it = library.get(id);
  if (!it) return;
  const src = library.filePath(id, it.file ?? 'preview.png');
  if (!existsSync(src)) return;
  const file = share.tempFile(`${fileName(it.title || settings().nameTemplate, { ...it })}${path.extname(src)}`, new Uint8Array());
  copyFileSync(src, file);
  const thumb = library.filePath(id, 'thumb.jpg');
  e.sender.startDrag({ file, icon: existsSync(thumb) ? nativeImage.createFromPath(thumb).resize({ width: 96 }) : nativeImage.createFromPath(path.join(import.meta.dirname, '../renderer/icon.png')).resize({ width: 48 }) });
});

const MODES: CaptureMode[] = ['all', 'region', 'window', 'full', 'last', 'multi', 'freehand', 'scroll', 'panoramic', 'text', 'color', 'timelapse', 'steps', 'video', 'webcam'];
/** Command line: --capture=region --delay=3 --after=clipboard, and files to open. */
function fromArgs(argv: string[]) {
  const arg = (n: string) => argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1];
  const mode = arg('capture') as CaptureMode | undefined;
  if (mode && MODES.includes(mode)) { void run({ mode, delay: Number(arg('delay')) || 0, after: ['editor', 'clipboard', 'file', 'library'].includes(arg('after') ?? '') ? arg('after') as AfterCapture : undefined }); return true; }
  const files = argv.slice(1).filter(a => !a.startsWith('-') && [...IMAGES, ...VIDEOS, 'pdf', 'zarpa'].includes(path.extname(a).slice(1).toLowerCase()) && existsSync(a)).map(f => path.resolve(f));
  if (files.length) { files.forEach(allow); showMain(); tell('files', pick(files)); return true; }
  return false;
}
app.on('second-instance', (_e, argv) => { if (!fromArgs(argv)) showMain(); });
app.on('activate', showMain);
app.on('open-file', (e, f) => { e.preventDefault(); allow(f); tell('files', pick([f])); });
app.on('before-quit', e => { if (!quitting) { e.preventDefault(); quit(); } });
app.on('window-all-closed', () => { /* the tray keeps the program running */ });
process.on('uncaughtException', e => { console.error(e); notify(t(`Error interno: ${e.message}`, `Internal error: ${e.message}`)); });
process.on('unhandledRejection', e => console.error(e));

void app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  serve();
  // Chromium would download dictionaries on its own; this program only connects when asked.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerDictionaryDownloadURL('zarpa://app/none/');
  const ses = session.defaultSession, ok = ['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'];
  ses.setPermissionRequestHandler((w, p, cb) => cb(w.getURL().startsWith('zarpa://app/') && ok.includes(p)));
  ses.setPermissionCheckHandler((_w, p, origin) => origin.startsWith('zarpa://app') && ok.includes(p));
  ses.setDisplayMediaRequestHandler((_r, cb) => {
    const t_ = rec.current();
    void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then(all => {
      const video = all.find(s => s.id === t_?.sourceId);
      if (video) cb({ video, ...(process.platform === 'linux' ? {} : { audio: 'loopback' as const }) }); else cb({});
    }, () => cb({}));
  });
  createMain();
  applySettings();
  library.changes.on('change', () => tell('library'));
  screen.on('display-removed', () => rec.close());
  nativeTheme.on('updated', () => tell('theme'));
  look = watchUpdates(() => settings().updates, found);
  fromArgs(process.argv);
});
