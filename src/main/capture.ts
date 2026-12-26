import { desktopCapturer, globalShortcut, nativeImage, screen, type BrowserWindow, type Display } from 'electron';
import os from 'node:os';
import { t } from '../shared/i18n';
import { crop, Stitcher, transpose, type Frame } from '../shared/stitch';
import type { AfterCapture, CaptureRequest, Doc, Guide, GuideStep, Item, Obj, OverlayInit, OverlayResult, Point, Rect, RecordTarget } from '../shared/types';
import * as library from './library';
import type { CursorImage } from './native/api';
import { mouse, native } from './native/client';
import { settings, writeSafe } from './settings';
import { floating, open, send } from './windows';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const osName = () => process.platform === 'win32' ? `Windows ${+os.release().split('.')[2] >= 22000 ? 11 : 10}` : process.platform === 'darwin' ? 'macOS' : 'Linux';

/** What the capture code needs from the rest of the app. */
export interface Host {
  hide(): Promise<() => void>;
  opened(item: Item, after: AfterCapture): void;
  text(png: Uint8Array): void;
  record(target: RecordTarget): void;
  webcam(): void;
  notify(text: string): void;
  owns(p: Point): boolean;
}
let host: Host;
export const setHost = (h: Host) => { host = h; };

/** Size of the display in real pixels, and its place in the coordinates of the native helper. */
export function physical(d: Display): Rect {
  if (process.platform === 'win32') { const r = screen.dipToScreenRect(null, d.bounds); return { x: r.x, y: r.y, w: r.width, h: r.height }; }
  const k = process.platform === 'darwin' ? 1 : d.scaleFactor;
  return { x: d.bounds.x * k, y: d.bounds.y * k, w: Math.round(d.bounds.width * k), h: Math.round(d.bounds.height * k) };
}
const pixels = (d: Display) => { const p = physical(d), k = process.platform === 'darwin' ? d.scaleFactor : 1; return { width: Math.round(p.w * k), height: Math.round(p.h * k) }; };
export async function source(d: Display, thumbnailSize = { width: 0, height: 0 }) {
  const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  const i = screen.getAllDisplays().findIndex(x => x.id === d.id);
  const s = all.find(x => x.display_id === String(d.id)) ?? all[i] ?? all[0];
  if (!s) throw new Error(process.platform === 'darwin' ? t('macOS no deja capturar. Autoriza WaterMirror Capture en Ajustes, Privacidad, Grabación de pantalla.', 'macOS does not allow captures. Allow WaterMirror Capture in Settings, Privacy, Screen Recording.') : t('El sistema no entregó ninguna pantalla.', 'The system returned no screen.'));
  return s;
}
export async function grab(d: Display): Promise<Frame> {
  const img = (await source(d, pixels(d))).thumbnail, s = img.getSize(1);
  if (!s.width || !s.height) throw new Error(t('La captura llegó vacía. Revisa el permiso de grabación de pantalla.', 'The capture came back empty. Check the screen recording permission.'));
  return { w: s.width, h: s.height, data: img.toBitmap() };
}
const png = (f: Frame) => nativeImage.createFromBitmap(Buffer.from(f.data.buffer, f.data.byteOffset, f.data.length), { width: f.w, height: f.h }).toPNG();
const toDip = (r: Rect, d: Display): Rect => {
  if (process.platform === 'win32') { const q = screen.screenToDipRect(null, { x: r.x, y: r.y, width: r.w, height: r.h }); return { x: q.x - d.bounds.x, y: q.y - d.bounds.y, w: q.width, h: q.height }; }
  const k = process.platform === 'darwin' ? 1 : d.scaleFactor;
  return { x: r.x / k - d.bounds.x, y: r.y / k - d.bounds.y, w: r.w / k, h: r.h / k };
};
/** From pixels of a display picture to native coordinates. */
const toNative = (p: Point, d: Display): Point => { const o = physical(d), k = process.platform === 'darwin' ? d.scaleFactor : 1; return { x: o.x + p.x / k, y: o.y + p.y / k }; };
const pointer = () => {
  const dip = screen.getCursorScreenPoint(), d = screen.getDisplayNearestPoint(dip), s = pixels(d);
  return { d, x: Math.round((dip.x - d.bounds.x) * s.width / d.bounds.width), y: Math.round((dip.y - d.bounds.y) * s.height / d.bounds.height) };
};

