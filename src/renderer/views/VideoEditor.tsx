import { ArrowLeft, Camera, FileVideo, Film, ImagePlus, Mic, Pause, Play, Scissors, Share2, Square, Trash2, Undo2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n';
import { clock } from '../../shared/names';
import type { Clip, Item, Settings, VideoProject } from '../../shared/types';
import { call, libUrl } from '../bridge';
import { bytes, canvas, context, pngOf } from '../engine/assets';
import { fitSize, locate, probe, renderGif, renderVideo, srcUrl, total, type Quality } from '../engine/media';
import { thumbOf, uid } from '../editor/doc';
import { nameOf, saved } from '../editor/share';
import { Btn, Dialog, failed, Field, run, Seg, toast } from '../ui/kit';
import { titleOf, useItems } from './data';
import { Strip, Thumb } from './Strip';

const fine = (s: number) => `${clock(s)}.${Math.floor((s % 1) * 10)}`;
export function VideoEditor({ item, settings, back, open, created }: { item: Item; settings: Settings; back: () => void; open: (id: string) => void; created: (i: Item) => void }) {
  const [clips, setClips] = useState<Clip[] | null>(null), [sel, setSel] = useState<string | null>(null), [time, setTime] = useState(0), [playing, setPlaying] = useState(false), [dialog, setDialog] = useState<'export' | 'add' | null>(null), [voice, setVoice] = useState<string | null>(null), [recording, setRecording] = useState(false), [title, setTitle] = useState(item.title), [past, setPast] = useState<Clip[][]>([]), [size, setSize] = useState({ w: item.w || 1280, h: item.h || 720 });
  const video = useRef<HTMLVideoElement>(null), sound = useRef<HTMLAudioElement>(null), track = useRef<HTMLDivElement>(null), clockRef = useRef({ time: 0, last: 0 }), mic = useRef<{ r: MediaRecorder; s: MediaStream } | null>(null), pending = useRef(-1);
  const length = clips ? total(clips) : 0, here = clips ? locate(clips, time) : null, clip = here && clips![here.index];

  useEffect(() => {
    let live = true;
    void (async () => {
      const saved_ = await call<VideoProject>('lib:json', item.id, 'video.json').catch(() => null);
      if (saved_?.v === 1 && saved_.clips.length) { if (live) { setClips(saved_.clips); setVoice(saved_.narration ?? null); } return; }
      const p = await probe(libUrl(item.id, item.file ?? 'video.mp4'));
      if (!live) return;
      setSize({ w: p.w, h: p.h }); setClips([{ id: uid(), src: `${item.id}/${item.file ?? 'video.mp4'}`, kind: 'video', in: 0, out: p.duration }]);
      if (!item.duration || !item.w) void call('lib:patch', item.id, { duration: p.duration, w: p.w, h: p.h });
    })().catch(failed);
    return () => { live = false; mic.current?.s.getTracks().forEach(x => x.stop()); };
  }, [item.id, item.file, item.duration, item.w]);
  const store = (c: Clip[], v = voice) => run(call('lib:write', item.id, 'video.json', JSON.stringify({ v: 1, clips: c, narration: v } satisfies VideoProject)));
  const change = (c: Clip[]) => { setPast(p => [...p.slice(-50), clips!]); setClips(c); store(c); setTime(x => { const n = Math.min(x, total(c)); clockRef.current.time = n; return n; }); };
  /** Shows a moment: loads the right clip and moves its video there. */
  const seek = useCallback((at: number, list = clips) => {
    if (!list) return;
    const v = Math.max(0, Math.min(total(list), at)), h = locate(list, v), c = h && list[h.index], el = video.current;
    clockRef.current.time = v; setTime(v);
    if (sound.current && voice) sound.current.currentTime = v;
    if (!c || c.kind !== 'video' || !el) return;
    const src = srcUrl(c), to = c.in + h.offset;
    if (el.dataset.src !== src) { el.dataset.src = src; el.src = src; pending.current = to; } else el.currentTime = to;
  }, [clips, voice]);
  useEffect(() => { if (clips) seek(clockRef.current.time);   }, [clips]);
  useEffect(() => {
    if (!playing || !clips) return;
    let raf = 0, index = -1;
    clockRef.current.last = performance.now();
    if (voice && sound.current && !recording) { sound.current.currentTime = clockRef.current.time; void sound.current.play().catch(() => {}); }
    const step = (now: number) => {
      const r = clockRef.current, h = locate(clips, r.time), c = h && clips[h.index], el = video.current!;
      if (!h || !c) return;
      if (h.index !== index) { index = h.index; if (c.kind === 'video') { const to = c.in + h.offset, src = srcUrl(c); if (el.dataset.src !== src) { el.dataset.src = src; el.src = src; pending.current = to; } else if (Math.abs(el.currentTime - to) > 0.12) el.currentTime = to; el.muted = !!c.mute || recording; void el.play().catch(() => {}); } else el.pause(); }
      // Videos lead the clock, so picture and sound stay together; still images use real time.
      if (c.kind === 'video') { if (!el.seeking && el.readyState > 2 && pending.current < 0) r.time = Math.max(r.time, h.start + Math.max(0, el.currentTime - c.in)); if (el.ended || el.currentTime >= c.out - 0.01) r.time = h.start + c.out - c.in + 0.0001; } else r.time += (now - r.last) / 1000;
      r.last = now;
      if (r.time >= total(clips)) { r.time = total(clips); setTime(r.time); setPlaying(false); return; }
      setTime(r.time); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const el = video.current, a = sound.current;
    return () => { cancelAnimationFrame(raf); el?.pause(); a?.pause(); };
  }, [playing, clips, voice, recording]);
  const toggle = () => { if (!playing && time >= length - 0.05) seek(0); setPlaying(!playing); };
  const split = () => { if (!clips || !here || !clip || here.offset < 0.1 || clip.out - clip.in - here.offset < 0.1) return; const a = { ...clip, out: clip.in + here.offset }, b = { ...clip, id: uid(), in: clip.in + here.offset }; change([...clips.slice(0, here.index), a, b, ...clips.slice(here.index + 1)]); setSel(b.id); };
  const remove = () => { if (!clips || !sel) return; if (clips.length === 1) { toast(t('El video necesita al menos un clip', 'The video needs at least one clip')); return; } change(clips.filter(c => c.id !== sel)); setSel(null); };
  const frame = async () => {
    if (!clip) return;
    let c: HTMLCanvasElement;
    if (clip.kind === 'image') { const b = await createImageBitmap(await (await fetch(srcUrl(clip))).blob()); c = canvas(b.width, b.height); context(c).drawImage(b, 0, 0); }
    else { const v = video.current!; c = canvas(v.videoWidth, v.videoHeight); context(c).drawImage(v, 0, 0); }
    const i = await call<Item>('lib:image', await pngOf(c), c.width, c.height, { title: `${title || titleOf(item)} ${fine(time).replace(':', '.')}`, mode: 'frame' });
    created(i);
  };
  const narrate = async () => {
    if (recording) { mic.current?.r.stop(); return; }
    const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: settings.recorder.micId ? { ideal: settings.recorder.micId } : undefined, noiseSuppression: true, echoCancellation: true } }), r = new MediaRecorder(s, { mimeType: 'audio/webm;codecs=opus' }), parts: Blob[] = [];
    r.ondataavailable = e => parts.push(e.data);
    r.onstop = () => { s.getTracks().forEach(x => x.stop()); setRecording(false); setPlaying(false); run((async () => { const name = `voice${Date.now()}.webm`; await call('lib:write', item.id, name, await bytes(new Blob(parts))); setVoice(name); store(clips!, name); toast(t('Narración guardada', 'Narration saved')); })()); };
    mic.current = { r, s }; seek(0); r.start(500); setRecording(true); setPlaying(true);
  };
  const wasPlaying = useRef(false);
  useEffect(() => { if (wasPlaying.current && !playing && recording) mic.current?.r.stop(); wasPlaying.current = playing; }, [playing, recording]);
  const scrub = (e: React.PointerEvent) => { const b = track.current!.getBoundingClientRect(); seek((e.clientX - b.left) / b.width * length); };
  const trim = (e: React.PointerEvent, c: Clip, side: 'in' | 'out') => {
    e.stopPropagation(); e.preventDefault(); setSel(c.id); setPlaying(false);
    const b = track.current!.getBoundingClientRect(), k = length / b.width, x0 = e.clientX, el = e.currentTarget, orig = clips!;
    let next = orig;
    el.setPointerCapture(e.pointerId);
    const max = c.kind === 'image' ? 600 : (video.current?.dataset.src === srcUrl(c) && video.current.duration) || Math.max(c.out, 0);
    const mv = (m: PointerEvent) => { const d = (m.clientX - x0) * k; next = orig.map(q => q.id !== c.id ? q : side === 'in' && c.kind === 'video' ? { ...q, in: Math.max(0, Math.min(c.out - 0.1, c.in + d)) } : { ...q, out: Math.min(max, Math.max(c.in + 0.1, side === 'in' ? c.out - d : c.out + d)) }); setClips(next); };
    const end = () => { el.removeEventListener('pointermove', mv as EventListener); if (next !== orig) { setPast(p => [...p.slice(-50), orig]); store(next); } };
    el.addEventListener('pointermove', mv as EventListener); el.addEventListener('pointerup', end, { once: true });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).matches('input, select, textarea') || document.querySelector('dialog[open], .menu')) return; const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); toggle(); } else if (k === 's' && !e.ctrlKey) split(); else if (k === 'delete') remove(); else if (k === 'arrowleft') seek(time - (e.shiftKey ? 1 : 1 / 30)); else if (k === 'arrowright') seek(time + (e.shiftKey ? 1 : 1 / 30)); else if (k === 'home') seek(0); else if (k === 'end') seek(length); else if (k === 'z' && (e.ctrlKey || e.metaKey) && past.length) undo(); };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  });
  const undo = () => { const p = past[past.length - 1]; setPast(past.slice(0, -1)); setClips(p); store(p); };
  const chosen = clips?.find(c => c.id === sel);
  return <div className="editor video">
    <header className="bar"><Btn icon={ArrowLeft} kind="ghost" title={t('Volver', 'Back')} onClick={back} /><input className="title" aria-label={t('Título', 'Title')} placeholder={titleOf(item)} value={title} onChange={e => setTitle(e.target.value)} onBlur={() => { if (title !== item.title) void call('lib:patch', item.id, { title }); }} /><span className="grow" />
      <Btn icon={Undo2} kind="ghost" title={t('Deshacer', 'Undo')} disabled={!past.length} onClick={undo} /><Btn icon={Camera} onClick={() => run(frame())}>{t('Guardar fotograma', 'Save frame')}</Btn><Btn icon={Share2} kind="primary" disabled={!clips} onClick={() => { setPlaying(false); setDialog('export'); }}>{t('Exportar', 'Export')}</Btn></header>
    <div className="screen"><video ref={video} crossOrigin="anonymous" playsInline style={{ display: clip?.kind === 'video' ? undefined : 'none' }} onLoadedMetadata={e => { if (pending.current >= 0) { e.currentTarget.currentTime = pending.current; pending.current = -1; if (playing) void e.currentTarget.play().catch(() => {}); } }} onError={() => { if (video.current?.src) toast(t('No se puede leer este video', 'This video cannot be read'), undefined, true); }} />{clip?.kind === 'image' && <img src={srcUrl(clip)} alt="" />}{voice && <audio ref={sound} src={libUrl(item.id, voice)} />}{recording && <b className="live">{t('Grabando narración', 'Recording narration')}</b>}</div>
    <div className="timeline">
      <div className="controls"><Btn icon={playing ? Pause : Play} kind="primary" title={playing ? t('Pausa (Espacio)', 'Pause (Space)') : t('Reproducir (Espacio)', 'Play (Space)')} disabled={!clips} onClick={toggle} /><b className="time">{fine(time)}<em> / {fine(length)}</em></b><span className="sep" />
        <Btn icon={Scissors} kind="ghost" onClick={split}>{t('Dividir', 'Split')}</Btn><Btn icon={Trash2} kind="ghost" disabled={!sel} onClick={remove}>{t('Quitar parte', 'Remove part')}</Btn>
        {chosen?.kind === 'video' && <Btn icon={VolumeX} kind="ghost" on={!!chosen.mute} onClick={() => change(clips!.map(c => c.id === sel ? { ...c, mute: !c.mute } : c))}>{t('Silenciar', 'Mute')}</Btn>}
        {chosen && clips!.length > 1 && <><Btn kind="ghost" title={t('Mover antes', 'Move earlier')} onClick={() => { const i = clips!.indexOf(chosen); if (i) { const l = [...clips!]; l.splice(i, 1); l.splice(i - 1, 0, chosen); change(l); } }}>←</Btn><Btn kind="ghost" title={t('Mover después', 'Move later')} onClick={() => { const i = clips!.indexOf(chosen); if (i < clips!.length - 1) { const l = [...clips!]; l.splice(i, 1); l.splice(i + 1, 0, chosen); change(l); } }}>→</Btn></>}
        <span className="grow" /><Btn icon={recording ? Square : Mic} kind="ghost" on={recording} onClick={() => run(narrate())}>{recording ? t('Terminar', 'Finish') : voice ? t('Grabar otra narración', 'Record another narration') : t('Narrar', 'Narrate')}</Btn>{voice && !recording && <Btn kind="ghost" onClick={() => { setVoice(null); store(clips!, null); }}>{t('Quitar narración', 'Remove narration')}</Btn>}<Btn icon={ImagePlus} kind="ghost" onClick={() => setDialog('add')}>{t('Añadir clips', 'Add clips')}</Btn></div>
      <div className="track" ref={track} role="slider" tabIndex={0} aria-label={t('Posición', 'Position')} aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(time)} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPlaying(false); scrub(e); }} onPointerMove={e => { if (e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e); }}>
        {clips?.map(c => <div key={c.id} className={`clip ${c.kind}${sel === c.id ? ' on' : ''}`} style={{ width: `${(c.out - c.in) / length * 100}%` }} onPointerDown={() => setSel(c.id)}><i className="edge l" onPointerDown={e => trim(e, c, 'in')} />{c.kind === 'image' ? <img src={srcUrl(c)} alt="" draggable={false} /> : <Film size={16} />}<span>{fine(c.out - c.in)}{c.mute ? ' · ' + t('sin sonido', 'muted') : ''}</span><i className="edge r" onPointerDown={e => trim(e, c, 'out')} /></div>)}
        <i className="head" style={{ left: `${length ? time / length * 100 : 0}%` }} /></div>
    </div>
    <Strip current={item.id} open={open} />
    {dialog === 'export' && clips && <Export item={{ ...item, title }} settings={settings} clips={clips} voice={voice} size={size} close={() => setDialog(null)} created={created} />}
    {dialog === 'add' && <Add not={item.id} close={() => setDialog(null)} add={l => { run((async () => { const out: Clip[] = []; for (const i of l) { if (i.type === 'image') out.push({ id: uid(), src: `${i.id}/preview.png`, kind: 'image', in: 0, out: 4 }); else { const p = await probe(libUrl(i.id, i.file!)); out.push({ id: uid(), src: `${i.id}/${i.file}`, kind: 'video', in: 0, out: p.duration }); } } change([...clips!, ...out]); })()); setDialog(null); }} />}
  </div>;
}
export function Add({ add, close, not, only }: { add: (l: Item[]) => void; close: () => void; not?: string; only?: 'image' }) {
  const items = useItems().filter(i => i.id !== not && (only ? i.type === only : i.type !== 'guide')), [sel, setSel] = useState<string[]>([]);
  return <Dialog wide title={t('Elegir de la biblioteca', 'Choose from the library')} close={close} actions={<><Btn onClick={close}>{t('Cancelar', 'Cancel')}</Btn><Btn kind="primary" disabled={!sel.length} onClick={() => add(sel.map(id => items.find(i => i.id === id)!))}>{t(`Añadir ${sel.length || ''}`, `Add ${sel.length || ''}`)}</Btn></>}>
    <div className="cards small">{items.slice(0, 120).map(i => <button type="button" className="card" key={i.id} aria-pressed={sel.includes(i.id)} aria-label={titleOf(i)} onClick={() => setSel(s => s.includes(i.id) ? s.filter(x => x !== i.id) : [...s, i.id])}><span className="pic"><Thumb item={i} />{sel.includes(i.id) && <b className="order">{sel.indexOf(i.id) + 1}</b>}</span><b>{titleOf(i)}</b></button>)}</div>{!items.length && <p>{t('Todavía no hay nada que añadir.', 'There is nothing to add yet.')}</p>}</Dialog>;
}
function Export({ item, settings, clips, voice, size, close, created }: { item: Item; settings: Settings; clips: Clip[]; voice: string | null; size: { w: number; h: number }; close: () => void; created: (i: Item) => void }) {
  const [kind, setKind] = useState<'mp4' | 'gif'>('mp4'), [scale, setScale] = useState(0), [fps, setFps] = useState(30), [quality, setQuality] = useState<Quality>('high'), [progress, setProgress] = useState<number | null>(null), abort = useRef<AbortController>(null);
  const gif = kind === 'gif', max = scale || (gif ? 800 : 3840), out = fitSize(size.w, size.h, max), rate = gif ? Math.min(fps, 15) : fps, length = total(clips);
  const go = (where: 'file' | 'library') => run((async () => {
    const name = nameOf(item, settings);
    const path = where === 'file' ? await call<string | null>('save:path', name, [kind]) : null;
    if (where === 'file' && !path) return;
    const ctl = abort.current = new AbortController();
    setProgress(0);
    let last = 0;
    const o = { ...out, fps: rate, signal: ctl.signal, progress: (v: number) => { if (performance.now() - last > 120) { last = performance.now(); setProgress(v); } } };
    try {
      if (gif) { await call('save:to', path, await renderGif(clips, o)); saved(path!); close(); return; }
      const narration = voice ? await (await fetch(libUrl(item.id, voice))).blob() : null;
      const made = where === 'library' ? await call<Item>('lib:blank', 'video', { title: `${name} (${t('editado', 'edited')})`, ...out, duration: length, file: 'video.mp4' }, {}) : null;
      const h = made ? await call<number>('out:library', made.id, 'video.mp4') : await call<number>('out:path', path);
      try { await renderVideo(clips, h, { ...o, quality, narration }); await call('out:close', h, true); } catch (e) { await call('out:close', h, false); if (made) await call('lib:remove', [made.id]); throw e; }
      if (made) { await videoThumb(made); created(made); } else saved(path!);
      close();
    } catch (e) { setProgress(null); if (!ctl.signal.aborted) throw e; }
  })());
  const stop = () => { abort.current?.abort(); setProgress(null); };
  return <Dialog title={t('Exportar', 'Export')} close={() => { stop(); close(); }} actions={progress !== null ? <Btn onClick={stop}>{t('Cancelar', 'Cancel')}</Btn> : <>{!gif && <Btn onClick={() => go('library')}>{t('Guardar en la biblioteca', 'Save to the library')}</Btn>}<Btn icon={FileVideo} kind="primary" onClick={() => go('file')}>{t('Guardar archivo', 'Save file')}</Btn></>}>
    {progress !== null ? <div className="progress"><b>{Math.round(progress * 100)}%</b><progress max={1} value={progress} /></div> : <>
      <Seg label={t('Formato', 'Format')} value={kind} set={setKind} options={[{ v: 'mp4', label: 'MP4' }, { v: 'gif', label: 'GIF' }]} />
      <Field label={t('Tamaño', 'Size')}><select value={scale} onChange={e => setScale(+e.target.value)}><option value={0}>{t('Recomendado', 'Recommended')} ({out.w} × {out.h})</option>{[3840, 1920, 1280, 800, 480].filter(v => v < Math.max(size.w, size.h)).map(v => { const f = fitSize(size.w, size.h, v); return <option key={v} value={v}>{f.w} × {f.h}</option>; })}</select></Field>
      <Seg label="FPS" value={rate} set={setFps} options={(gif ? [5, 10, 15] : [15, 30, 60]).map(v => ({ v, label: `${v} fps` }))} />
      {!gif && <Seg label={t('Calidad', 'Quality')} value={quality} set={setQuality} options={[{ v: 'low', label: t('Ligera', 'Light') }, { v: 'medium', label: t('Media', 'Medium') }, { v: 'high', label: t('Alta', 'High') }]} />}
      {gif && length > 30 && <p className="note">{t('Un GIF de más de 30 segundos pesa mucho. Recorta el video o usa MP4.', 'A GIF longer than 30 seconds is very large. Trim the video or use MP4.')}</p>}</>}
  </Dialog>;
}
/** First useful frame of a video, for the library. */
export async function videoThumb(i: Item) {
  const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.preload = 'auto'; v.src = libUrl(i.id, i.file ?? 'video.mp4');
  await new Promise<void>((ok, no) => { v.onloadeddata = () => ok(); v.onerror = () => no(new Error(t('No se puede leer este video', 'This video cannot be read'))); });
  if (v.duration > 1 && Number.isFinite(v.duration)) { v.currentTime = 0.5; await new Promise(r => { v.onseeked = r; }); }
  const c = canvas(v.videoWidth, v.videoHeight); context(c).drawImage(v, 0, 0);
  await call('lib:write', i.id, 'thumb.jpg', await thumbOf(c));
  await call('lib:patch', i.id, { w: c.width, h: c.height, ...(Number.isFinite(v.duration) ? { duration: v.duration } : {}), updated: Date.now() });
  v.removeAttribute('src'); v.load();
}
