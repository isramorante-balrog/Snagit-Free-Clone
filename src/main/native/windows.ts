import koffi from 'koffi';
import type { NativeWindow, Point } from '../../shared/types';
import type { CursorImage, ElementInfo, NativeApi } from './api';

type P = bigint;
export function windows(): NativeApi {
  const user = koffi.load('user32.dll'), gdi = koffi.load('gdi32.dll'), dwm = koffi.load('dwmapi.dll'), kernel = koffi.load('kernel32.dll'), ole = koffi.load('ole32.dll'), aut = koffi.load('oleaut32.dll');
  koffi.struct('POINT', { x: 'long', y: 'long' });
  koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
  koffi.struct('CURSORINFO', { cbSize: 'uint32', flags: 'uint32', hCursor: 'void *', pt: 'POINT' });
  koffi.struct('ICONINFO', { fIcon: 'int', xHotspot: 'uint32', yHotspot: 'uint32', hbmMask: 'void *', hbmColor: 'void *' });
  koffi.struct('BITMAPINFOHEADER', { biSize: 'uint32', biWidth: 'long', biHeight: 'long', biPlanes: 'uint16', biBitCount: 'uint16', biCompression: 'uint32', biSizeImage: 'uint32', biXPelsPerMeter: 'long', biYPelsPerMeter: 'long', biClrUsed: 'uint32', biClrImportant: 'uint32' });
  const fn = (lib: ReturnType<typeof koffi.load>, def: string) => lib.func(def);

  try { fn(user, 'void * __stdcall SetThreadDpiAwarenessContext(intptr_t v)')(-4); } catch { /* Windows 8.1 or older */ }
  const GetTopWindow = fn(user, 'void * __stdcall GetTopWindow(void *h)');
  const GetWindow = fn(user, 'void * __stdcall GetWindow(void *h, uint32 cmd)');
  const IsWindowVisible = fn(user, 'int __stdcall IsWindowVisible(void *h)');
  const IsIconic = fn(user, 'int __stdcall IsIconic(void *h)');
  const GetWindowTextW = fn(user, 'int __stdcall GetWindowTextW(void *h, _Out_ uint16_t *buf, int max)');
  const GetClassNameW = fn(user, 'int __stdcall GetClassNameW(void *h, _Out_ uint16_t *buf, int max)');
  const GetWindowLongW = fn(user, 'long __stdcall GetWindowLongW(void *h, int i)');
  const GetWindowRect = fn(user, 'int __stdcall GetWindowRect(void *h, _Out_ RECT *r)');
  const GetWindowThreadProcessId = fn(user, 'uint32 __stdcall GetWindowThreadProcessId(void *h, _Out_ uint32 *pid)');
  const DwmRect = dwm.func('__stdcall', 'DwmGetWindowAttribute', 'int32', ['void *', 'uint32', koffi.out(koffi.pointer('RECT')), 'uint32']);
  const DwmInt = dwm.func('__stdcall', 'DwmGetWindowAttribute', 'int32', ['void *', 'uint32', koffi.out(koffi.pointer('uint32')), 'uint32']);
  const OpenProcess = fn(kernel, 'void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)');
  const CloseHandle = fn(kernel, 'int __stdcall CloseHandle(void *h)');
  const QueryName = fn(kernel, 'int __stdcall QueryFullProcessImageNameW(void *h, uint32 flags, _Out_ uint16_t *buf, _Inout_ uint32 *size)');
  const GetCursorInfo = fn(user, 'int __stdcall GetCursorInfo(_Inout_ CURSORINFO *ci)');
  const GetIconInfo = fn(user, 'int __stdcall GetIconInfo(void *h, _Out_ ICONINFO *ii)');
  const DrawIconEx = fn(user, 'int __stdcall DrawIconEx(void *dc, int x, int y, void *icon, int w, int h, uint32 step, void *brush, uint32 flags)');
  const CreateCompatibleDC = fn(gdi, 'void * __stdcall CreateCompatibleDC(void *dc)');
  const DeleteDC = fn(gdi, 'int __stdcall DeleteDC(void *dc)');
  const SelectObject = fn(gdi, 'void * __stdcall SelectObject(void *dc, void *o)');
  const DeleteObject = fn(gdi, 'int __stdcall DeleteObject(void *o)');
  const GdiFlush = fn(gdi, 'int __stdcall GdiFlush()');
  const CreateDIBSection = fn(gdi, 'void * __stdcall CreateDIBSection(void *dc, BITMAPINFOHEADER *bi, uint32 usage, _Out_ void **bits, void *section, uint32 offset)');
  const PatBlt = fn(gdi, 'int __stdcall PatBlt(void *dc, int x, int y, int w, int h, uint32 op)');
  const GetSystemMetrics = fn(user, 'int __stdcall GetSystemMetrics(int i)');
  const SetCursorPos = fn(user, 'int __stdcall SetCursorPos(int x, int y)');
  const GetCursorPos = fn(user, 'int __stdcall GetCursorPos(_Out_ POINT *p)');
  const mouse_event = fn(user, 'void __stdcall mouse_event(uint32 flags, uint32 dx, uint32 dy, uint32 data, uintptr_t extra)');
  const GetAsyncKeyState = fn(user, 'int16 __stdcall GetAsyncKeyState(int key)');

  const wide = (n: number, buf: Uint16Array) => String.fromCharCode(...buf.subarray(0, Math.max(0, n)));
  const apps = new Map<number, string>();
  const appOf = (pid: number) => {
    let name = apps.get(pid);
    if (name !== undefined) return name;
    name = '';
    const h = OpenProcess(0x1000, 0, pid) as P;
    if (h) {
      const buf = new Uint16Array(1024), size = [1024];
      if (QueryName(h, 0, buf, size)) name = wide(size[0], buf).split('\\').pop()!.replace(/\.exe$/i, '');
      CloseHandle(h);
    }
    if (apps.size > 500) apps.clear();
    apps.set(pid, name);
    return name;
  };

  const list = (): NativeWindow[] => {
    const out: NativeWindow[] = [], seen = new Set<P>();
    const buf = new Uint16Array(512);
    for (let h = GetTopWindow(null) as P; h && !seen.has(h) && seen.size < 5000; h = GetWindow(h, 2) as P) {
      seen.add(h);
      if (!IsWindowVisible(h) || IsIconic(h)) continue;
      const cloaked = [0];
      if (DwmInt(h, 14, cloaked, 4) === 0 && cloaked[0]) continue;
      if (GetWindowLongW(h, -20) & 0x20) continue; // Lets clicks through, so nobody can point at it.
      const cls = wide(GetClassNameW(h, buf, 512), buf);
      if (cls === 'Progman' || cls === 'WorkerW') continue;
      const r = {} as { left: number; top: number; right: number; bottom: number };
      if (DwmRect(h, 9, r, 16) !== 0 && !GetWindowRect(h, r)) continue;
      const w = r.right - r.left, hh = r.bottom - r.top;
      if (w < 8 || hh < 8) continue;
      const pid = [0];
      GetWindowThreadProcessId(h, pid);
      out.push({ id: String(h), title: wide(GetWindowTextW(h, buf, 512), buf), app: appOf(pid[0]), x: r.left, y: r.top, w, h: hh });
    }
    return out;
  };

  const cursor = (): CursorImage | null => {
    const ci = { cbSize: koffi.sizeof('CURSORINFO'), flags: 0, hCursor: null as P | null, pt: { x: 0, y: 0 } };
    if (!GetCursorInfo(ci) || !(ci.flags & 1) || !ci.hCursor) return null;
    const ii = {} as { xHotspot: number; yHotspot: number; hbmMask: P; hbmColor: P };
    if (!GetIconInfo(ci.hCursor, ii)) return null;
    if (ii.hbmMask) DeleteObject(ii.hbmMask);
    if (ii.hbmColor) DeleteObject(ii.hbmColor);
    const size = Math.max(32, GetSystemMetrics(13)), dc = CreateCompatibleDC(null) as P;
    const head = { biSize: 40, biWidth: size, biHeight: -size, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0 };
    const bits = [null] as (P | null)[];
    const bmp = CreateDIBSection(dc, head, 0, bits, null, 0) as P;
    if (!bmp || !bits[0]) { DeleteDC(dc); return null; }
    const old = SelectObject(dc, bmp) as P;
    // Drawing on black and on white gives the transparency of every kind of pointer.
    const paint = (v: number) => {
      PatBlt(dc, 0, 0, size, size, v ? 0xFF0062 : 0x42);
      DrawIconEx(dc, 0, 0, ci.hCursor, 0, 0, 0, null, 3);
      GdiFlush();
      // Electron forbids views over foreign memory, so the pixels are copied.
      return new Uint8Array(koffi.decode(bits[0], koffi.array('uint8_t', size * size * 4, 'Typed')) as Uint8Array);
    };
    const k = paint(0), wht = paint(255);
    SelectObject(dc, old); DeleteObject(bmp); DeleteDC(dc);
    const rgba = new Uint8Array(size * size * 4);
    let any = false;
    for (let i = 0; i < rgba.length; i += 4) {
      const alpha = Math.max(0, Math.min(255, 255 - (wht[i + 1] - k[i + 1])));
      if (!alpha) continue;
      any = true;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.min(255, Math.round(k[i + 2 - c] * 255 / alpha));
      rgba[i + 3] = alpha;
    }
    return any ? { w: size, h: size, hx: ii.xHotspot, hy: ii.yHotspot, rgba } : null;
  };

  // UI Automation, called through its COM interface. It gives the name of the button that was clicked.
  let uia: P | null | undefined;
  const slot = (o: P, i: number) => koffi.decode(koffi.decode(o, 'void *') as P, i * 8, 'void *') as P;
  const Release = koffi.proto('uint32 __stdcall ComRelease(void *self)');
  const FromPoint = koffi.proto('int32 __stdcall UiaFromPoint(void *self, POINT p, _Out_ void **out)');
  const GetStr = koffi.proto('int32 __stdcall UiaGetStr(void *self, _Out_ void **out)');
  const GetInt = koffi.proto('int32 __stdcall UiaGetInt(void *self, _Out_ int32 *out)');
  const GetRect = koffi.proto('int32 __stdcall UiaGetRect(void *self, _Out_ RECT *out)');
  const SysFreeString = fn(aut, 'void __stdcall SysFreeString(void *s)');
  const guid = (s: string) => {
    const h = s.replace(/-/g, ''), b = Buffer.from(h, 'hex');
    b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse();
    return b;
  };
  const TYPES: Record<number, string> = { 50000: 'button', 50002: 'checkbox', 50003: 'combo', 50004: 'field', 50005: 'link', 50007: 'item', 50011: 'menu', 50013: 'radio', 50019: 'tab', 50020: 'text', 50024: 'item', 50030: 'field', 50031: 'button' };
  const element = (x: number, y: number): ElementInfo | null => {
    if (uia === undefined) {
      uia = null;
      fn(ole, 'int32 __stdcall CoInitializeEx(void *r, uint32 mode)')(null, 0);
      const out = [null] as (P | null)[];
      const hr = fn(ole, 'int32 __stdcall CoCreateInstance(void *clsid, void *outer, uint32 ctx, void *iid, _Out_ void **out)')(guid('ff48dba4-60ef-4201-aa87-54103eef594e'), null, 1, guid('30cbe57d-d9d0-452a-ab13-7ac5ac4825ee'), out) as number;
      if (hr === 0) uia = out[0];
    }
    if (!uia) return null;
    const out = [null] as (P | null)[];
    if (koffi.call(slot(uia, 7), FromPoint, uia, { x, y }, out) !== 0 || !out[0]) return null;
    const el = out[0];
    try {
      const str = [null] as (P | null)[], type = [0], r = {} as { left: number; top: number; right: number; bottom: number };
      let name = '';
      if (koffi.call(slot(el, 23), GetStr, el, str) === 0 && str[0]) { name = koffi.decode(str[0], 'char16_t', -1) as string; SysFreeString(str[0]); }
      koffi.call(slot(el, 21), GetInt, el, type);
      if (koffi.call(slot(el, 43), GetRect, el, r) !== 0) return null;
      return { name: name.replace(/\s+/g, ' ').trim().slice(0, 80), type: TYPES[type[0]] ?? '', x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top };
    } finally { koffi.call(slot(el, 2), Release, el); }
  };

  return {
    windows: list, cursor, element,
    scroll: (x, y, ticks, axis) => {
      SetCursorPos(x, y);
      mouse_event(axis === 'y' ? 0x0800 : 0x1000, 0, 0, ((axis === 'y' ? -120 : 120) * ticks) >>> 0, 0);
      return true;
    },
    buttons: () => {
      const swap = GetSystemMetrics(23) !== 0, l = GetAsyncKeyState(1) & 0x8000 ? 1 : 0, r = GetAsyncKeyState(2) & 0x8000 ? 1 : 0;
      return swap ? r | l << 1 : l | r << 1;
    },
    position: () => { const p = {} as Point; return GetCursorPos(p) ? { x: p.x, y: p.y } : null; },
  };
}