interface Overlay { win: BrowserWindow; init: OverlayInit }
const overlays = new Map<number, Overlay>();
let settle: ((r: { d: Display; r: OverlayResult } | null) => void) | null = null;
export const overlayInit = (wc: number) => overlays.get(wc)?.init ?? null;
export function overlayReady(wc: number) {
  const o = overlays.get(wc);
  if (!o || o.win.isDestroyed()) return;
  o.win.show();
  if (o.init.hasCursorHere) o.win.focus();
}
let finish: Record<number, (r: OverlayResult | null) => void> = {};
export const overlayDone = (wc: number, r: OverlayResult | null) => finish[wc]?.(r);
let last: { display: number; rect: Rect } | null = null;

async function select(req: CaptureRequest, shots: { d: Display; f: Frame }[]) {
  const wins = await native.windows(), here = pointer().d;
  const result = await new Promise<{ d: Display; r: OverlayResult } | null>(done => {
    settle = done;
    for (const { d, f } of shots) {
      const win = open('overlay.html', { ...floating, x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, backgroundColor: '#000000', title: 'WaterMirror Capture' });
      win.setAlwaysOnTop(true, 'screen-saver');
      if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setBounds(d.bounds);
      const list = wins.map(w => ({ ...toDip(w, d), title: w.title, app: w.app })).filter(w => w.x < d.bounds.width && w.y < d.bounds.height && w.x + w.w > 0 && w.y + w.h > 0);
      const id = win.webContents.id;
      overlays.set(id, { win, init: { mode: req.mode, lang: settings().lang, display: { x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height }, scale: f.w / d.bounds.width, w: f.w, h: f.h, pixels: f.data, windows: list, size: req.size, hasCursorHere: d.id === here.id, last: last?.display === d.id ? last.rect : null } });
      finish[id] = r => done(r && { d, r });
      win.on('closed', () => { if (overlays.has(id)) done(null); });
      win.webContents.on('render-process-gone', () => done(null));
    }
    globalShortcut.register('Escape', () => done(null));
  });
  settle = null; finish = {};
  globalShortcut.unregister('Escape');
  const open_ = [...overlays.values()];
  overlays.clear();
  for (const o of open_) if (!o.win.isDestroyed()) o.win.destroy();
  return result;
}

/** Countdown, and the bar with progress and a stop button. The system leaves them out of the picture. */
function hud(d: Display, kind: string, size: { width: number; height: number }, avoid?: Rect) {
  const a = d.workArea;
  let x = a.x + (a.width - size.width) / 2, y = a.y + a.height - size.height - 20;
  if (avoid) {
    x = Math.min(Math.max(a.x + 8, d.bounds.x + avoid.x + avoid.w / 2 - size.width / 2), a.x + a.width - size.width - 8);
    const below = d.bounds.y + avoid.y + avoid.h + 10, above = d.bounds.y + avoid.y - size.height - 10;
    if (below + size.height <= a.y + a.height) y = below; else if (above >= a.y) y = above;
  }
  const w = open(`frame.html#${kind}`, { ...floating, ...size, x: Math.round(x), y: Math.round(y), transparent: true, focusable: kind !== 'count', title: 'WaterMirror Capture' });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setContentProtection(true);
  w.once('ready-to-show', () => w.showInactive());
  huds.add(w);
  w.on('closed', () => huds.delete(w));
  return w;
}
const huds = new Set<BrowserWindow>();
export const ownWindows = () => [...huds];
let stopNow: (() => void) | null = null;
export const stop = () => stopNow?.();
let progress = { text: '', count: 0 };
export const hudState = () => progress;
async function withBar(d: Display, avoid: Rect | undefined, text: string, run: (on: { stopped: () => boolean; count: (n: number) => void; until: Promise<void> }) => Promise<void>) {
  let stopped = false, end = () => {};
  const until = new Promise<void>(r => { end = r; });
  stopNow = () => { stopped = true; end(); };
  progress = { text, count: 0 };
  const bar = hud(d, 'bar', { width: 340, height: 60 }, avoid);
  globalShortcut.register('Escape', stopNow);
  try { await run({ stopped: () => stopped, until, count: n => { progress = { text, count: n }; send(bar, 'progress', progress); } }); }
  finally { stopNow = null; globalShortcut.unregister('Escape'); if (!bar.isDestroyed()) bar.destroy(); }
}
async function countdown(seconds: number) {
  const d = pointer().d, w = hud(d, 'count', { width: 120, height: 120 });
  let cancelled = false;
  globalShortcut.register('Escape', () => { cancelled = true; });
  for (let s = seconds; s > 0 && !cancelled; s--) { progress = { text: '', count: s }; send(w, 'progress', progress); for (let i = 0; i < 10 && !cancelled; i++) await sleep(100); }
  globalShortcut.unregister('Escape');
  if (!w.isDestroyed()) w.destroy();
  await sleep(120);
  return !cancelled;
}

