// A click of the system, in its own process: node test/e2e/click.mjs <x> <y>
import koffi from 'koffi';
const [x, y] = process.argv.slice(2).map(Number), wait = () => new Promise(r => setTimeout(r, 90));
if (process.platform === 'win32') {
  const u = koffi.load('user32.dll');
  try { u.func('int __stdcall SetProcessDpiAwarenessContext(intptr_t v)')(-4); } catch { /* old system */ }
  u.func('int __stdcall SetCursorPos(int x, int y)')(x, y);
  const m = u.func('void __stdcall mouse_event(uint32 f, uint32 x, uint32 y, uint32 d, uintptr_t e)');
  await wait(); m(2, 0, 0, 0, 0); await wait(); m(4, 0, 0, 0, 0);
} else {
  const X = koffi.load('libX11.so.6'), T = koffi.load('libXtst.so.6'), d = X.func('void *XOpenDisplay(void *n)')(null), b = T.func('int XTestFakeButtonEvent(void *d, uint b, int down, ulong t)'), f = X.func('int XFlush(void *d)');
  T.func('int XTestFakeMotionEvent(void *d, int s, int x, int y, ulong t)')(d, -1, x, y, 0);
  f(d); await wait(); b(d, 1, 1, 0); f(d); await wait(); b(d, 1, 0, 0); f(d);
}
