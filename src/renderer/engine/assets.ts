import { call, libUrl } from '../bridge';

/** Pixels in memory. Saved ones are read once; new ones are written with the document. */
export type Pixels = ImageBitmap | HTMLCanvasElement;
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const context = (c: HTMLCanvasElement, read = false) => c.getContext('2d', { willReadFrequently: read })!;
export const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('The image is too large')), type, q));
export const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
export const pngOf = async (c: HTMLCanvasElement) => bytes(await toBlob(c));
export const decode = (data: Uint8Array | Blob, type = 'image/png') => createImageBitmap(data instanceof Blob ? data : new Blob([data as BlobPart], { type }));

let arrow: HTMLCanvasElement | null = null;
/** The pointer used where the system does not hand over its own. */
function builtinCursor() {
  if (arrow) return arrow;
  arrow = canvas(40, 56);
  const c = context(arrow);
  c.scale(2, 2); c.lineWidth = 1.4; c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.fillStyle = '#111';
  const p = new Path2D('M1 1 L1 21 L6 16.6 L9.4 24.6 L13 23 L9.6 15.2 L16 15.2 Z');
  c.fill(p); c.stroke(p);
  return arrow;
}
export class Assets {
  private map = new Map<string, Pixels>();
  private dirty = new Set<string>();
  private n = 0;
  constructor(readonly item: string | null) {}
  get(name: string | null | undefined): Pixels | null { return !name ? null : name === 'builtin:cursor' ? builtinCursor() : this.map.get(name) ?? null; }
  /** Adds new pixels and returns their name. Pixels never change after this, so undo only needs the names. */
  add(p: Pixels): string {
    const name = `a${Date.now().toString(36)}${this.n++}.png`;
    this.map.set(name, p); this.dirty.add(name);
    return name;
  }
  async load(names: (string | null | undefined)[]) {
    await Promise.all([...new Set(names)].map(async n => {
      if (!n || n.startsWith('builtin:') || this.map.has(n) || !this.item) return;
      const r = await fetch(libUrl(this.item, n));
      if (r.ok) this.map.set(n, await decode(await r.blob()));
    }));
  }
  async png(name: string): Promise<Uint8Array | null> {
    const p = this.get(name);
    if (!p) return null;
    let c = p as HTMLCanvasElement;
    if (!(p instanceof HTMLCanvasElement)) { c = canvas(p.width, p.height); context(c).drawImage(p, 0, 0); }
    return pngOf(c);
  }
  async flush(used: string[]) {
    if (!this.item) return;
    for (const n of used) if (this.dirty.has(n)) { const d = await this.png(n); if (d) { await call('lib:write', this.item, n, d); this.dirty.delete(n); } }
  }
}
