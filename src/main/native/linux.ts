import koffi from 'koffi';
import type { NativeWindow, Point } from '../../shared/types';
import type { NativeApi } from './api';

/** X11 only. Under Wayland no program may read other windows, so the app works without this. */
export function linux(): NativeApi {
  if (!process.env.DISPLAY) throw new Error('no X11 display');
  const x = koffi.load('libX11.so.6');
  const dpy = x.func('void *XOpenDisplay(void *name)')(null) as bigint | null;
  if (!dpy) throw new Error('cannot open the X11 display');
  // By default Xlib ends the process when a window closes between two calls.
  const OnError = koffi.proto('int XErrorHandler(void *d, void *e)');
  x.func('void *XSetErrorHandler(XErrorHandler *h)')(koffi.register(() => 0, koffi.pointer(OnError)));
  const root = x.func('ulong XDefaultRootWindow(void *d)')(dpy) as number;
  const XInternAtom = x.func('ulong XInternAtom(void *d, const char *n, int only)');
  const XGetWindowProperty = x.func('int XGetWindowProperty(void *d, ulong w, ulong p, long off, long len, int del, ulong type, _Out_ ulong *rt, _Out_ int *rf, _Out_ ulong *n, _Out_ ulong *after, _Out_ void **data)');
  const XFree = x.func('int XFree(void *p)');
  const XGetGeometry = x.func('int XGetGeometry(void *d, ulong w, _Out_ ulong *root, _Out_ int *x, _Out_ int *y, _Out_ uint *w2, _Out_ uint *h, _Out_ uint *b, _Out_ uint *depth)');
  const XTranslate = x.func('int XTranslateCoordinates(void *d, ulong src, ulong dst, int x, int y, _Out_ int *ox, _Out_ int *oy, _Out_ ulong *child)');
  const XQueryPointer = x.func('int XQueryPointer(void *d, ulong w, _Out_ ulong *r, _Out_ ulong *c, _Out_ int *rx, _Out_ int *ry, _Out_ int *wx, _Out_ int *wy, _Out_ uint *mask)');
  const XFlush = x.func('int XFlush(void *d)');
  const XWarpPointer = x.func('int XWarpPointer(void *d, ulong s, ulong dst, int sx, int sy, uint sw, uint sh, int x, int y)');
  const atom = (n: string) => XInternAtom(dpy, n, 0) as number;
  const [LIST, NAME, WM_NAME, WM_CLASS, STATE, HIDDEN] = ['_NET_CLIENT_LIST_STACKING', '_NET_WM_NAME', 'WM_NAME', 'WM_CLASS', '_NET_WM_STATE', '_NET_WM_STATE_HIDDEN'].map(atom);
  const prop = (w: number, p: number, long: boolean) => {
    const rt = [0], rf = [0], n = [0], after = [0], data = [null] as (bigint | null)[];
    if (XGetWindowProperty(dpy, w, p, 0, 4096, 0, 0, rt, rf, n, after, data) !== 0 || !data[0]) return null;
    const count = Number(n[0]);
    const bytes = count ? new Uint8Array(koffi.decode(data[0], koffi.array('uint8_t', count * (long ? 8 : 1), 'Typed')) as Uint8Array) : new Uint8Array();
    XFree(data[0]);
    return bytes;
  };
  const longs = (b: Uint8Array | null) => b ? [...new BigUint64Array(b.buffer)].map(Number) : [];
  const text = (b: Uint8Array | null) => b ? Buffer.from(b).toString('utf8') : '';
  const pointer = () => {
    const a = [0], b = [0], rx = [0], ry = [0], wx = [0], wy = [0], m = [0];
    return XQueryPointer(dpy, root, a, b, rx, ry, wx, wy, m) ? { x: rx[0], y: ry[0], mask: m[0] } : null;
  };
  let fake: ((d: bigint, b: number, down: number, delay: number) => number) | null = null;
  try { fake = koffi.load('libXtst.so.6').func('int XTestFakeButtonEvent(void *d, uint b, int down, ulong delay)'); } catch { /* without it there is no automatic scrolling */ }
  return {
    windows: () => {
      const out: NativeWindow[] = [];
      for (const w of longs(prop(root, LIST, true)).reverse()) {
        if (longs(prop(w, STATE, true)).includes(HIDDEN)) continue;
        const r = [0], gx = [0], gy = [0], gw = [0], gh = [0], b = [0], d = [0], ox = [0], oy = [0], c = [0];
        if (!XGetGeometry(dpy, w, r, gx, gy, gw, gh, b, d) || !XTranslate(dpy, w, root, 0, 0, ox, oy, c)) continue;
        out.push({ id: String(w), title: text(prop(w, NAME, false) ?? prop(w, WM_NAME, false)), app: text(prop(w, WM_CLASS, false)).split('\0')[1] ?? '', x: ox[0], y: oy[0], w: gw[0], h: gh[0] });
      }
      return out;
    },
    cursor: () => null,
    scroll: (px, py, ticks, axis) => {
      if (!fake) return false;
      XWarpPointer(dpy, 0, root, 0, 0, 0, 0, px, py);
      const b = axis === 'y' ? (ticks > 0 ? 5 : 4) : (ticks > 0 ? 7 : 6);
      for (let i = 0; i < Math.abs(ticks); i++) { fake(dpy, b, 1, 0); fake(dpy, b, 0, 0); }
      XFlush(dpy);
      return true;
    },
    buttons: () => { const m = pointer()?.mask ?? 0; return (m & 0x100 ? 1 : 0) | (m & 0x400 ? 2 : 0); },
    position: (): Point | null => { const p = pointer(); return p && { x: p.x, y: p.y }; },
    element: () => null,
  };
}
