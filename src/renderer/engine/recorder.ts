import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { AudioSample, AudioSampleSource, Mp4OutputFormat, Output, QUALITY_HIGH, VideoSample, VideoSampleSource } from 'mediabunny';
import type { Item, Point, RecorderSettings, RecordTarget } from '../../shared/types';
import { call, on } from '../bridge';
import { canvas, context } from './assets';
import { codecs, fileTarget, fitSize, QUALITY, RATE, remux } from './media';

/** macOS asks the person once for each device, only when it is going to be used. */
const allowed = async (what: 'microphone' | 'camera') => { if (!await call<boolean>('rec:allow', what)) throw new DOMException(what, 'NotAllowedError'); };
const stopAll = (s: MediaStream | null) => s?.getTracks().forEach(t => t.stop());
const videoOf = async (s: MediaStream) => { const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play(); return v; };

/** Joins screen, camera, pointer effects and sound into one file while it records. */
export class Recorder {
  o: RecorderSettings;
  camFull = false;
  level = 0;
  readonly canvas: HTMLCanvasElement;
  onEnd: (why: string) => void = () => {};
  private screen: HTMLVideoElement | null = null;
  private screenStream: MediaStream | null = null;
  private cam: HTMLVideoElement | null = null;
  private camStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private mixer: MediaStreamAudioDestinationNode | null = null;
  private micGain: GainNode | null = null;
  private meter: AnalyserNode | null = null;
  private seg: ImageSegmenter | null = null;
  private person: HTMLCanvasElement | null = null;
  private lastSeg = 0;
  private at: Point = { x: -999, y: -999 };
  private held = false;
  private ripples: { p: Point; t: number; right: boolean }[] = [];
  private timer = 0;
  private offs: (() => void)[] = [];
  private output: Output | null = null;
  private vs: VideoSampleSource | null = null;
  private as: AudioSampleSource | null = null;
  private id = '';
  private out = 0;
  private began = 0;
  private pausedAt = 0;
  private skipped = 0;
  private lastFrame = -1;
  private pending = 0;
  private failure: Error | null = null;
  private samples = 0;
  private reader: ReadableStreamDefaultReader<AudioData> | null = null;
  private pump: Promise<void> = Promise.resolve();
  readonly size: { w: number; h: number };

  constructor(readonly target: RecordTarget, o: RecorderSettings) {
    this.o = o;
    this.size = fitSize(target.rect.w, target.rect.h);
    this.canvas = canvas(this.size.w, this.size.h);
    this.offs.push(on('pointer', (p: Point) => { this.at = p; }), on('mouse', (kind: string, button: string, p: Point) => { this.held = kind === 'down'; if (kind === 'down') this.ripples.push({ p, t: performance.now(), right: button === 'right' }); }));
  }
  get recording() { return !!this.output; }
  get paused() { return !!this.pausedAt; }
  get elapsed() { return this.began ? ((this.pausedAt || performance.now()) - this.began - this.skipped) / 1000 : 0; }

