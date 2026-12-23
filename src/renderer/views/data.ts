import { useSyncExternalStore } from 'react';
import { getLang } from '../../shared/i18n';
import type { Item } from '../../shared/types';
import { call, libUrl, on } from '../bridge';

let items: Item[] = [];
const subs = new Set<() => void>();
export async function refresh() { items = await call<Item[]>('lib:list'); subs.forEach(f => f()); return items; }
export const allItems = () => items;
export const useItems = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => items);
export const watch = () => on('library', () => void refresh());
export const thumb = (i: Item) => libUrl(i.id, 'thumb.jpg', i.updated);
export const titleOf = (i: Item) => i.title || i.source || i.app || new Date(i.created).toLocaleString(getLang());