const cursorObject = (at: Point, img: CursorImage | null): Obj => ({
  id: 'cursor', type: 'image', cursor: true, asset: img ? 'cursor.png' : 'builtin:cursor',
  x: at.x - (img?.hx ?? 0), y: at.y - (img?.hy ?? 0), w: img?.w ?? 20, h: img?.h ?? 28,
  style: { stroke: '', fill: '', width: 0, opacity: 1, shadow: false },
});
function store(f: { png: Uint8Array; w: number; h: number }, meta: Partial<Item>, cursor?: { at: Point; img: CursorImage | null } | null) {
  const inside = cursor && cursor.at.x >= 0 && cursor.at.y >= 0 && cursor.at.x < f.w && cursor.at.y < f.h;
  const doc: Partial<Doc> = inside ? { objects: [cursorObject(cursor.at, cursor.img)] } : {}, extra: Record<string, Uint8Array> = {};
  if (inside && cursor.img) {
    const { rgba, w, h } = cursor.img, bgra = Buffer.from(rgba);
    for (let i = 0; i < bgra.length; i += 4) { const a = bgra[i + 3] / 255, r = bgra[i]; bgra[i] = bgra[i + 2] * a; bgra[i + 1] *= a; bgra[i + 2] = r * a; }
    extra['cursor.png'] = nativeImage.createFromBitmap(bgra, { width: w, height: h }).toPNG();
  }
  return library.addImage(f.png, f.w, f.h, { os: osName(), ...meta }, doc, extra);
}