  async open() {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: this.o.fps, max: 60 } }, audio: this.o.system ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false } as DisplayMediaStreamOptions).catch(async e => {
      if (!this.o.system) throw e;
      // Without a sound device the picture is still worth recording.
      this.o = { ...this.o, system: false };
      return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: this.o.fps, max: 60 } } });
    });
    this.screenStream = s;
    s.getVideoTracks()[0].addEventListener('ended', () => this.onEnd('screen'));
    this.screen = await videoOf(new MediaStream(s.getVideoTracks()));
    this.audio = new AudioContext({ sampleRate: RATE });
    await this.audio.resume();
    this.mixer = this.audio.createMediaStreamDestination();
    if (s.getAudioTracks().length) this.audio.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(this.mixer);
    // A microphone or a camera that is missing or not allowed must not stop the screen from being recorded.
    let lost: unknown = null;
    await this.setMic(this.o.mic, this.o.micId).catch(e => { lost = e; });
    await this.setCam(this.o.cam, this.o.camId).catch(e => { lost = e; });
    this.timer = window.setInterval(() => this.tick(), 1000 / this.o.fps / 2);
    return lost;
  }
  async setMic(want: boolean, id: string) {
    this.o = { ...this.o, mic: want, micId: id };
    stopAll(this.micStream); this.micStream = null; this.micGain?.disconnect(); this.micGain = this.meter = null; this.level = 0;
    if (!want || !this.audio || !this.mixer) return;
    try { await allowed('microphone'); this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { ideal: id } : undefined, noiseSuppression: true, echoCancellation: true, autoGainControl: true } }); }
    catch (e) { this.o = { ...this.o, mic: false }; throw e; }
    this.micGain = this.audio.createGain(); this.meter = this.audio.createAnalyser(); this.meter.fftSize = 512;
    this.audio.createMediaStreamSource(this.micStream).connect(this.micGain);
    this.micGain.connect(this.mixer); this.micGain.connect(this.meter);
  }
  async setCam(want: boolean, id: string) {
    this.o = { ...this.o, cam: want, camId: id };
    stopAll(this.camStream); this.camStream = this.cam = this.person = null;
    if (!want) { this.camFull = false; return; }
    try { await allowed('camera'); this.camStream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: id ? { ideal: id } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } } }); }
    catch (e) { this.o = { ...this.o, cam: false }; throw e; }
    this.cam = await videoOf(this.camStream);
  }
  async setBlur(want: boolean) {
    this.o = { ...this.o, camBlur: want };
    if (!want || this.seg) return;
    const { ImageSegmenter } = await import('@mediapipe/tasks-vision'), at = (f: string) => new URL(`ml/${f}`, location.href).href;
    this.seg = await ImageSegmenter.createFromOptions({ wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') }, { baseOptions: { modelAssetPath: at('selfie_segmenter.tflite'), delegate: 'CPU' }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false });
  }
  /** Camera picture with the background out of focus. */
  private blurred(v: HTMLVideoElement): CanvasImageSource {
    if (!this.o.camBlur || !this.seg) return v;
    const now = performance.now();
    if (this.person && now - this.lastSeg < 60) return this.person;
    this.lastSeg = now;
    const w = 640, h = Math.round(640 * v.videoHeight / v.videoWidth);
    this.seg.segmentForVideo(v, now, r => {
      const m = r.confidenceMasks?.[0];
      if (!m) return;
      const f = m.getAsFloat32Array(), mask = canvas(m.width, m.height), q = context(mask), img = q.createImageData(m.width, m.height);
      for (let i = 0; i < f.length; i++) img.data[i * 4 + 3] = Math.max(0, Math.min(255, (f[i] - 0.25) * 510));
      q.putImageData(img, 0, 0);
      const cut = canvas(w, h), c = context(cut); c.filter = 'blur(2px)'; c.drawImage(mask, 0, 0, w, h); c.filter = 'none'; c.globalCompositeOperation = 'source-in'; c.drawImage(v, 0, 0, w, h);
      const out = canvas(w, h), o = context(out); o.filter = 'blur(12px)'; o.drawImage(v, -16, -16, w + 32, h + 32); o.filter = 'none'; o.drawImage(cut, 0, 0);
      this.person = out;
    });
    return this.person ?? v;
  }
  private draw() {
    const v = this.screen!, c = context(this.canvas), { w, h } = this.size, r = this.target.rect, k = w / r.w;
    const full = Math.round(this.target.display.w * this.target.scale), s = v.videoWidth / full;
    c.drawImage(v, r.x * s, r.y * s, r.w * s, r.h * s, 0, 0, w, h);
    const u = this.target.scale * k, p = { x: this.at.x * k, y: this.at.y * k };
    if (this.o.highlight && !this.camFull) { c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = this.held ? '#ffb48f' : '#ffe27a'; c.beginPath(); c.arc(p.x, p.y, (this.held ? 20 : 24) * u, 0, 7); c.fill(); c.restore(); }
    const now = performance.now();
    this.ripples = this.ripples.filter(x => now - x.t < 550);
    if (this.o.clicks && !this.camFull) for (const x of this.ripples) { const f = (now - x.t) / 550; c.strokeStyle = x.right ? `rgba(27,118,210,${1 - f})` : `rgba(214,60,30,${1 - f})`; c.lineWidth = 4 * u * (1 - f) + 1; c.beginPath(); c.arc(x.p.x * k, x.p.y * k, (8 + 30 * f) * u, 0, 7); c.stroke(); }
    if (!this.cam || !this.cam.videoWidth) return;
    const src = this.blurred(this.cam), sw = src === this.cam ? this.cam.videoWidth : 640, sh = src === this.cam ? this.cam.videoHeight : (src as HTMLCanvasElement).height;
    const put = (x: number, y: number, a: number, b: number) => { const z = Math.max(a / sw, b / sh), cw = a / z, ch = b / z; c.save(); c.translate(x + a, y); c.scale(-1, 1); c.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, a, b); c.restore(); };
    if (this.camFull) { put(0, 0, w, h); return; }
    const d = Math.min(w, h) * this.o.camSize / 100 * 1.4, a = this.o.camShape === 'square' ? d * 1.33 : d, m = Math.min(w, h) * 0.03, x = this.o.camCorner.endsWith('l') ? m : w - a - m, y = this.o.camCorner.startsWith('t') ? m : h - d - m;
    const shape = new Path2D(); if (this.o.camShape === 'circle') shape.arc(x + a / 2, y + d / 2, d / 2, 0, 7); else shape.roundRect(x, y, a, d, this.o.camShape === 'rounded' ? d * 0.16 : 4 * u);
    c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 16 * u; c.fillStyle = '#000'; c.fill(shape); c.restore();
    c.save(); c.clip(shape); put(x, y, a, d); c.restore();
    c.lineWidth = 3 * u; c.strokeStyle = '#fff'; c.stroke(shape);
  }
  private tick() {
    if (this.meter) { const d = new Float32Array(this.meter.fftSize); this.meter.getFloatTimeDomainData(d); const rms = Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length); this.level = Math.max(rms * 5, this.level * 0.85); }
    if (!this.screen?.videoWidth) return;
    const n = Math.floor(this.elapsed * this.o.fps);
    if (this.output && (this.paused || n === this.lastFrame)) return;
    this.draw();
    // A slow computer drops frames instead of filling its memory.
    if (!this.output || !this.vs || this.failure || this.pending > 12) return;
    this.lastFrame = n;
    const s = new VideoSample(this.canvas, { timestamp: n / this.o.fps, duration: 1 / this.o.fps });
    this.pending++;
    this.vs.add(s).catch(e => this.fail(e)).finally(() => { s.close(); this.pending--; });
  }
  private fail(e: unknown) { if (!this.failure) { this.failure = e as Error; this.onEnd(this.failure.message); } }
  async start() {
    const { w, h } = this.size, codec = await codecs(w, h), sound = !!(this.screenStream?.getAudioTracks().length || this.micStream);
    ({ id: this.id, out: this.out } = await call<{ id: string; out: number }>('rec:begin'));
    // In pieces, so that a crash loses seconds and not the whole recording.
    this.output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 2 }), target: fileTarget(this.out) });
    this.vs = new VideoSampleSource({ codec: codec.video, quality: QUALITY[this.o.quality], keyFrameInterval: 2 });
    this.output.addVideoTrack(this.vs, { frameRate: this.o.fps });
    if (sound) { this.as = new AudioSampleSource({ codec: codec.audio, quality: QUALITY_HIGH }); this.output.addAudioTrack(this.as); }
    await this.output.start();
    this.began = performance.now(); this.skipped = this.pausedAt = this.samples = 0; this.lastFrame = -1;
    if (sound) this.listen();
    await call('rec:track', true); await call('rec:frame', 'recording', 'on');
  }
  private listen() {
    this.reader = new MediaStreamTrackProcessor({ track: this.mixer!.stream.getAudioTracks()[0] as MediaStreamAudioTrack }).readable.getReader() as ReadableStreamDefaultReader<AudioData>;
    const add = async (s: AudioSample) => { await this.as!.add(s); s.close(); };
    this.pump = (async () => {
      for (;;) {
        const { done, value } = await this.reader!.read();
        if (done) return;
        if (this.paused || !this.output || this.failure) { value.close(); continue; }
        const now = this.elapsed - value.duration / 1e6, pos = this.samples / RATE;
        // Sound follows the clock of the video: gaps become silence and extra samples are dropped.
        if (pos - now > 0.15) { value.close(); continue; }
        if (now - pos > 0.15) { const n = Math.round((now - pos) * RATE); await add(new AudioSample({ data: new Float32Array(n * 2), format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: pos })); this.samples += n; }
        const n = value.numberOfFrames, data = new Float32Array(n * 2);
        for (let c = 0; c < 2; c++) value.copyTo(data.subarray(c * n, (c + 1) * n), { planeIndex: Math.min(c, value.numberOfChannels - 1), format: 'f32-planar' });
        value.close();
        await add(new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: this.samples / RATE }));
        this.samples += n;
      }
    })().catch(e => this.fail(e));
  }
  pause() {
    if (this.pausedAt) { this.skipped += performance.now() - this.pausedAt; this.pausedAt = 0; } else this.pausedAt = performance.now();
    void call('rec:frame', 'recording', this.pausedAt ? 'paused' : 'on');
  }
  /** Closes the file and turns it into a regular video. */
  async stop(title: string): Promise<Item | null> {
    const output = this.output, duration = this.elapsed;
    if (!output) return null;
    clearInterval(this.timer);
    this.output = null;
    await this.reader?.cancel(); await this.pump;
    while (this.pending) await new Promise(r => setTimeout(r, 10));
    await call('rec:track', false);
    try { await output.finalize(); } finally { await call('out:close', this.out, true); }
    await remux(this.id, 'raw.mp4', 'video.mp4');
    const c = canvas(480, 480 * this.size.h / this.size.w); context(c).drawImage(this.canvas, 0, 0, c.width, c.height);
    const b = await new Promise<Blob>(r => c.toBlob(x => r(x!), 'image/jpeg', 0.85));
    const item = await call<Item>('rec:finish', this.id, { title, w: this.size.w, h: this.size.h, duration, file: 'video.mp4', source: this.target.title, mode: 'video' });
    await call('lib:write', this.id, 'thumb.jpg', new Uint8Array(await b.arrayBuffer()));
    await call('lib:patch', this.id, {});
    return item;
  }
  async discard() {
    const o = this.output; this.output = null; clearInterval(this.timer);
    await this.reader?.cancel().catch(() => {});
    await o?.cancel().catch(() => {});
    if (this.out) { await call('out:close', this.out, false); await call('lib:discard', this.id); }
    await call('rec:track', false);
  }
  close() { clearInterval(this.timer); this.offs.forEach(f => f()); stopAll(this.screenStream); stopAll(this.camStream); stopAll(this.micStream); void this.audio?.close(); this.seg?.close(); }
}
