import { Download, Images, LayoutTemplate, ScanLine, Settings2, Wand2, type LucideIcon } from 'lucide-react';
import { Fragment, StrictMode, useCallback, useEffect, useRef, useState, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { setLang, t } from '../shared/i18n';
import type { AfterCapture, CaptureRequest, Item, Settings, Update } from '../shared/types';
import { call, libUrl, on } from './bridge';
import { bytes, canvas, context, decode, pngOf, toBlob } from './engine/assets';
import { remux } from './engine/media';
import { plain, recognize, type Line } from './engine/ocr';
import { TextResult } from './editor/Dialogs';
import { loadDoc, store } from './editor/doc';
import { Editor } from './editor/Editor';
import { copyImage, nameOf, quickSave, shareEntries, unpack } from './editor/share';
import { renderFinal } from './engine/draw';
import { applyTheme, Btn, Dialog, failed, run, toast, Toasts } from './ui/kit';
import { Batch, Templates } from './views/Compose';
import { allItems, refresh, useItems, watch } from './views/data';
import { GuideEditor } from './views/GuideEditor';
import { Home } from './views/Home';
import { Library } from './views/Library';
import { SettingsView } from './views/Settings';
import { VideoEditor, videoThumb } from './views/VideoEditor';
import './tokens.css';
import './ui/kit.css';
import './app.css';

type Pick = { name: string; ext: string; path: string; data?: Uint8Array };
type View = 'home' | 'library' | 'templates' | 'batch' | 'settings';
interface Info { version: string; update: Update | null; badKeys: string[]; wayland: boolean; screen: string }

async function addPixels(c: HTMLCanvasElement, p: Partial<Item>) { return call<Item>('lib:image', await pngOf(c), c.width, c.height, p); }
async function fromImage(data: Uint8Array | Blob, type: string, title: string) {
  let c: HTMLCanvasElement;
  if (type === 'image/svg+xml') {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type })), i = new Image(); i.src = url;
    try { await i.decode(); } finally { URL.revokeObjectURL(url); }
    c = canvas(i.naturalWidth || 1024, i.naturalHeight || 1024); context(c).drawImage(i, 0, 0, c.width, c.height);
  } else { const b = await decode(data, type); c = canvas(b.width, b.height); context(c).drawImage(b, 0, 0); b.close(); }
  return addPixels(c, { title, mode: 'file' });
}
async function fromPdf(data: Uint8Array, title: string) {
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdf.getDocument({ data: data.slice() }).promise, out: Item[] = [], n = Math.min(doc.numPages, 60);
  for (let i = 1; i <= n; i++) { const p = await doc.getPage(i), v = p.getViewport({ scale: 2 }), c = canvas(v.width, v.height); await p.render({ canvas: c, viewport: v, background: '#ffffff' }).promise; out.push(await addPixels(c, { title: doc.numPages > 1 ? `${title} ${i}` : title, mode: 'pdf' })); }
  if (doc.numPages > n) toast(t(`Se abrieron las primeras ${n} páginas`, `The first ${n} pages were opened`));
  await doc.loadingTask.destroy();
  return out;
}
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml' };
async function importAll(files: Pick[]) {
  const out: Item[] = [];
  for (const f of files) try {
    if (f.ext === 'pdf') out.push(...await fromPdf(f.data!, f.name));
    else if (f.ext === 'zarpa') out.push(await unpack(new TextDecoder().decode(f.data)));
    else if (!f.data) { const i = await call<Item>('lib:video', f.path, { title: f.name, mode: 'file' }); try { await videoThumb(i); out.push(i); } catch (e) { await call('lib:remove', [i.id]); throw e; } }
    else out.push(await fromImage(f.data, MIME[f.ext] ?? `image/${f.ext}`, f.name));
  } catch (e) { console.error(e); toast(t(`No se pudo abrir ${f.name}.${f.ext}`, `${f.name}.${f.ext} could not be opened`), undefined, true); }
  return out;
}
/** A short noise shaped like a shutter, made here so that no sound file is needed. */
function click() {
  const a = new AudioContext(), b = a.createBuffer(1, a.sampleRate * 0.12, a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) { const x = i / a.sampleRate; d[i] = (Math.random() * 2 - 1) * (Math.exp(-x * 90) + (x > 0.055 ? Math.exp(-(x - 0.055) * 110) * 0.7 : 0)) * 0.3; }
  const s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(); s.onended = () => void a.close();
}

