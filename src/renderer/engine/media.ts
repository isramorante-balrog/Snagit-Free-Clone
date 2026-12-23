import { ALL_FORMATS, AudioBufferSink, AudioSample, AudioSampleSource, BlobSource, canEncodeAudio, canEncodeVideo, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, QUALITY_LOW, QUALITY_MEDIUM, StreamTarget, UrlSource, VideoSample, VideoSampleSink, VideoSampleSource, type StreamTargetChunk } from 'mediabunny';
import type { Clip } from '../../shared/types';
import { call, libUrl } from '../bridge';
import { canvas, context, decode } from './assets';

export const RATE = 48000;
export const QUALITY = { high: QUALITY_HIGH, medium: QUALITY_MEDIUM, low: QUALITY_LOW };
export type Quality = keyof typeof QUALITY;
/** Writes a file on disk as it is produced, so length does not depend on memory. */
export const fileTarget = (handle: number) => new StreamTarget(new WritableStream<StreamTargetChunk>({ write: c => call('out:write', handle, c.position, c.data) }), { chunked: true, chunkSize: 1 << 20 });
export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** Keeps the size inside what every encoder and player accepts. */
export function fitSize(w: number, h: number, max = 3840) { const k = Math.min(1, max / Math.max(w, h)); return { w: even(w * k), h: even(h * k) }; }
export async function codecs(width: number, height: number) {
  const o = { width, height, quality: QUALITY_HIGH };
  const video = await canEncodeVideo('avc', o) ? 'avc' as const : await canEncodeVideo('vp9', o) ? 'vp9' as const : null;
  if (!video) throw new Error('This computer cannot encode video of that size');
  return { video, audio: await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, quality: QUALITY_HIGH }) ? 'aac' as const : 'opus' as const };
}
const input = (url: string) => new Input({ formats: ALL_FORMATS, source: new UrlSource(url) });
export async function probe(url: string) {
  const i = input(url);
  try {
    const v = await i.getPrimaryVideoTrack();
    if (!v) throw new Error('No video track');
    return { w: await v.getDisplayWidth(), h: await v.getDisplayHeight(), duration: await i.computeDuration(), audio: !!await i.getPrimaryAudioTrack() };
  } finally { i.dispose(); }
}
/** Copies a recording into a regular file, without encoding again. */
export async function remux(id: string, from: string, to: string) {
  const i = input(libUrl(id, from)), out = await call<number>('out:library', id, to);
  try {
    const c = await Conversion.init({ input: i, output: new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: fileTarget(out) }), showWarnings: false });
    await c.execute();
    await call('out:close', out, true);
  } catch (e) { await call('out:close', out, false); throw e; } finally { i.dispose(); }
}

