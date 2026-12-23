import type { Edge, Rect } from '../../shared/types';
import { canvas, context, type Pixels } from './assets';

/** Changes to the pixels. Each one returns a new picture and leaves the old one for undo. */
const copyOf = (p: Pixels) => { const c = canvas(p.width, p.height); context(c, true).drawImage(p, 0, 0); return c; };
export function cropped(p: Pixels, r: Rect) { const c = canvas(r.w, r.h); context(c).drawImage(p, -Math.round(r.x), -Math.round(r.y)); return c; }
export function resized(p: Pixels, w: number, h: number) {
  let src: Pixels = p;
  // Halving first keeps thin letters readable.
  while (src.width > w * 2 && src.height > h * 2) { const c = canvas(src.width / 2, src.height / 2); context(c).drawImage(src, 0, 0, c.width, c.height); src = c; }
  const c = canvas(w, h), q = context(c);
  q.imageSmoothingQuality = 'high'; q.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
export function turned(p: Pixels, how: 'cw' | 'ccw' | 'h' | 'v') {
  const side = how === 'cw' || how === 'ccw', c = canvas(side ? p.height : p.width, side ? p.width : p.height), q = context(c);
  if (how === 'cw') { q.translate(c.width, 0); q.rotate(Math.PI / 2); } else if (how === 'ccw') { q.translate(0, c.height); q.rotate(-Math.PI / 2); } else if (how === 'h') { q.translate(c.width, 0); q.scale(-1, 1); } else { q.translate(0, c.height); q.scale(1, -1); }
  q.drawImage(p, 0, 0);
  return c;
}
/** Removes a band and joins the two sides, with an optional mark on the joint. */
export function cutOut(p: Pixels, axis: 'x' | 'y', from: number, size: number, edge: Edge, gap: number) {
  const g = edge === 'none' ? 0 : gap, len = axis === 'y' ? p.height : p.width, across = axis === 'y' ? p.width : p.height, depth = edge === 'none' ? 0 : 12;
  const c = axis === 'y' ? canvas(across, len - size + g) : canvas(len - size + g, across), q = context(c);
  const flip = () => { if (axis === 'x') q.transform(0, 1, 1, 0, 0, 0); };
  const line = (at: number, seed: number) => {
    const out: [number, number][] = [];
    for (let x = 0; x <= across + 8; x += edge === 'torn' ? 8 : edge === 'saw' ? 12 : 3) out.push([x, at + (edge === 'torn' ? (Math.sin(x * 0.7 + seed) + Math.sin(x * 0.23 + seed * 2)) * depth * 0.22 : edge === 'saw' ? (Math.round(x / 12) % 2 ? depth * 0.4 : -depth * 0.4) : edge === 'wave' ? Math.sin(x / 14) * depth * 0.4 : 0)]);
    return out;
  };
  const part = (first: boolean) => {
    q.save(); flip(); q.beginPath();
    const l = line(first ? from : from + g, first ? 1 : 1);
    if (first) { q.moveTo(0, -1); l.forEach(([x, y]) => q.lineTo(x, y)); q.lineTo(across + 8, -1); } else { q.moveTo(0, len + g + 1); l.forEach(([x, y]) => q.lineTo(x, y)); q.lineTo(across + 8, len + g + 1); }
    q.closePath(); flip(); q.clip();
    const move = first ? 0 : g - size;
    if (axis === 'y') q.drawImage(p, 0, move); else q.drawImage(p, move, 0);
    q.restore();
    if (edge !== 'none') { q.save(); flip(); q.beginPath(); l.forEach(([x, y], i) => i ? q.lineTo(x, y) : q.moveTo(x, y)); q.strokeStyle = 'rgba(40,48,54,.35)'; q.lineWidth = 1; q.stroke(); q.restore(); }
  };
  part(true); part(false);
  return c;
}
type Px = { d: Uint8ClampedArray; w: number; h: number };
const read = (c: HTMLCanvasElement, r?: Rect): Px => { const x = r?.x ?? 0, y = r?.y ?? 0, w = r?.w ?? c.width, h = r?.h ?? c.height; return { d: context(c, true).getImageData(x, y, w, h).data, w, h }; };
/** Most common colour around a rectangle: what would be behind the thing inside it. */
export function around(p: Pixels, r: Rect, inner = false): string {
  const m = inner ? 0 : 3, box = { x: Math.max(0, Math.floor(r.x - m)), y: Math.max(0, Math.floor(r.y - m)), w: 0, h: 0 };
  box.w = Math.max(1, Math.min(p.width - box.x, Math.ceil(r.w + m * 2))); box.h = Math.max(1, Math.min(p.height - box.y, Math.ceil(r.h + m * 2)));
  const { d, w, h } = read(cropped(p, box)), n = new Map<number, number>();
  const add = (x: number, y: number) => { const i = (y * w + x) * 4, k = d[i] << 16 | d[i + 1] << 8 | d[i + 2]; n.set(k, (n.get(k) ?? 0) + 1); };
  if (inner) for (let i = 0; i < w * h; i += Math.max(1, Math.floor(w * h / 6000))) add(i % w, Math.floor(i / w));
  else { for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); } for (let y = 0; y < h; y++) { add(0, y); add(w - 1, y); } }
  const top = [...n].sort((a, b) => b[1] - a[1])[0][0];
  return `#${top.toString(16).padStart(6, '0')}`;
}
/** Colour of the letters: the one that differs most from the background, weighted by how often it appears. */
export function inkOf(p: Pixels, r: Rect, bg: string): string {
  const b = parseInt(bg.slice(1), 16), { d } = read(cropped(p, r)), n = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) { const k = (d[i] & 0xf8) << 16 | (d[i + 1] & 0xf8) << 8 | (d[i + 2] & 0xf8); n.set(k, (n.get(k) ?? 0) + 1); }
  let best = 0, color = 0;
  for (const [k, c] of n) { const far = Math.abs((k >> 16) - (b >> 16)) + Math.abs((k >> 8 & 255) - (b >> 8 & 255)) + Math.abs((k & 255) - (b & 255)), s = far * far * Math.sqrt(c); if (far > 60 && s > best) { best = s; color = k; } }
  return `#${color.toString(16).padStart(6, '0')}`;
}
export function filled(p: Pixels, r: Rect, color = around(p, r)) { const c = copyOf(p), q = context(c, true); q.fillStyle = color; q.fillRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w), Math.ceil(r.h)); return c; }
export function erased(p: Pixels, path: { x: number; y: number }[], size: number) {
  const c = copyOf(p), q = context(c, true);
  q.globalCompositeOperation = 'destination-out'; q.lineWidth = size; q.lineCap = q.lineJoin = 'round';
  q.beginPath(); path.forEach((k, i) => i ? q.lineTo(k.x, k.y) : q.moveTo(k.x, k.y)); if (path.length === 1) q.lineTo(path[0].x + 0.1, path[0].y); q.stroke();
  return c;
}
/** Flood fill from a point. With `alpha` the area becomes transparent; otherwise it takes the colour. */
export function flood(p: Pixels, x: number, y: number, tolerance: number, color: string | null, everywhere = false) {
  const c = copyOf(p), q = context(c, true), img = q.getImageData(0, 0, c.width, c.height), { width: w, height: h } = c, d = new Uint8ClampedArray(img.data), out = img.data;
  const s = (Math.floor(y) * w + Math.floor(x)) * 4, a = [d[s], d[s + 1], d[s + 2], d[s + 3]], t = tolerance * 3;
  const near = (i: number) => Math.abs(d[i] - a[0]) + Math.abs(d[i + 1] - a[1]) + Math.abs(d[i + 2] - a[2]) + Math.abs(d[i + 3] - a[3]);
  const n = color ? parseInt(color.slice(1), 16) : 0;
  const set = (i: number) => { if (color) { out[i] = n >> 16; out[i + 1] = n >> 8 & 255; out[i + 2] = n & 255; out[i + 3] = 255; } else out[i + 3] = 0; };
  if (everywhere) { for (let i = 0; i < d.length; i += 4) if (near(i) <= t) set(i); }
  else {
    const seen = new Uint8Array(w * h), stack = [s / 4]; seen[s / 4] = 1;
    while (stack.length) {
      const k = stack.pop()!; set(k * 4);
      const cx = k % w;
      for (const j of [cx ? k - 1 : -1, cx < w - 1 ? k + 1 : -1, k - w, k + w]) if (j >= 0 && j < w * h && !seen[j]) {
        seen[j] = 1;
        const v = near(j * 4);
        if (v <= t) stack.push(j);
        // Letters and icons have soft edges: they keep part of their colour and lose the halo.
        else if (!color && v < t + 90) out[j * 4 + 3] = Math.min(out[j * 4 + 3], Math.round(255 * (v - t) / 90));
      }
    }
  }
  q.putImageData(img, 0, 0);
  return c;
}
/** Background of a screenshot: starts from the four corners and keeps going while the colour is similar. */
export function withoutBackground(p: Pixels, tolerance: number) {
  let c: HTMLCanvasElement = copyOf(p);
  for (const [x, y] of [[0, 0], [p.width - 1, 0], [0, p.height - 1], [p.width - 1, p.height - 1]]) if (read(c, { x, y, w: 1, h: 1 }).d[3]) c = flood(c, x, y, tolerance, null);
  return c;
}
export function adjusted(p: Pixels, f: { brightness: number; contrast: number; saturate: number; grayscale: boolean; invert: boolean; sharpen: boolean }) {
  const c = canvas(p.width, p.height), q = context(c, true);
  q.filter = `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%)${f.grayscale ? ' grayscale(1)' : ''}${f.invert ? ' invert(1)' : ''}`;
  q.drawImage(p, 0, 0); q.filter = 'none';
  if (f.sharpen) {
    const img = q.getImageData(0, 0, c.width, c.height), s = new Uint8ClampedArray(img.data), w = c.width * 4;
    for (let i = w + 4; i < s.length - w - 4; i++) if (i % 4 !== 3) img.data[i] = s[i] * 2.2 - (s[i - 4] + s[i + 4] + s[i - w] + s[i + w]) * 0.3;
    q.putImageData(img, 0, 0);
  }
  return c;
}
/** Finds the thing under a point: joins the pixels that differ from the background until there is a clear gap. */
export function detect(p: Pixels, x: number, y: number, gap = 7): Rect | null {
  const R = 700, box = { x: Math.max(0, Math.floor(x - R)), y: Math.max(0, Math.floor(y - R)), w: 0, h: 0 };
  box.w = Math.min(p.width - box.x, R * 2); box.h = Math.min(p.height - box.y, R * 2);
  if (box.w < 3 || box.h < 3) return null;
  const { d, w, h } = read(cropped(p, box)), px = Math.floor(x - box.x), py = Math.floor(y - box.y);
  const edge = (i: number, j: number) => Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) > 26;
  const cell = 4, cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), ink = new Uint8Array(cw * ch);
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const k = (j * w + i) * 4; if (edge(k, k + 4) || edge(k, k + w * 4)) ink[Math.floor(j / cell) * cw + Math.floor(i / cell)] = 1; }
  const reach = Math.max(1, Math.round(gap / cell));
  let start = -1, near = 9;
  for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) { const cx = Math.floor(px / cell) + i, cy = Math.floor(py / cell) + j; if (cx >= 0 && cy >= 0 && cx < cw && cy < ch && ink[cy * cw + cx] && Math.hypot(i, j) < near) { near = Math.hypot(i, j); start = cy * cw + cx; } }
  if (start < 0) return null;
  let x0 = cw, y0 = ch, x1 = 0, y1 = 0;
  const seen = new Uint8Array(cw * ch), stack = [start]; seen[start] = 1;
  while (stack.length) {
    const k = stack.pop()!, cx = k % cw, cy = Math.floor(k / cw);
    x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) { const a = cx + i, b = cy + j; if (a >= 0 && b >= 0 && a < cw && b < ch) { const n = b * cw + a; if (ink[n] && !seen[n]) { seen[n] = 1; stack.push(n); } } }
  }
  const r = { x: Math.max(0, box.x + x0 * cell - 1), y: Math.max(0, box.y + y0 * cell - 1), w: (x1 - x0 + 1) * cell + 2, h: (y1 - y0 + 1) * cell + 2 };
  r.w = Math.min(r.w, p.width - r.x); r.h = Math.min(r.h, p.height - r.y);
  return r;
}
