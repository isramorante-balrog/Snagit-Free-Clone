// Runs in its own process: if a system call fails badly, the app stays open and starts another helper.
import type { NativeWindow } from '../../shared/types';
import type { CursorImage, ElementInfo, NativeApi } from './api';
import { linux } from './linux';
import { mac } from './mac';
import { windows } from './windows';

const none: NativeApi = { windows: () => [], cursor: () => null, scroll: () => false, buttons: () => 0, position: () => null, element: () => null };
let api: NativeApi = none, why = '';
try { api = process.platform === 'win32' ? windows() : process.platform === 'darwin' ? mac() : linux(); } catch (e) { why = String(e); }

type Call = { id: number; op: string; args: unknown[] };
const port = process.parentPort;
let timer: NodeJS.Timeout | null = null;
const ops: Record<string, (...a: never[]) => unknown> = {
  status: () => why,
  windows: (): NativeWindow[] => api.windows(),
  cursor: (): CursorImage | null => api.cursor(),
  scroll: (x: number, y: number, ticks: number, axis: 'x' | 'y') => api.scroll(x, y, ticks, axis),
  element: (x: number, y: number): ElementInfo | null => api.element(x, y),
  watch: (on: boolean) => {
    if (timer) clearInterval(timer);
    timer = null;
    if (!on) return true;
    let before = api.buttons();
    timer = setInterval(() => {
      const now = api.buttons(), pressed = now & ~before, released = before & ~now;
      before = now;
      if (pressed) port.postMessage({ event: 'down', button: pressed & 1 ? 'left' : 'right', at: api.position() });
      if (released) port.postMessage({ event: 'up', button: released & 1 ? 'left' : 'right', at: api.position() });
    }, 12);
    return true;
  },
};
port.on('message', ({ data }: { data: Call }) => {
  try { port.postMessage({ id: data.id, result: ops[data.op](...data.args as never[]) }); }
  catch (e) { port.postMessage({ id: data.id, error: String(e) }); }
});