class Guard extends Component<{ children: ReactNode; reset: () => void }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override render() { return this.state.error ? <div className="empty"><h2>{t('Esta vista falló', 'This view failed')}</h2><p>{this.state.error.message}</p><Btn kind="primary" onClick={() => { this.setState({ error: null }); this.props.reset(); }}>{t('Volver al inicio', 'Back to start')}</Btn></div> : this.props.children; }
}
function Webcam({ settings, done, close }: { settings: Settings; done: (i: Item) => void; close: () => void }) {
  const ref = useRef<HTMLVideoElement>(null), [ok, setOk] = useState(false);
  useEffect(() => { let s: MediaStream | null = null, live = true; call<boolean>('rec:allow', 'camera').then(ok => { if (!ok) throw new Error(t('El sistema negó el permiso de la cámara. Actívalo en la configuración de privacidad.', 'The system denied the camera. Turn it on in the privacy settings.')); }).then(() => navigator.mediaDevices.getUserMedia({ video: { deviceId: settings.recorder.camId ? { ideal: settings.recorder.camId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } } })).then(async x => { s = x; if (!live) { x.getTracks().forEach(q => q.stop()); return; } ref.current!.srcObject = x; await ref.current!.play(); setOk(true); }).catch(e => { failed((e as Error).name === 'NotFoundError' ? new Error(t('No hay ninguna cámara conectada', 'No camera is connected')) : e); close(); }); return () => { live = false; s?.getTracks().forEach(q => q.stop()); };   }, []);
  return <Dialog wide title={t('Foto con la cámara', 'Camera photo')} close={close} actions={<Btn kind="primary" disabled={!ok} onClick={() => run((async () => { const v = ref.current!, c = canvas(v.videoWidth, v.videoHeight), q = context(c); q.translate(c.width, 0); q.scale(-1, 1); q.drawImage(v, 0, 0); done(await addPixels(c, { title: t('Foto', 'Photo'), mode: 'webcam' })); close(); })())}>{t('Tomar foto', 'Take photo')}</Btn>}><video ref={ref} muted playsInline className="webcam" /></Dialog>;
}
const NAV: { v: View; icon: LucideIcon; name: () => string }[] = [{ v: 'home', icon: ScanLine, name: () => t('Capturar', 'Capture') }, { v: 'library', icon: Images, name: () => t('Biblioteca', 'Library') }, { v: 'templates', icon: LayoutTemplate, name: () => t('Plantillas', 'Templates') }, { v: 'batch', icon: Wand2, name: () => t('Lotes', 'Batch') }, { v: 'settings', icon: Settings2, name: () => t('Ajustes', 'Settings') }];