const lengthOf = (c: Clip) => Math.max(0, c.out - c.in);
export const total = (clips: Clip[]) => clips.reduce((a, c) => a + lengthOf(c), 0);
export const srcUrl = (c: Clip) => { const [id, file] = c.src.split('/'); return libUrl(id, file); };
/** Finds the clip at a moment of the timeline. */
export function locate(clips: Clip[], time: number) {
  let at = 0;
  for (let i = 0; i < clips.length; i++) { const d = lengthOf(clips[i]); if (time < at + d || i === clips.length - 1) return { index: i, start: at, offset: Math.min(d, Math.max(0, time - at)) }; at += d; }
  return null;
}
type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;
function contain(c: CanvasRenderingContext2D, w: number, h: number, sw: number, sh: number, put: (x: number, y: number, w: number, h: number) => void) {
  const k = Math.min(w / sw, h / sh), dw = sw * k, dh = sh * k;
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; put((w - dw) / 2, (h - dh) / 2, dw, dh);
}
/** Every frame of the timeline at a steady rate, in order. */
async function* frames(clips: Clip[], fps: number): AsyncGenerator<{ time: number; draw: Draw }> {
  let start = 0, n = 0;
  for (const clip of clips) {
    const end = start + lengthOf(clip), times: number[] = [];
    for (; n / fps < end - 1e-6; n++) times.push(n / fps);
    if (clip.kind === 'image') {
      const img = await decode(await (await fetch(srcUrl(clip))).blob());
      for (const time of times) yield { time, draw: (c, w, h) => contain(c, w, h, img.width, img.height, (x, y, a, b) => c.drawImage(img, x, y, a, b)) };
      img.close();
    } else {
      const i = input(srcUrl(clip)), track = await i.getPrimaryVideoTrack();
      try {
        if (!track) throw new Error('No video track');
        const first = await track.getFirstTimestamp(), sink = new VideoSampleSink(track);
        let k = 0, last: VideoSample | null = null;
        for await (const s of sink.samplesAtTimestamps(times.map(x => Math.max(first, x - start + clip.in)))) {
          if (s) { last?.close(); last = s; }
          const cur: VideoSample | null = last;
          yield { time: times[k++], draw: (c, w, h) => { if (cur) contain(c, w, h, cur.displayWidth, cur.displayHeight, (x, y, a, b) => cur.draw(c, x, y, a, b)); } };
        }
        last?.close();
      } finally { i.dispose(); }
    }
    start = end;
  }
}
/** Adds a sound to the mix, converting its rate and channels. */
function blend(mix: Float32Array[], from: number, b: AudioBuffer, at: number, lo: number, hi: number, gain: number) {
  const k = b.sampleRate / RATE, first = Math.max(from, Math.ceil(Math.max(at, lo) * RATE)), end = Math.min(from + mix[0].length, Math.floor(Math.min(at + b.duration, hi) * RATE));
  for (let ch = 0; ch < 2; ch++) {
    const src = b.getChannelData(Math.min(ch, b.numberOfChannels - 1)), out = mix[ch];
    for (let i = first; i < end; i++) { const p = (i / RATE - at) * RATE * k, q = Math.floor(p), f = p - q; if (q >= 0 && q < src.length) out[i - from] += ((src[q] ?? 0) * (1 - f) + (src[q + 1] ?? src[q]) * f) * gain; }
  }
}
async function* sounds(clips: Clip[], narration: Blob | null) {
  let start = 0;
  const all: { at: number; lo: number; hi: number; it: AsyncIterator<{ buffer: AudioBuffer; timestamp: number }>; next: { buffer: AudioBuffer; timestamp: number } | null; in: Input }[] = [];
  const open = async (i: Input, at: number, lo: number, hi: number, a: number, b?: number) => {
    const t = await i.getPrimaryAudioTrack();
    if (!t || !await t.canDecode()) { i.dispose(); return; }
    const it = new AudioBufferSink(t).buffers(a, b)[Symbol.asyncIterator](), f = await it.next();
    all.push({ at, lo, hi, it, next: f.done ? null : f.value, in: i });
  };
  for (const c of clips) { const end = start + lengthOf(c); if (c.kind === 'video' && !c.mute) await open(input(srcUrl(c)), start - c.in, start, end, c.in, c.out); start = end; }
  if (narration) await open(new Input({ formats: ALL_FORMATS, source: new BlobSource(narration) }), 0, 0, start, 0);
  if (!all.length) return;
  const size = RATE / 2, count = Math.ceil(start * RATE);
  let keep: { b: AudioBuffer; at: number; lo: number; hi: number }[] = [];
  try {
    for (let from = 0; from < count; from += size) {
      const n = Math.min(size, count - from), mix = [new Float32Array(n), new Float32Array(n)], until = (from + n) / RATE;
      for (const s of all) while (s.next && s.at + s.next.timestamp < until) {
        keep.push({ b: s.next.buffer, at: s.at + s.next.timestamp, lo: s.lo, hi: s.hi });
        const r = await s.it.next(); s.next = r.done ? null : r.value;
      }
      for (const k of keep) blend(mix, from, k.b, k.at, k.lo, k.hi, 1);
      keep = keep.filter(k => k.at + k.b.duration > until);
      const data = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { data[i] = Math.max(-1, Math.min(1, mix[0][i])); data[n + i] = Math.max(-1, Math.min(1, mix[1][i])); }
      yield new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: from / RATE });
    }
  } finally { for (const s of all) { await s.it.return?.(); s.in.dispose(); } }
}
export interface RenderOptions { w: number; h: number; fps: number; quality: Quality; progress: (v: number) => void; signal: AbortSignal; narration: Blob | null }
/** Produces one video from the whole timeline. */
export async function renderVideo(clips: Clip[], handle: number, o: RenderOptions) {
  const c = canvas(o.w, o.h), q = context(c), codec = await codecs(o.w, o.h), length = total(clips);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: fileTarget(handle) });
  const video = new VideoSampleSource({ codec: codec.video, quality: QUALITY[o.quality], keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: o.fps });
  const track = sounds(clips, o.narration), first = await track.next();
  const audio = first.done ? null : new AudioSampleSource({ codec: codec.audio, quality: QUALITY_HIGH });
  if (audio) output.addAudioTrack(audio);
  await output.start();
  try {
    let sound = first.done ? null : first.value;
    // Both tracks advance together, so that neither waits in memory for the other.
    const feed = async (until: number) => { while (audio && sound && sound.timestamp < until) { await audio.add(sound); sound.close(); const n = await track.next(); sound = n.done ? null : n.value; } };
    for await (const f of frames(clips, o.fps)) {
      o.signal.throwIfAborted();
      f.draw(q, o.w, o.h);
      const s = new VideoSample(c, { timestamp: f.time, duration: 1 / o.fps });
      await video.add(s); s.close();
      await feed(f.time + 1);
      o.progress(f.time / length);
    }
    await feed(Infinity);
    await output.finalize();
  } catch (e) { await output.cancel(); throw e; } finally { await track.return(undefined); }
}
export async function renderGif(clips: Clip[], o: Omit<RenderOptions, 'quality' | 'narration'>): Promise<Uint8Array> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc') as { GIFEncoder: () => { writeFrame: (i: Uint8Array, w: number, h: number, x: object) => void; finish: () => void; bytes: () => Uint8Array }; quantize: (d: Uint8ClampedArray, n: number, x?: object) => number[][]; applyPalette: (d: Uint8ClampedArray, p: number[][], f?: string) => Uint8Array };
  const gif = GIFEncoder(), c = canvas(o.w, o.h), q = context(c, true), length = total(clips);
  let prev: Uint8ClampedArray | null = null, held: { i: Uint8Array; p: number[][]; clear?: number; from: number } | null = null, end = 0;
  const flush = (until: number) => { if (held) gif.writeFrame(held.i, o.w, o.h, { palette: held.p, delay: Math.round((until - held.from) * 100) * 10, transparent: held.clear !== undefined, transparentIndex: held.clear ?? 0, dispose: 1 }); };
  for await (const f of frames(clips, o.fps)) {
    o.signal.throwIfAborted();
    f.draw(q, o.w, o.h);
    const d = q.getImageData(0, 0, o.w, o.h).data;
    end = f.time + 1 / o.fps;
    let changed = !prev;
    const same = new Uint8Array(o.w * o.h);
    if (prev) for (let i = 0, k = 0; i < d.length; i += 4, k++) { if (Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]) < 9) same[k] = 1; else changed = true; }
    // Still moments become one long frame, and equal pixels are left out: screen recordings shrink a lot.
    if (changed) {
      flush(f.time);
      const p = quantize(d, 255, { format: 'rgb444' }), i = applyPalette(d, p, 'rgb444');
      if (prev) { p.push([0, 0, 0]); for (let k = 0; k < same.length; k++) if (same[k]) i[k] = p.length - 1; }
      held = { i, p, clear: prev ? p.length - 1 : undefined, from: f.time };
      if (prev) { for (let k = 0; k < same.length; k++) if (!same[k]) prev.set(d.subarray(k * 4, k * 4 + 4), k * 4); } else prev = d;
    }
    o.progress(f.time / length);
  }
  flush(end); gif.finish();
  return gif.bytes();
}
