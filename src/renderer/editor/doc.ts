import { useCallback, useEffect, useRef, useState } from 'react';
import type { Doc, Item, Obj, ObjType, Settings, Style } from '../../shared/types';
import { NO_FX } from '../../shared/types';
import { call } from '../bridge';
import { Assets, bytes, canvas, context, pngOf, toBlob } from '../engine/assets';
import { renderFinal, textHeight } from '../engine/draw';
import { failed } from '../ui/kit';

export const uid = () => Math.random().toString(36).slice(2, 10);
export const used = (d: Doc) => [d.base, ...d.objects.map(o => o.asset)].filter((a): a is string => !!a && !a.startsWith('builtin:'));
export async function thumbOf(c: HTMLCanvasElement) {
  const k = Math.min(1, 480 / c.width, 720 / c.height), s = canvas(c.width * k, c.height * k), q = context(s);
  q.fillStyle = '#fff'; q.fillRect(0, 0, s.width, s.height); q.imageSmoothingQuality = 'high'; q.drawImage(c, 0, 0, s.width, s.height);
  return bytes(await toBlob(s, 'image/jpeg', 0.86));
}
/** Saves the document with its flattened picture, which the library, the clipboard and dragging use. */
export async function store(id: string, doc: Doc, assets: Assets, touch = true) {
  const names = used(doc);
  await assets.flush(names);
  const c = renderFinal(doc, assets);
  await call('lib:write', id, 'doc.json', JSON.stringify(doc));
  await call('lib:write', id, 'preview.png', await pngOf(c));
  await call('lib:write', id, 'thumb.jpg', await thumbOf(c));
  await call('lib:patch', id, { w: c.width, h: c.height, ...(touch ? { updated: Date.now() } : {}) });
  return c;
}
export async function loadDoc(id: string) {
  const raw = await call<Partial<Doc>>('lib:json', id, 'doc.json'), assets = new Assets(id);
  const doc: Doc = { v: 1, w: raw.w ?? 1, h: raw.h ?? 1, base: raw.base ?? null, bg: raw.bg ?? '', objects: Array.isArray(raw.objects) ? raw.objects : [], fx: { ...NO_FX, ...raw.fx, edges: { ...NO_FX.edges, ...raw.fx?.edges } } };
  await assets.load(used(doc));
  return { doc, assets };
}
/** The document being edited, with undo and automatic saving. */
export function useDoc(item: Item) {
  const [doc, setDoc] = useState<Doc | null>(null), [assets, setAssets] = useState<Assets | null>(null), [marks, setMarks] = useState({ undo: false, redo: false });
  const now = useRef<Doc | null>(null), past = useRef<Doc[]>([]), future = useRef<Doc[]>([]), base = useRef<Doc | null>(null), timer = useRef(0), saving = useRef<Promise<unknown>>(Promise.resolve()), dirty = useRef(false), store_ = useRef<Assets | null>(null);
  const save = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current || !now.current || !store_.current) return saving.current;
    dirty.current = false;
    const d = now.current, a = store_.current;
    saving.current = saving.current.then(() => store(item.id, d, a)).catch(e => { dirty.current = true; failed(e); });
    return saving.current;
  }, [item.id]);
  useEffect(() => {
    let live = true;
    loadDoc(item.id).then(r => { if (!live) return; now.current = r.doc; store_.current = r.assets; setAssets(r.assets); setDoc(r.doc); }, failed);
    return () => {
      live = false;
      void save().then(() => { if (now.current) return call('lib:prune', item.id, used(now.current)); }).catch(() => {});
    };
  }, [item.id, save]);
  const show = useCallback((d: Doc) => { now.current = d; setDoc(d); dirty.current = true; clearTimeout(timer.current); timer.current = window.setTimeout(() => void save(), 900); setMarks({ undo: past.current.length > 0, redo: future.current.length > 0 }); }, [save]);
  /** Changes the document. Live changes, such as a drag, join into one undo step until `commit`. */
  const change = useCallback((f: (d: Doc) => Doc, live = false) => {
    const d = now.current;
    if (!d) return;
    const next = f(d);
    if (next === d) return;
    if (live) base.current ??= d; else { past.current.push(base.current ?? d); base.current = null; if (past.current.length > 200) past.current.shift(); future.current = []; }
    show(next);
  }, [show]);
  const commit = useCallback(() => { if (base.current && base.current !== now.current) { past.current.push(base.current); future.current = []; setMarks({ undo: true, redo: false }); } base.current = null; }, []);
  const travel = useCallback((from: Doc[], to: Doc[]) => { commit(); const d = from.pop(); if (!d || !now.current) return; to.push(now.current); show(d); }, [commit, show]);
  const undo = useCallback(() => { commit(); travel(past.current, future.current); }, [commit, travel]), redo = useCallback(() => travel(future.current, past.current), [travel]);
  return { doc, assets, now, change, commit, undo, redo, marks, save };
}
export const update = (ids: string[], f: (o: Obj) => Partial<Obj>) => (d: Doc): Doc => ({ ...d, objects: d.objects.map(o => ids.includes(o.id) ? fit({ ...o, ...f(o) }) : o) });
/** Text boxes grow with their content. */
export const fit = (o: Obj): Obj => o.type === 'text' ? { ...o, h: textHeight(o) } : o.type === 'callout' ? { ...o, h: Math.max(o.h, textHeight(o)) } : o;

export type Tool = 'select' | ObjType | 'crop' | 'cut' | 'move' | 'erase' | 'fill' | 'words';
const S = (p: Partial<Style>): Style => ({ stroke: '#e5341d', fill: '', width: 5, opacity: 1, shadow: false, ...p });
/** Sizes follow the picture, so that an arrow looks right on a small crop and on a 4K screen. */
export function starting(w: number): Record<ObjType, Style> {
  const k = Math.max(0.7, Math.min(2.2, w / 1300));
  return {
    arrow: S({ width: Math.round(6 * k), head: 'end', shadow: true }), line: S({ width: Math.round(4 * k), head: 'none' }), rect: S({ width: Math.round(4 * k), radius: 6 }), ellipse: S({ width: Math.round(4 * k) }), shape: S({ width: 0, fill: '#f2a007' }), pen: S({ width: Math.round(5 * k) }),
    highlight: S({ stroke: '#ffe14d', width: Math.round(22 * k), opacity: 1 }), text: S({ size: Math.round(24 * k), bold: true, width: 0 }), callout: S({ fill: '#e5341d', stroke: '#ffffff', width: 2, size: Math.round(20 * k), shadow: true, radius: 12 }), step: S({ width: 2, stroke: '#ffffff', fill: '#e5341d', shadow: true, size: Math.round(40 * k) }),
    stamp: S({ width: 0, size: Math.round(64 * k) }), blur: S({ width: 0 }), magnify: S({ width: 4, stroke: '#ffffff' }), spotlight: S({ width: 0, opacity: 0.6 }), image: S({ width: 0 }),
  };
}
export const paletteOf = (s: Settings) => s.palette;
