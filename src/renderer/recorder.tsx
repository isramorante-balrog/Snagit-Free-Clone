import { ArrowUpRight, Camera, Eraser, GripHorizontal, Mic, MousePointerClick, Pause, PenLine, Play, Square, SquareDashed, Trash2, Undo2, Volume2, X, CircleDot, Maximize2, Hash } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { t, setLang } from '../shared/i18n';
import { clock, fileName } from '../shared/names';
import type { RecorderSettings, RecordTarget, Settings } from '../shared/types';
import { call, platform } from './bridge';
import { Recorder } from './engine/recorder';
import { applyTheme, Btn, Seg } from './ui/kit';
import './tokens.css';
import './ui/kit.css';
import './recorder.css';

const TOOLS = [['pen', PenLine, 'Lápiz', 'Pen'], ['arrow', ArrowUpRight, 'Flecha', 'Arrow'], ['rect', SquareDashed, 'Recuadro', 'Frame'], ['step', Hash, 'Número', 'Number']] as const;
const COLORS = ['#e5341d', '#f2a007', '#1f9d61', '#1b76d2', '#ffffff'];
function App({ settings, target }: { settings: Settings; target: RecordTarget }) {
  const [o, setO] = useState(settings.recorder), [state, setState] = useState<'setup' | 'count' | 'on' | 'saving'>('setup'), [error, setError] = useState(''), [ready, setReady] = useState(false);
  const [time, setTime] = useState(0), [level, setLevel] = useState(0), [paused, setPaused] = useState(false), [n, setN] = useState(0), [tool, setTool] = useState<string | null>(null), [color, setColor] = useState(COLORS[0]), [full, setFull] = useState(false);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]), [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const rec = useRef<Recorder>(null), prev = useRef<HTMLCanvasElement>(null), ending = useRef(false);
  const devices = useCallback(async () => { const d = await navigator.mediaDevices.enumerateDevices(); setMics(d.filter(x => x.kind === 'audioinput' && x.deviceId !== 'communications')); setCams(d.filter(x => x.kind === 'videoinput')); }, []);
  const stop = useCallback(async () => {
    if (ending.current || !rec.current) return;
    ending.current = true; setState('saving');
    try { await rec.current.stop(fileName(settings.nameTemplate.replace(/^Captura /, 'Grabación ').replace(/^Capture /, 'Recording '), { created: Date.now(), title: target.title })); rec.current.close(); await call('rec:close'); }
    catch (e) { setError(String((e as Error).message)); setState('setup'); setReady(false); }
  }, [settings.nameTemplate, target.title]);
  useEffect(() => {
    const r = new Recorder(target, settings.recorder);
    rec.current = r;
    r.onEnd = why => { if (r.recording) { setError(why === 'screen' ? t('El sistema dejó de compartir la pantalla.', 'The system stopped sharing the screen.') : why); void stop(); } };
    void (async () => {
      try { const lost = await r.open(); setO(r.o); setReady(true); if (lost) setError(why(lost)); if (r.o.camBlur) await r.setBlur(true); } catch (e) { setError(why(e)); setReady(!!r.canvas.width && String(e).includes('getDisplayMedia') === false && !!r.elapsed); }
      await devices();
    })();
    const timer = setInterval(() => { setTime(r.elapsed); setLevel(r.level); const c = prev.current; if (c && !r.recording) { c.width = 208; c.height = Math.max(1, Math.round(208 * r.size.h / r.size.w)); c.getContext('2d')!.drawImage(r.canvas, 0, 0, c.width, c.height); } }, 100);
    return () => { clearInterval(timer); r.close(); };
     
  }, []);
  const why = (e: unknown) => (e as Error).name === 'NotAllowedError' ? t('El sistema negó el permiso. Actívalo en la configuración de privacidad.', 'The system denied permission. Turn it on in the privacy settings.') : (e as Error).name === 'NotFoundError' ? t('No se encontró ese dispositivo.', 'That device was not found.') : String((e as Error).message);
  const save = (next: RecorderSettings) => { setO(next); rec.current!.o = next; void call('settings:set', { recorder: next }); };
  const set = (p: Partial<RecorderSettings>) => {
    const next = { ...rec.current!.o, ...p };
    save(next); setError('');
    void (async () => {
      const r = rec.current!;
      try { if ('mic' in p || 'micId' in p) await r.setMic(next.mic, next.micId); if ('cam' in p || 'camId' in p) await r.setCam(next.cam, next.camId); if ('camBlur' in p) await r.setBlur(next.camBlur); if ('cam' in p || 'mic' in p) await devices(); }
      catch (e) { setError(why(e)); save(r.o); }
    })();
  };
  const start = async () => {
    setState('count'); await call('rec:resize', 74);
    for (let i = o.countdown; i > 0; i--) { setN(i); await new Promise(r => setTimeout(r, 1000)); }
    try { await rec.current!.start(); setState('on'); } catch (e) { setError(why(e)); setState('setup'); await call('rec:resize', 292); }
  };
  const pick = (name: string | null, c = color) => { setTool(name); setColor(c); void call('rec:draw', name, c); };
  const discard = async () => { ending.current = true; await rec.current!.discard(); await call('rec:close'); };
  const close = () => void call('rec:close');

  if (state === 'on' || state === 'count' || state === 'saving') return <div className="strip">
    <GripHorizontal className="grip" size={18} />
    {state === 'count' ? <><b className="n">{n || '…'}</b><span className="grow">{t('Preparando', 'Getting ready')}</span></> : state === 'saving' ? <span className="grow">{t('Guardando el video…', 'Saving the video…')}</span> : <>
      <i className={paused ? 'dot off' : 'dot'} /><b className="time">{clock(time)}</b>
      <Btn icon={paused ? Play : Pause} kind="ghost" title={paused ? t('Seguir', 'Resume') : t('Pausa', 'Pause')} onClick={() => { rec.current!.pause(); setPaused(rec.current!.paused); }} />
      <span className="sep" />
      {TOOLS.map(([k, I, es, en]) => <Btn key={k} icon={I} kind="ghost" title={t(es, en)} on={tool === k} onClick={() => pick(tool === k ? null : k)} />)}
      {tool && <>{COLORS.map(c => <button key={c} className={`sw${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => pick(tool, c)} />)}<Btn icon={Undo2} kind="ghost" title={t('Deshacer', 'Undo')} onClick={() => void call('rec:frame', 'undo')} /><Btn icon={Eraser} kind="ghost" title={t('Borrar dibujos', 'Clear drawings')} onClick={() => void call('rec:frame', 'clear')} /></>}
      <span className="grow" />
      {o.cam && !tool && <Btn icon={Maximize2} kind="ghost" title={t('Cámara a pantalla completa', 'Full screen camera')} on={full} onClick={() => { rec.current!.camFull = !full; setFull(!full); }} />}
      <Btn icon={Trash2} kind="ghost" title={t('Descartar', 'Discard')} onClick={() => void discard()} />
      <Btn icon={Square} kind="primary" onClick={() => void stop()}>{t('Terminar', 'Finish')}</Btn></>}
  </div>;
  const row = (I: typeof Mic, label: string, on: boolean, flip: (v: boolean) => void, more?: React.ReactNode, disabled = false) => <div className="row"><button type="button" className={`src${on ? ' on' : ''}`} aria-pressed={on} disabled={disabled} onClick={() => flip(!on)}><I size={17} />{label}</button>{on && more}</div>;
  return <div className="setup">
    <header><GripHorizontal className="grip" size={18} /><b>{t('Grabar video', 'Record video')}</b><span>{target.rect.w} × {target.rect.h}</span><Btn icon={X} kind="ghost" title={t('Cancelar', 'Cancel')} onClick={close} /></header>
    <main>
      <div className="left"><canvas ref={prev} aria-label={t('Vista previa', 'Preview')} />
        <Seg label="FPS" value={o.fps} set={fps => set({ fps })} options={[{ v: 15, label: '15' }, { v: 30, label: '30 fps' }, { v: 60, label: '60' }]} />
        <Seg label={t('Calidad', 'Quality')} value={o.quality} set={quality => set({ quality })} options={[{ v: 'low', label: t('Ligera', 'Light') }, { v: 'medium', label: t('Media', 'Medium') }, { v: 'high', label: t('Alta', 'High') }]} /></div>
      <div className="right">
        {row(Mic, t('Micrófono', 'Microphone'), o.mic, mic => set({ mic }), <><select aria-label={t('Micrófono', 'Microphone')} value={o.micId} onChange={e => set({ micId: e.target.value })}><option value="">{t('Predeterminado', 'Default')}</option>{mics.filter(m => m.deviceId && m.deviceId !== 'default').map(m => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}</select><meter min={0} max={1} value={Math.min(1, level)} /></>)}
        {row(Volume2, t('Sonido del equipo', 'Computer sound'), o.system, system => { save({ ...rec.current!.o, system }); location.reload(); }, undefined, platform === 'linux')}
        {row(Camera, t('Cámara', 'Camera'), o.cam, cam => set({ cam }), <select aria-label={t('Cámara', 'Camera')} value={o.camId} onChange={e => set({ camId: e.target.value })}><option value="">{t('Predeterminada', 'Default')}</option>{cams.filter(m => m.deviceId).map(m => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}</select>)}
        {o.cam && <div className="row cam"><Seg label={t('Forma', 'Shape')} value={o.camShape} set={camShape => set({ camShape })} options={[{ v: 'circle', label: '●' , title: t('Círculo', 'Circle') }, { v: 'rounded', label: '▢', title: t('Redondeada', 'Rounded') }, { v: 'square', label: '▭', title: t('Rectángulo', 'Rectangle') }]} /><Seg label={t('Esquina', 'Corner')} value={o.camCorner} set={camCorner => set({ camCorner })} options={[{ v: 'tl', label: '↖', title: t('Arriba a la izquierda', 'Top left') }, { v: 'tr', label: '↗', title: t('Arriba a la derecha', 'Top right') }, { v: 'bl', label: '↙', title: t('Abajo a la izquierda', 'Bottom left') }, { v: 'br', label: '↘', title: t('Abajo a la derecha', 'Bottom right') }]} /><input type="range" aria-label={t('Tamaño de la cámara', 'Camera size')} min={12} max={45} value={o.camSize} onChange={e => set({ camSize: +e.target.value })} /><button type="button" className={`src${o.camBlur ? ' on' : ''}`} aria-pressed={o.camBlur} onClick={() => set({ camBlur: !o.camBlur })}>{t('Fondo borroso', 'Blur background')}</button></div>}
        {row(MousePointerClick, t('Resaltar clics', 'Highlight clicks'), o.clicks, clicks => set({ clicks }), <button type="button" className={`src${o.highlight ? ' on' : ''}`} aria-pressed={o.highlight} onClick={() => set({ highlight: !o.highlight })}>{t('Halo del puntero', 'Pointer halo')}</button>)}
      </div>
    </main>
    <footer>{error ? <span className="err" role="alert">{error}</span> : <span className="grow">{t('Esta barra no sale en el video', 'This bar does not appear in the video')}</span>}
      <select aria-label={t('Cuenta atrás', 'Countdown')} value={o.countdown} onChange={e => set({ countdown: +e.target.value })}>{[0, 3, 5, 10].map(s => <option key={s} value={s}>{s ? t(`Empezar en ${s} s`, `Start in ${s} s`) : t('Empezar ya', 'Start now')}</option>)}</select>
      <Btn icon={CircleDot} kind="primary" disabled={!ready} onClick={() => void start()}>{t('Grabar', 'Record')}</Btn></footer>
  </div>;
}
void (async () => {
  const [s, target] = await Promise.all([call<Settings>('settings:get'), call<RecordTarget | null>('rec:target')]);
  setLang(s.lang); applyTheme(s.theme); document.documentElement.lang = s.lang;
  if (target) createRoot(document.getElementById('root')!).render(<App settings={s} target={target} />);
})();
