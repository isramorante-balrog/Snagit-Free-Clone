import koffi from 'koffi';
import { execFileSync } from 'node:child_process';
import type { NativeWindow, Point } from '../../shared/types';
import type { NativeApi } from './api';

const LIST = `ObjC.import('CoreGraphics');ObjC.import('Foundation');
JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17,0))).filter(w=>w.kCGWindowLayer===0&&w.kCGWindowAlpha>0).map(w=>({id:String(w.kCGWindowNumber),title:w.kCGWindowName||'',app:w.kCGWindowOwnerName||'',x:w.kCGWindowBounds.X,y:w.kCGWindowBounds.Y,w:w.kCGWindowBounds.Width,h:w.kCGWindowBounds.Height})))`;
export function mac(): NativeApi {
  const cg = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  koffi.struct('CGPoint', { x: 'double', y: 'double' });
  const CFRelease = cf.func('void CFRelease(void *o)');
  const down = cg.func('bool CGEventSourceButtonState(int32 state, uint32 button)');
  const create = cg.func('void *CGEventCreate(void *src)');
  const location = cg.func('CGPoint CGEventGetLocation(void *e)');
  const warp = cg.func('int32 CGWarpMouseCursorPosition(CGPoint p)');
  const wheel = cg.func('void *CGEventCreateScrollWheelEvent2(void *src, uint32 units, uint32 count, int32 a, int32 b, int32 c)');
  const post = cg.func('void CGEventPost(uint32 tap, void *e)');
  return {
    windows: () => JSON.parse(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', LIST], { encoding: 'utf8', timeout: 4000 })) as NativeWindow[],
    cursor: () => null,
    scroll: (x, y, ticks, axis) => {
      warp({ x, y });
      const e = wheel(null, 0, 2, axis === 'y' ? -ticks * 80 : 0, axis === 'x' ? -ticks * 80 : 0, 0) as bigint | null;
      if (!e) return false;
      post(0, e); CFRelease(e);
      return true;
    },
    buttons: () => (down(0, 0) ? 1 : 0) | (down(0, 1) ? 2 : 0),
    position: (): Point | null => { const e = create(null) as bigint | null; if (!e) return null; const p = location(e) as Point; CFRelease(e); return p; },
    element: () => null,
  };
}