async function scrolling(d: Display, r: Rect, axis: 'x' | 'y', auto: boolean): Promise<Frame | null> {
  const st = new Stitcher(axis === 'y' ? 30000 : 24000), mid = toNative({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, d);
  const k = d.bounds.width / pixels(d).width;
  const text = auto ? t('Desplazando', 'Scrolling') : t('Desplaza la página despacio', 'Scroll the page slowly');
  let lost = 0, same = 0, ticks = 2;
  await withBar(d, { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k }, text, async on => {
    await sleep(250);
    while (!on.stopped()) {
      let f = crop(await grab(d), r);
      if (on.stopped() && st.height) break;
      if (axis === 'x') f = transpose(f);
      const had = st.height, res = st.add(f);
      on.count(st.height);
      if (res === 'full') break;
      if (res === 'same') { if (auto && ++same > 3) break; } else same = 0;
      if (res === 'lost') {
        lost++;
        if (auto && lost > 6) { host.notify(t('El contenido cambió mientras se desplazaba. Se guardó lo capturado hasta ahí.', 'The content changed while scrolling. Everything captured up to that point was saved.')); break; }
      } else lost = 0;
      if (auto) {
        const by = st.height - had;
        if (res === 'moved' && by < f.h * 0.3 && ticks < 12) ticks++;
        if (res === 'moved' && by > f.h * 0.6 && ticks > 1) ticks--;
        if (res === 'lost') { if (lost > 2) { ticks = 1; await native.scroll(mid.x, mid.y, -1, axis); } }
        else if (!await native.scroll(mid.x, mid.y, ticks, axis)) { host.notify(t('Este sistema no permite el desplazamiento automático. Usa la captura panorámica.', 'This system does not allow automatic scrolling. Use the panoramic capture.')); break; }
        await sleep(same ? 300 : 160);
      } else await sleep(60);
    }
  });
  if (!st.height) return null;
  return axis === 'x' ? transpose(st.result()) : st.result();
}

async function steps() {
  const guide: Guide = { v: 1, title: t('Guía paso a paso', 'Step-by-step guide'), intro: '', steps: [] }, files: Record<string, Uint8Array> = {};
  const d = pointer().d;
  let n = 0, chain = Promise.resolve();
  await withBar(d, undefined, t('Cada clic es un paso', 'Each click is a step'), async on => {
    const down = (button: string, at: Point | null) => {
      const p = pointer();
      if (host.owns(screen.getCursorScreenPoint())) return;
      const i = ++n, shot = grab(p.d), el = at ? native.element(at.x, at.y) : Promise.resolve(null);
      chain = chain.then(async () => {
        const f = await shot, e = await el, name = `step${i}.png`;
        files[name] = png(f);
        const verb = button === 'right' ? t('Clic derecho en', 'Right-click') : t('Haz clic en', 'Click');
        const step: GuideStep = { id: `s${i}`, image: name, w: f.w, h: f.h, click: { x: p.x, y: p.y }, title: e?.name ? `${verb} “${e.name}”` : button === 'right' ? t('Clic derecho aquí', 'Right-click here') : t('Haz clic aquí', 'Click here'), note: '' };
        guide.steps.push(step);
        on.count(guide.steps.length);
      }).catch(e => host.notify(String((e as Error).message)));
    };
    mouse.on('down', down);
    const ok = await native.watch(true);
    if (!ok) { host.notify(t('Este sistema no permite registrar los clics.', 'This system does not allow recording clicks.')); }
    else await on.until;
    mouse.off('down', down);
    await native.watch(false);
    await chain;
  });
  if (!guide.steps.length) return null;
  const it = library.blank('guide', { title: guide.title, w: guide.steps[0].w, h: guide.steps[0].h, os: osName(), mode: 'steps' });
  for (const [name, data] of Object.entries(files)) writeSafe(library.filePath(it.id, name), data);
  writeSafe(library.filePath(it.id, 'guide.json'), JSON.stringify(guide));
  return library.put(it);
}

let busy = false;
export const isBusy = () => busy;
export async function capture(req: CaptureRequest): Promise<Item | null> {
  if (busy) { settle?.(null); return null; }
  busy = true;
  const after = req.after ?? settings().after;
  let restore = () => {}, item: Item | null = null;
  try {
    if (req.mode === 'webcam') { host.webcam(); return null; }
    restore = await host.hide();
    if (req.delay && !await countdown(req.delay)) return null;
    if (req.mode === 'steps') { item = await steps(); if (item) host.opened(item, 'editor'); return item; }
    const at = pointer(), wantCursor = req.cursor ?? settings().cursor;
    const img = wantCursor ? native.cursor() : Promise.resolve(null);
    const only = req.mode === 'full' ? at.d : req.mode === 'last' && last ? screen.getAllDisplays().find(d => d.id === last!.display) ?? null : null;
    const shots = await Promise.all((only ? [only] : screen.getAllDisplays()).map(async d => ({ d, f: await grab(d) })));
    let d: Display, r: OverlayResult;
    if (only) {
      const { f } = shots[0], part = req.mode === 'last' ? crop(f, last!.rect) : f;
      d = only; r = { action: 'image', rect: req.mode === 'last' ? last!.rect : { x: 0, y: 0, w: f.w, h: f.h }, png: png(part), w: part.w, h: part.h };
    } else {
      const got = await select(req.mode === 'last' ? { ...req, mode: 'region' } : req, shots);
      if (!got) return null;
      ({ d, r } = got);
    }
    if (r.action === 'color') return null;
    last = { display: d.id, rect: r.rect };
    const meta: Partial<Item> = { app: r.app, source: r.title, mode: req.mode };
    if (r.action === 'video') {
      const p = pixels(d);
      host.record({ sourceId: (await source(d)).id, rect: r.rect, display: { x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height }, scale: p.width / d.bounds.width, full: r.rect.w >= p.width && r.rect.h >= p.height, title: r.title });
      restore = () => {};
      return null;
    }
    if (r.action === 'text') { host.text(r.png!); return null; }
    if (r.action === 'scroll' || r.action === 'panoramic') {
      const f = await scrolling(d, r.rect, req.axis ?? 'y', r.action === 'scroll');
      if (f) item = store({ png: png(f), w: f.w, h: f.h }, meta);
    } else if (r.action === 'timelapse') {
      const every = Math.max(1, req.every ?? 5) * 1000, k = d.bounds.width / pixels(d).width, q = r.rect;
      await withBar(d, { x: q.x * k, y: q.y * k, w: q.w * k, h: q.h * k }, t(`Una captura cada ${every / 1000} s`, `One capture every ${every / 1000} s`), async on => {
        // The selection has just closed: what was under it needs a moment to paint again.
        await sleep(300);
        for (let i = 1; !on.stopped() && i <= (req.count ?? 1000); i++) {
          const f = crop(await grab(d), q);
          if (item) host.opened(item, 'library');
          item = store({ png: png(f), w: f.w, h: f.h }, { ...meta, tags: ['time-lapse'] });
          on.count(i);
          if (i < (req.count ?? 1000)) await Promise.race([sleep(every), on.until]);
        }
      });
    } else {
      const here = at.d.id === d.id && wantCursor && req.mode !== 'multi' && req.mode !== 'freehand';
      item = store({ png: r.png!, w: r.w!, h: r.h! }, meta, here ? { at: { x: at.x - r.rect.x, y: at.y - r.rect.y }, img: await img } : null);
    }
    if (item) host.opened(item, after);
    return item;
  } catch (e) {
    host.notify(String((e as Error).message));
    return null;
  } finally { busy = false; if (!item || after !== 'editor') restore(); }
}
