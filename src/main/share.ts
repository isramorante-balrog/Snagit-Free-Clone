import { app, BrowserWindow, clipboard, ClipboardItem, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { t } from '../shared/i18n';

const temp = () => { const d = path.join(app.getPath('temp'), 'zarpa-share'); mkdirSync(d, { recursive: true }); return d; };
export const cleanTemp = () => rmSync(path.join(app.getPath('temp'), 'zarpa-share'), { recursive: true, force: true });
export function unique(p: string) {
  const { dir, name, ext } = path.parse(p);
  let out = p;
  for (let i = 2; existsSync(out); i++) out = path.join(dir, `${name} (${i})${ext}`);
  return out;
}
export const tempFile = (name: string, data: Uint8Array) => { const p = unique(path.join(temp(), name)); writeFileSync(p, data); return p; };

export const copyImage = (png: Uint8Array) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([png as BlobPart], { type: 'image/png' }) })]);
export async function pasteImage() {
  for (const i of await clipboard.read()) {
    const type = i.types.find(t => t === 'image/png') ?? i.types.find(t => t.startsWith('image/'));
    if (type) return { type, data: new Uint8Array(await (await i.getType(type) as Blob).arrayBuffer()) };
  }
  return null;
}

/** Folders of the sync clients that are already on this computer. No account or key is needed. */
export function clouds(): { name: string; dir: string }[] {
  const home = os.homedir(), env = process.env, out: { name: string; dir: string }[] = [];
  const add = (name: string, dir?: string) => { if (dir && existsSync(dir) && !out.some(o => o.dir === dir)) out.push({ name, dir }); };
  add('OneDrive', env.OneDriveConsumer ?? env.OneDrive);
  add('OneDrive (trabajo)', env.OneDriveCommercial);
  add('Dropbox', path.join(home, 'Dropbox'));
  try {
    const file = process.platform === 'win32' ? path.join(env.LOCALAPPDATA ?? '', 'Dropbox', 'info.json') : path.join(home, '.dropbox', 'info.json');
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, { path: string }>)) add(k === 'business' ? 'Dropbox Business' : 'Dropbox', v.path);
  } catch { /* Dropbox is not installed */ }
  if (process.platform === 'win32') for (const l of 'GHIDEFJKLMNOP') for (const n of ['Mi unidad', 'My Drive']) add('Google Drive', `${l}:\\${n}`);
  for (const n of ['Google Drive', 'Mi unidad', 'My Drive']) add('Google Drive', path.join(home, n));
  if (process.platform === 'darwin') try {
    const base = path.join(home, 'Library/CloudStorage');
    for (const n of readdirSync(base)) add(n.split('-')[0], path.join(base, n));
  } catch { /* no cloud storage */ }
  add('iCloud Drive', process.platform === 'win32' ? path.join(home, 'iCloudDrive') : path.join(home, 'Library/Mobile Documents/com~apple~CloudDocs'));
  return out;
}
/** Office takes the file directly; "other" shows the list of programs of the system. */
export async function openWith(file: string, target: 'word' | 'powerpoint' | 'excel' | 'other' | 'default') {
  if (target === 'default') { const e = await shell.openPath(file); if (e) throw new Error(e); return; }
  if (target !== 'other') {
    await copyImage(readFileSync(file));
    const exe = { word: 'winword', powerpoint: 'powerpnt', excel: 'excel' }[target], mac = { word: 'Microsoft Word', powerpoint: 'Microsoft PowerPoint', excel: 'Microsoft Excel' }[target];
    const fail = new Error(t('No se encontró ese programa en este equipo.', 'That program was not found on this computer.'));
    await new Promise<void>((ok, no) => {
      if (process.platform === 'win32') execFile('reg', ['query', `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}.exe`, '/ve'], (e, out) => {
        const p = /REG_SZ\s+(.+?)\s*$/m.exec(out ?? '')?.[1]?.replace(/"/g, '');
        if (e || !p || !existsSync(p)) no(fail); else { spawn(p, [], { detached: true, stdio: 'ignore' }).unref(); ok(); }
      });
      else if (process.platform === 'darwin') execFile('open', ['-a', mac], e => e ? no(fail) : ok());
      else no(fail);
    });
    return;
  }
  if (process.platform === 'win32') spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', file], { detached: true, stdio: 'ignore' }).unref();
  else shell.showItemInFolder(file);
}
/** Prints or saves a page that has only the given HTML; it cannot run scripts or reach the network. */
export async function paper(html: string, print: boolean): Promise<Uint8Array | null> {
  const file = path.join(temp(), `page-${Date.now()}.html`);
  writeFileSync(file, html);
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadFile(file);
    if (!print) return await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    await new Promise<void>((ok, no) => w.webContents.print({ printBackground: true }, (done, why) => done || /cancel/i.test(why) ? ok() : no(new Error(why))));
    return null;
  } finally { w.destroy(); rmSync(file, { force: true }); }
}
