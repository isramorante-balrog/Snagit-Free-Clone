import type { NativeWindow, Point } from '../../shared/types';
export interface CursorImage { w: number; h: number; hx: number; hy: number; rgba: Uint8Array }
export interface ElementInfo { name: string; type: string; x: number; y: number; w: number; h: number }
/** Every coordinate is in the units of the system: physical pixels on Windows and Linux, points on macOS. */
export interface NativeApi {
  /** Top window first. */
  windows(): NativeWindow[];
  cursor(): CursorImage | null;
  /** Positive ticks move the content towards its end. */
  scroll(x: number, y: number, ticks: number, axis: 'x' | 'y'): boolean;
  /** Bit 1 is the left button, bit 2 the right one. */
  buttons(): number;
  position(): Point | null;
  element(x: number, y: number): ElementInfo | null;
}
