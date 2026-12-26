import { utilityProcess, type UtilityProcess } from 'electron';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { NativeWindow, Point } from '../../shared/types';
import type { CursorImage, ElementInfo } from './api';

let child: UtilityProcess | null = null, seq = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
/** Emits `down` and `up` with the button and the position while `native.watch(true)` is on. */
export const mouse = new EventEmitter();
function start() {
  const c = utilityProcess.fork(path.join(import.meta.dirname, 'helper.js'), [], { serviceName: 'WaterMirror Capture native helper' });
  c.on('message', (m: { id?: number; result?: unknown; error?: string; event?: string; button?: string; at?: Point | null }) => {
    if (m.event) { mouse.emit(m.event, m.button, m.at); return; }
    const w = waiting.get(m.id!);
    waiting.delete(m.id!);
    if (m.error) w?.fail(new Error(m.error)); else w?.ok(m.result);
  });
  c.on('exit', () => {
    if (child === c) child = null;
    for (const w of waiting.values()) w.fail(new Error('native helper stopped'));
    waiting.clear();
  });
  return c;
}
function call<T>(op: string, fallback: T, ...args: unknown[]): Promise<T> {
  return new Promise<T>(done => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); done(fallback); }, 5000);
    waiting.set(id, { ok: v => { clearTimeout(timer); done(v as T); }, fail: e => { clearTimeout(timer); console.warn(`native ${op}:`, e.message); done(fallback); } });
    try { (child ??= start()).postMessage({ id, op, args }); } catch (e) { waiting.get(id)?.fail(e as Error); waiting.delete(id); }
  });
}
/** Every call answers with a neutral value when the system does not support it. */
export const native = {
  status: () => call('status', 'no answer'),
  windows: () => call<NativeWindow[]>('windows', []),
  cursor: () => call<CursorImage | null>('cursor', null),
  scroll: (x: number, y: number, ticks: number, axis: 'x' | 'y') => call('scroll', false, Math.round(x), Math.round(y), ticks, axis),
  element: (x: number, y: number) => call<ElementInfo | null>('element', null, Math.round(x), Math.round(y)),
  watch: (on: boolean) => call('watch', false, on),
  stop: () => { child?.kill(); child = null; },
};