function App({ first, info }: { first: Settings; info: Info }) {
  const [s, setS] = useState(first), [view, setView] = useState<View>('home'), [open, setOpen] = useState<string | null>(null), [bad, setBad] = useState(info.badKeys), [clouds, setClouds] = useState<{ name: string; dir: string }[]>([]), [ids, setIds] = useState<string[]>([]), [text, setText] = useState<Uint8Array | null>(null), [cam, setCam] = useState(false), [lost, setLost] = useState<string[]>([]), [update, setUpdate] = useState(info.update), [over, setOver] = useState(false);
  const items = useItems(), item = items.find(i => i.id === open), ref = useRef(s);
  ref.current = s;
  const setSettings = useCallback((p: Partial<Settings>) => { setS(x => ({ ...x, ...p })); run(call('settings:set', p)); }, []);
  setLang(s.lang);
  useEffect(() => { document.documentElement.lang = s.lang; }, [s.lang]);
  useEffect(() => { applyTheme(s.theme); const m = matchMedia('(prefers-color-scheme: dark)'), f = () => applyTheme(s.theme); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [s.theme]);
  const show = useCallback(async (i: Item | string) => { await refresh(); setOpen(typeof i === 'string' ? i : i.id); }, []);
  /** New pictures get their preview, then follow the chosen route. */
  const arrived = useCallback(async (i: Item, after: AfterCapture) => {
    const c = ref.current;
    if (c.sound) click();
    if (i.type !== 'image') { await show(i); return; }
    const { doc, assets } = await loadDoc(i.id);
    if (after === 'editor') await show(i);
    const pic = await store(i.id, doc, assets, false);
    await call('lib:patch', i.id, { updated: i.updated + 1 });
    if (after === 'clipboard' || (c.copyAlways && !i.tags.includes('time-lapse'))) await copyImage(Promise.resolve(pic), after !== 'clipboard');
    if (after === 'file') await quickSave(Promise.resolve(pic), i, c);
    if (c.autoOcr && doc.base) { const b = assets.get(doc.base)!; if (b.width * b.height < 2e7) { const l = await recognize(b); await call('lib:patch', i.id, { ocr: l.map(x => x.text).join('\n').slice(0, 20000) }); } }
  }, [show]);
  const files = useCallback(async (l: Pick[]) => { const out = await importAll(l); await refresh(); for (const i of out) if (i.type === 'image' && i.mode !== 'template') { const { doc, assets } = await loadDoc(i.id); await store(i.id, doc, assets, false); } await refresh(); if (out.length === 1) setOpen(out[0].id); else if (out.length) { setOpen(null); setView('library'); } }, []);
  const created = useCallback((i: Item) => run((async () => { if (i.type === 'image') { const { doc, assets } = await loadDoc(i.id); await document.fonts.ready; await store(i.id, doc, assets, false); } await show(i); })()), [show]);
  useEffect(() => {
    const offs = [watch(), on('captured', (i: Item, a: AfterCapture) => run(arrived(i, a))), on('files', (l: Pick[]) => run(files(l))), on('text', (d: Uint8Array) => setText(d)), on('webcam', () => setCam(true)), on('toast', (x: string) => toast(x)), on('update', (u: Update) => setUpdate(u)), on('settings', (n: Settings, k: string[]) => { setS(n); setBad(k); }),
      on('flush', () => { setOpen(null); setTimeout(() => void call('app:flushed'), 700); })];
    void refresh().then(() => call('app:ready')); void call<typeof clouds>('share:clouds').then(setClouds); void call<string[]>('lib:unfinished').then(setLost);
    return () => offs.forEach(f => f());
  }, [arrived, files]);
  const paste = useCallback(() => run((async () => { const i = await call<{ type: string; data: Uint8Array } | null>('clip:read'); if (!i) { toast(t('No hay ninguna imagen en el portapapeles', 'There is no image in the clipboard')); return; } created(await fromImage(i.data, i.type, '')); })()), [created]);
  const pick = () => run(call<Pick[]>('pick:open', 'any').then(files));
  useEffect(() => { const f = (e: KeyboardEvent) => { if (open || !(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).matches('input, textarea')) return; if (e.key === 'v') { e.preventDefault(); paste(); } if (e.key === 'o') { e.preventDefault(); pick(); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const recover = () => run((async () => { for (const id of lost) { try { await remux(id, 'raw.mp4', 'video.mp4'); const i = await call<Item>('rec:finish', id, { title: t('Grabación recuperada', 'Recovered recording'), file: 'video.mp4', mode: 'video' }); await videoThumb(i); } catch (e) { console.error(e); toast(t('Una grabación no se pudo recuperar', 'One recording could not be recovered'), undefined, true); } } setLost([]); await refresh(); })());
  const share = (i: Item) => shareEntries({ item: i, settings: s, clouds, get: async () => { const { doc, assets } = await loadDoc(i.id); await document.fonts.ready; return renderFinal(doc, assets); } });
  const back = () => { setOpen(null); };
  return <div className="app" onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={e => { if (e.target === e.currentTarget) setOver(false); }} onDrop={e => { setOver(false); if (e.defaultPrevented) return; e.preventDefault(); const l = [...e.dataTransfer.files].map(f => window.zarpa.pathOf(f)).filter(Boolean); if (l.length) run(call<Pick[]>('pick:dropped', l).then(files)); }}>
    <nav className="rail" aria-label={t('Secciones', 'Sections')}><svg className="mark" viewBox="0 0 48 48" aria-label="WaterMirror Capture"><path d="M24 5c1.2 8 3.5 10.5 11 12-7.5 1.5-9.8 4-11 12-1.2-8-3.5-10.5-11-12 7.5-1.5 9.8-4 11-12zM7 34c9 5.5 25 5.5 34 0M15 42c5 2.5 13 2.5 18 0" /></svg>{NAV.map(n => <Fragment key={n.v}>{n.v === 'settings' && update && <button type="button" className="new" title={t(`Descargar WaterMirror Capture ${update.version}`, `Download WaterMirror Capture ${update.version}`)} onClick={() => void call('app:url', update.url)}><Download size={21} /><span>{t('Actualizar', 'Update')}</span></button>}<button type="button" aria-current={!open && view === n.v ? 'page' : undefined} onClick={() => { setOpen(null); setView(n.v); }}><n.icon size={21} /><span>{n.name()}</span></button></Fragment>)}</nav>
    <main><Guard key={open ?? view} reset={() => { setOpen(null); setView('home'); }}>
      {item?.type === 'image' ? <Editor key={item.id} item={item} settings={s} setSettings={setSettings} clouds={clouds} back={back} open={setOpen} /> : item?.type === 'video' ? <VideoEditor key={item.id} item={item} settings={s} back={back} open={setOpen} created={created} /> : item?.type === 'guide' ? <GuideEditor key={item.id} item={item} settings={s} back={back} open={setOpen} created={created} />
        : view === 'home' ? <Home settings={s} setSettings={setSettings} capture={(r: CaptureRequest) => run(call('capture', r))} open={setOpen} paste={paste} pick={pick} /> : view === 'library' ? <Library settings={s} open={setOpen} batch={l => { setIds(l); setView('batch'); }} template={l => { setIds(l); setView('templates'); }} share={share} /> : view === 'templates' ? <Templates ids={ids} setIds={setIds} created={created} /> : view === 'batch' ? <Batch ids={ids} setIds={setIds} settings={s} /> : <SettingsView s={s} set={setSettings} bad={bad} info={info} />}
    </Guard></main>
    {over && <div className="over">{t('Suelta para abrir', 'Drop to open')}</div>}
    {text && <TextResult read={() => readText(text)} close={() => setText(null)} />}
    {cam && <Webcam settings={s} close={() => setCam(false)} done={created} />}
    {lost.length > 0 && <Dialog title={t('Hay una grabación sin terminar', 'There is an unfinished recording')} close={() => setLost([])} actions={<><Btn kind="danger" onClick={() => { run(Promise.all(lost.map(id => call('lib:discard', id)))); setLost([]); }}>{t('Borrarla', 'Delete it')}</Btn><Btn kind="primary" onClick={recover}>{t('Recuperar', 'Recover')}</Btn></>}><p>{t('El programa se cerró mientras grababa. Se puede recuperar casi todo.', 'The program closed while recording. Almost all of it can be recovered.')}</p></Dialog>}
    <Toasts />
  </div>;
}
const readText = async (d: Uint8Array): Promise<Line[]> => recognize(await decode(d));

/** Used by the end to end checks. */
Object.assign(window, { zarpaTest: { allItems, recognize, plain, decode, toBlob, bytes, libUrl, nameOf } });
void (async () => {
  const [s, info] = await Promise.all([call<Settings>('settings:get'), call<Info>('app:info')]);
  setLang(s.lang); applyTheme(s.theme);
  createRoot(document.getElementById('root')!).render(<StrictMode><App first={s} info={info} /></StrictMode>);
})();
