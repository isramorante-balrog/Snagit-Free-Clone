import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type { Word } from '../../shared/redact';
import { canvas, context, type Pixels } from './assets';

/** Text recognition on this computer. Nothing leaves it: the languages ship with the program. */
export interface Line { text: string; x: number; y: number; w: number; h: number; words: Word[]; base: number }
let worker: Promise<Worker> | null = null, idle = 0;
const at = (f: string) => new URL(`ocr/${f}`, location.href).href;
const start = () => createWorker(['spa', 'eng'], OEM.LSTM_ONLY, { workerPath: at('worker.min.js'), corePath: at('').replace(/\/$/, ''), langPath: at('').replace(/\/$/, ''), workerBlobURL: false, gzip: true, cacheMethod: 'none' });
let line: Promise<unknown> = Promise.resolve();
export function recognize(p: Pixels): Promise<Line[]> {
  const job = line.then(() => run(p));
  line = job.catch(() => {});
  return job;
}
async function run(p: Pixels): Promise<Line[]> {
  clearTimeout(idle);
  worker ??= start();
  let w: Worker;
  try { w = await worker; } catch (e) { worker = null; throw e; }
  // Screen text is small for the recognizer, so it is enlarged. Tall captures go in overlapping bands.
  const k = p.width * p.height < 6e6 ? 2 : 1, band = 2400, overlap = 80, out: Line[] = [];
  await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  for (let top = 0; top < p.height; top += band - overlap) {
    const h = Math.min(band, p.height - top), c = canvas(p.width * k, h * k), q = context(c, true);
    q.fillStyle = '#fff'; q.fillRect(0, 0, c.width, c.height);
    q.imageSmoothingQuality = 'high'; q.drawImage(p, 0, top, p.width, h, 0, 0, c.width, c.height);
    darkOnLight(q, c);
    const { data } = await w.recognize(c, {}, { blocks: true });
    for (const b of data.blocks ?? []) for (const pa of b.paragraphs) for (const l of pa.lines) {
      const words = l.words.filter(v => v.confidence > 35 && v.text.trim()).map(v => ({ text: v.text, conf: v.confidence, x: v.bbox.x0 / k, y: v.bbox.y0 / k + top, w: (v.bbox.x1 - v.bbox.x0) / k, h: (v.bbox.y1 - v.bbox.y0) / k }));
      if (!words.length) continue;
      const x = Math.min(...words.map(v => v.x)), y = Math.min(...words.map(v => v.y)), r = Math.max(...words.map(v => v.x + v.w)), bt = Math.max(...words.map(v => v.y + v.h));
      if (out.some(o => Math.abs(o.y - y) < 6 && Math.abs(o.x - x) < 12)) continue;
      out.push({ text: words.map(v => v.text).join(' '), x, y, w: r - x, h: bt - y, words, base: (l.baseline?.y0 ?? bt * k) / k + top });
    }
    if (top + h >= p.height) break;
  }
  idle = window.setTimeout(() => { const old = worker; worker = null; void old?.then(o => o.terminate()); }, 90000);
  return out.sort((a, b) => Math.abs(a.y - b.y) > Math.min(a.h, b.h) * 0.6 ? a.y - b.y : a.x - b.x);
}
/** Repaints any text as dark on white: light letters on a dark or coloured area are recognized much worse. */
function darkOnLight(q: CanvasRenderingContext2D, c: HTMLCanvasElement) {
  const B = 16, img = q.getImageData(0, 0, c.width, c.height), d = img.data, cw = Math.ceil(c.width / B), ch = Math.ceil(c.height / B);
  const light = new Uint8Array(c.width * c.height), counts = new Uint16Array(cw * ch * 32);
  for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i++) {
    light[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 151 + d[i * 4 + 2] * 28) >> 8;
    counts[(Math.floor(y / B) * cw + Math.floor(x / B)) * 32 + (light[i] >> 3)]++;
  }
  // The background of a block is the most common level around it, and the ink is whatever differs from that.
  const near = new Uint32Array(32);
  for (let by = 0; by < ch; by++) for (let bx = 0; bx < cw; bx++) {
    near.fill(0);
    for (let j = Math.max(0, by - 2); j <= Math.min(ch - 1, by + 2); j++) for (let i = Math.max(0, bx - 3); i <= Math.min(cw - 1, bx + 3); i++) {
      const o = (j * cw + i) * 32, weight = j === by && i === bx ? 3 : 1;
      for (let n = 0; n < 32; n++) near[n] += counts[o + n] * weight;
    }
    let top = 0; for (let n = 1; n < 32; n++) if (near[n] > near[top]) top = n;
    const bg = top * 8 + 4, gain = 255 / Math.max(110, bg, 255 - bg);
    for (let y = by * B; y < Math.min(c.height, by * B + B); y++) for (let x = bx * B; x < Math.min(c.width, bx * B + B); x++) {
      const i = y * c.width + x, v = 255 - Math.max(0, Math.abs(light[i] - bg) - 5) * gain * 1.15;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.max(0, v);
    }
  }
  q.putImageData(img, 0, 0);
}
/** Text in reading order, with a blank line where the page leaves a gap. */
export function plain(lines: Line[]) {
  let out = '', prev: Line | null = null;
  for (const l of lines) {
    if (prev) out += Math.abs(l.y - prev.y) < Math.min(l.h, prev.h) * 0.6 ? '\t' : l.y - (prev.y + prev.h) > prev.h * 1.4 ? '\n\n' : '\n';
    out += l.text; prev = l;
  }
  return out;
}
