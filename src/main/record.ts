import { screen, type BrowserWindow } from 'electron';
import { closeSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import type { Item, Point, RecordTarget } from '../shared/types';
import * as library from './library';
import { mouse, native } from './native/client';
import { floating, open, send } from './windows';

/** Files that the interface writes in pieces: recordings and exported videos. */
const files = new Map<number, { fd: number; path: string; final: string }>();
let seq = 0;
export function openOut(final: string) {
  mkdirSync(path.dirname(final), { recursive: true });
  const part = path.basename(final) === 'raw.mp4' ? final : `${final}.part`;
  const id = ++seq;
  files.set(id, { fd: openSync(part, 'w'), path: part, final });
  return id;
}
export function writeOut(id: number, at: number, data: Uint8Array) {
  const f = files.get(id);
  if (!f) throw new Error('the file is closed');
  let done = 0;
  while (done < data.length) done += writeSync(f.fd, data, done, data.length - done, at + done);
}
export function closeOut(id: number, keep: boolean) {
  const f = files.get(id);
  if (!f) return null;
  files.delete(id);
  closeSync(f.fd);
  if (!keep) { rmSync(f.path, { force: true }); return null; }
  if (f.path !== f.final) renameSync(f.path, f.final);
  return f.final;
}

let panel: BrowserWindow | null = null, frame: BrowserWindow | null = null, target: RecordTarget | null = null, timer: NodeJS.Timeout | null = null;
export const current = () => target;
export const active = () => !!panel;
export const windows = () => [panel, frame].filter((w): w is BrowserWindow => !!w && !w.isDestroyed());
const onMouse = (kind: 'down' | 'up') => (button: string) => send(panel, 'mouse', kind, button, here());
const down = onMouse('down'), up = onMouse('up');
/** Pointer in pixels of the recorded area. */
function here(): Point {
  const p = screen.getCursorScreenPoint(), t = target!;
  return { x: (p.x - t.display.x) * t.scale - t.rect.x, y: (p.y - t.display.y) * t.scale - t.rect.y };
}
export function start(t: RecordTarget, closed: () => void) {
  if (panel) { panel.focus(); return; }
  target = t;
  const d = screen.getDisplayMatching({ x: t.display.x, y: t.display.y, width: t.display.w, height: t.display.h }), a = d.workArea;
  const r = { x: t.display.x + t.rect.x / t.scale, y: t.display.y + t.rect.y / t.scale, w: t.rect.w / t.scale, h: t.rect.h / t.scale };
  // Drawings made here are on the screen, so they appear in the recording. The border stays outside of it.
  const m = t.full ? 0 : 4;
  frame = open(`frame.html#draw${m ? '' : '-full'}`, { ...floating, transparent: true, focusable: false, x: Math.floor(r.x) - m, y: Math.floor(r.y) - m, width: Math.ceil(r.w) + m * 2, height: Math.ceil(r.h) + m * 2, title: 'WaterMirror Capture' });
  frame.setAlwaysOnTop(true, 'screen-saver');
  frame.setIgnoreMouseEvents(true);
  frame.once('ready-to-show', () => frame?.showInactive());
  const w = 660, h = 292;
  let y = r.y + r.h + 12;
  if (y + h > a.y + a.height) y = r.y - h - 12 >= a.y ? r.y - h - 12 : a.y + a.height - h - 12;
  const x = Math.min(Math.max(a.x + 8, r.x + r.w / 2 - w / 2), a.x + a.width - w - 8);
  panel = open('recorder.html', { ...floating, movable: true, transparent: true, width: w, height: h, x: Math.round(x), y: Math.round(y), title: 'WaterMirror Capture' });
  panel.setAlwaysOnTop(true, 'screen-saver', 1);
  panel.setContentProtection(true);
  panel.once('ready-to-show', () => panel?.show());
  panel.on('closed', () => { panel = null; track(false); frame?.destroy(); frame = null; target = null; closed(); });
}
export function track(on: boolean) {
  if (timer) clearInterval(timer);
  timer = null;
  mouse.off('down', down); mouse.off('up', up);
  if (on) { timer = setInterval(() => send(panel, 'pointer', here()), 16); mouse.on('down', down); mouse.on('up', up); }
  void native.watch(on);
}
export function draw(tool: string | null, color: string) {
  if (!frame) return;
  frame.setIgnoreMouseEvents(!tool);
  send(frame, 'tool', tool, color);
}
export const frameEvent = (name: string, ...a: unknown[]) => send(frame, name, ...a);
export const close = () => panel?.destroy();
export function finish(id: string, info: Partial<Item>) {
  rmSync(library.filePath(id, 'raw.mp4'), { force: true });
  return library.put({ ...library.blank('video', info), id });
}
export const discard = (id: string) => rmSync(path.dirname(library.filePath(id, 'raw.mp4')), { recursive: true, force: true });
