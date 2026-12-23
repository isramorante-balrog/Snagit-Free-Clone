/** Joins the frames of a scrolling page. Pixels are 32-bit, in any channel order. */
export interface Frame { w: number; h: number; data: Uint8Array }

const COLS = 48;
/** Average brightness of each row in COLS blocks. The right edge is left out because scroll bars move there. */
export function signature(f: Frame): Float32Array {
  const out = new Float32Array(f.h * COLS), usable = f.w > 160 ? f.w - 24 : f.w;
  const step = Math.max(1, Math.floor(usable / COLS / 6));
  for (let y = 0; y < f.h; y++) for (let c = 0; c < COLS; c++) {
    const a = Math.floor(c * usable / COLS), b = Math.max(a + 1, Math.floor((c + 1) * usable / COLS));
    let sum = 0, n = 0;
    for (let x = a; x < b; x += step) { const i = (y * f.w + x) * 4; sum += f.data[i] + f.data[i + 1] * 2 + f.data[i + 2]; n++; }
    out[y * COLS + c] = sum / n / 4;
  }
  return out;
}
const rowDiff = (a: Float32Array, ya: number, b: Float32Array, yb: number) => {
  let d = 0;
  for (let c = 0, i = ya * COLS, j = yb * COLS; c < COLS; c++) d += Math.min(24, Math.abs(a[i + c] - b[j + c]));
  return d / COLS;
};
const busy = (s: Float32Array, y: number) => {
  let min = 255, max = 0;
  for (let c = 0; c < COLS; c++) { const v = s[y * COLS + c]; if (v < min) min = v; if (v > max) max = v; }
  return max - min > 3;
};

export type Match = { kind: 'same' } | { kind: 'lost' } | { kind: 'moved'; by: number; top: number; bottom: number };
/** Finds how far the content moved up between two frames, ignoring fixed headers and footers. */
export function match(a: Float32Array, b: Float32Array, h: number, hint = 0): Match {
  let top = 0, bottom = 0;
  while (top < h && rowDiff(a, top, b, top) < 0.6) top++;
  if (top === h) return { kind: 'same' };
  while (bottom < h - top && rowDiff(a, h - 1 - bottom, b, h - 1 - bottom) < 0.6) bottom++;
  // A small blinking detail, such as a caret, is not movement.
  if (h - top - bottom < 4) return { kind: 'same' };
  const lo = top, hi = h - bottom, span = hi - lo;
  const minOverlap = Math.max(12, Math.floor(span * 0.12));
  const score = (d: number, step: number) => {
    let sum = 0, n = 0, rich = 0;
    for (let y = lo; y + d < hi; y += step) { sum += rowDiff(a, y + d, b, y); n++; if (busy(b, y)) rich++; }
    return rich * step < 6 ? Infinity : sum / n;
  };
  const step = Math.max(1, Math.floor(span / 220));
  const found: { d: number; s: number }[] = [];
  for (let d = 1; d <= span - minOverlap; d++) { const s = score(d, step); if (s < 4) found.push({ d, s }); }
  if (!found.length) return { kind: 'lost' };
  found.sort((x, y) => x.s - y.s);
  const exact = found.slice(0, 12).map(f => ({ d: f.d, s: score(f.d, 1) })).sort((x, y) => x.s - y.s);
  const best = exact[0];
  if (best.s > 2.5) return { kind: 'lost' };
  // Repeating rows match at several distances: the one nearest to the previous step is the real one.
  const ties = exact.filter(f => f.s <= best.s + 0.15);
  const pick = hint ? ties.reduce((p, c) => Math.abs(c.d - hint) < Math.abs(p.d - hint) ? c : p) : ties.reduce((p, c) => c.d < p.d ? c : p);
  return { kind: 'moved', by: pick.d, top, bottom };
}

export class Stitcher {
  private parts: Uint8Array[] = [];
  private rows = 0;
  private w = 0;
  private h = 0;
  private sig: Float32Array | null = null;
  private hint = 0;
  constructor(private maxRows = 30000) {}
  get height() { return this.rows; }
  get width() { return this.w; }
  /** Returns what happened with the frame; `full` means that the size limit was reached. */
  add(f: Frame): 'first' | 'same' | 'lost' | 'moved' | 'full' {
    const sig = signature(f);
    if (!this.sig) {
      this.w = f.w; this.h = f.h; this.sig = sig; this.push(f.data.slice());
      return 'first';
    }
    if (f.w !== this.w || f.h !== this.h) return 'lost';
    const m = match(this.sig, sig, f.h, this.hint);
    if (m.kind !== 'moved') return m.kind;
    this.drop(m.bottom);
    this.push(f.data.slice((f.h - m.bottom - m.by) * f.w * 4));
    this.sig = sig; this.hint = m.by;
    return this.rows >= this.maxRows ? 'full' : 'moved';
  }
  private push(d: Uint8Array) { this.parts.push(d); this.rows += d.length / 4 / this.w; }
  private drop(rows: number) {
    this.rows -= rows;
    let bytes = rows * this.w * 4;
    while (bytes > 0) {
      const last = this.parts.pop()!;
      if (last.length > bytes) { this.parts.push(last.subarray(0, last.length - bytes)); return; }
      bytes -= last.length;
    }
  }
  result(): Frame {
    const data = new Uint8Array(this.rows * this.w * 4);
    let at = 0;
    for (const p of this.parts) { data.set(p, at); at += p.length; }
    return { w: this.w, h: this.rows, data };
  }
}
/** Swaps rows and columns, so that sideways scrolling uses the same code. */
export function transpose(f: Frame): Frame {
  const src = new Uint32Array(f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.length)), out = new Uint32Array(src.length);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) out[x * f.h + y] = src[y * f.w + x];
  return { w: f.h, h: f.w, data: new Uint8Array(out.buffer) };
}
export function crop(f: Frame, r: { x: number; y: number; w: number; h: number }): Frame {
  const x = Math.max(0, Math.min(f.w - 1, Math.round(r.x))), y = Math.max(0, Math.min(f.h - 1, Math.round(r.y)));
  const w = Math.max(1, Math.min(f.w - x, Math.round(r.w))), h = Math.max(1, Math.min(f.h - y, Math.round(r.h)));
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < h; i++) data.set(f.data.subarray(((y + i) * f.w + x) * 4, ((y + i) * f.w + x + w) * 4), i * w * 4);
  return { w, h, data };
}
