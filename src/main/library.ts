import { shell } from 'electron';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { cp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isId, newId } from '../shared/names';
import { NO_FX, type Doc, type Item } from '../shared/types';
import { settings, writeSafe } from './settings';

/** One folder per capture: item.json, doc.json, the original pixels and a flattened preview. */
const items = new Map<string, Item>();
let loadedFrom = '';
export const changes = new EventEmitter();
const root = () => settings().libraryDir;
const SAFE = /^[\w-]+\.(png|jpg|webp|mp4|webm|json)$/;
export function filePath(id: string, name: string) {
  if (!isId(id) || !SAFE.test(name)) throw new Error('invalid library path');
  return path.join(root(), id, name);
}
function load() {
  if (loadedFrom === root()) return;
  items.clear();
  loadedFrom = root();
  mkdirSync(root(), { recursive: true });
  for (const id of readdirSync(root())) {
    if (!isId(id)) continue;
    try {
      const it = JSON.parse(readFileSync(path.join(root(), id, 'item.json'), 'utf8')) as Item;
      if (it.id === id) items.set(id, { ...it, tags: Array.isArray(it.tags) ? it.tags : [] });
    } catch { /* an unfinished item: the recovery step looks at it */ }
  }
}
export const list = () => { load(); return [...items.values()].sort((a, b) => b.created - a.created); };
export const get = (id: string) => { load(); return items.get(id) ?? null; };
export function put(item: Item, notify = true) {
  load();
  items.set(item.id, item);
  writeSafe(filePath(item.id, 'item.json'), JSON.stringify(item));
  if (notify) changes.emit('change');
  return item;
}
export function patch(id: string, p: Partial<Item>) {
  const it = get(id);
  if (!it) return null;
  return put({ ...it, ...p, id, updated: p.updated ?? it.updated });
}
export function blank(type: Item['type'], p: Partial<Item> = {}): Item {
  const now = Date.now();
  return { id: newId(now), type, title: '', created: now, updated: now, tags: [], favorite: false, w: 0, h: 0, ...p };
}
export const emptyDoc = (w: number, h: number, base: string | null): Doc => ({ v: 1, w, h, base, bg: '', objects: [], fx: structuredClone(NO_FX) });
/** Stores a new image capture. `extra` holds more pictures by name, such as the pointer. */
export function addImage(png: Uint8Array, w: number, h: number, p: Partial<Item>, doc?: Partial<Doc>, extra: Record<string, Uint8Array> = {}) {
  const it = blank('image', { ...p, w, h });
  writeSafe(filePath(it.id, 'base.png'), png);
  for (const [name, data] of Object.entries(extra)) writeSafe(filePath(it.id, name), data);
  writeSafe(filePath(it.id, 'doc.json'), JSON.stringify({ ...emptyDoc(w, h, 'base.png'), ...doc }));
  return put(it);
}
export function write(id: string, name: string, data: Uint8Array | string) {
  if (!get(id)) throw new Error('unknown item');
  writeSafe(filePath(id, name), data);
}
export const readJson = async (id: string, name: string) => JSON.parse(await readFile(filePath(id, name), 'utf8')) as unknown;
/** Removes pictures that no longer appear in the saved document. */
export function prune(id: string, keep: string[]) {
  const dir = path.dirname(filePath(id, 'item.json')), used = new Set([...keep, 'preview.png', 'thumb.jpg']);
  for (const f of readdirSync(dir)) if (/\.(png|jpg|webp)$/.test(f) && !used.has(f)) rmSync(path.join(dir, f), { force: true });
}
export async function remove(ids: string[]) {
  for (const id of ids) {
    if (!isId(id) || !get(id)) continue;
    const dir = path.join(root(), id);
    // The trash of the system keeps a way back.
    if (existsSync(dir)) await shell.trashItem(dir).catch(() => rmSync(dir, { recursive: true, force: true }));
    items.delete(id);
  }
  changes.emit('change');
}
export async function duplicate(id: string) {
  const it = get(id);
  if (!it) return null;
  const copy = { ...it, id: newId(), created: Date.now(), updated: Date.now() };
  await cp(path.join(root(), id), path.join(root(), copy.id), { recursive: true });
  return put(copy);
}
export const size = (id: string, name: string) => statSync(filePath(id, name)).size;
/** Recordings that were cut short by a crash or a power failure. */
export function unfinished() {
  load();
  return readdirSync(root()).filter(id => isId(id) && !items.has(id)).flatMap(id => {
    const f = path.join(root(), id, 'raw.mp4');
    return existsSync(f) && statSync(f).size > 4096 ? [id] : [];
  });
}
export const reload = () => { loadedFrom = ''; load(); changes.emit('change'); };
