import { FolderOutput, ImagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../shared/i18n';
import { findSensitive } from '../../shared/redact';
import { NO_FX, type Doc, type Effects, type Item, type Obj, type Rect, type Settings } from '../../shared/types';
import { call, libUrl } from '../bridge';
import { bytes, canvas, context, decode, toBlob } from '../engine/assets';
import { renderFinal } from '../engine/draw';
import { recognize } from '../engine/ocr';
import { resized } from '../engine/pixels';
import { fit, loadDoc, starting, uid } from '../editor/doc';
import { encode, nameOf } from '../editor/share';
import { Btn, Field, run, Seg, Slider, Switch, toast } from '../ui/kit';
import { titleOf, useItems } from './data';
import { Thumb } from './Strip';
import { Add } from './VideoEditor';

function Chosen({ ids, set }: { ids: string[]; set: (l: string[]) => void }) {
  const items = useItems(), [adding, setAdding] = useState(false), list = ids.map(id => items.find(i => i.id === id)).filter((i): i is Item => !!i);
  return <><div className="cards small">{list.map((i, n) => <div className="card" key={i.id}><span className="pic"><Thumb item={i} /><b className="order">{n + 1}</b><button type="button" className="rm" aria-label={t('Quitar', 'Remove')} onClick={() => set(ids.filter(x => x !== i.id))}><X size={14} /></button></span><b>{titleOf(i)}</b></div>)}<button type="button" className="card plus" onClick={() => setAdding(true)}><ImagePlus size={24} />{t('Añadir', 'Add')}</button></div>{adding && <Add only="image" close={() => setAdding(false)} add={l => { set([...new Set([...ids, ...l.map(i => i.id)])]); setAdding(false); }} />}</>;
}
const LAYOUTS: { id: string; name: () => string; cells: string }[] = [
  { id: 'steps', name: () => t('Pasos en vertical', 'Vertical steps'), cells: 'steps' }, { id: 'compare', name: () => t('Antes y después', 'Before and after'), cells: 'compare' }, { id: 'grid', name: () => t('Cuadrícula', 'Grid'), cells: 'grid' },
  { id: 'line', name: () => t('Línea de tiempo', 'Timeline'), cells: 'line' }, { id: 'feature', name: () => t('Una grande y detalles', 'One large and details'), cells: 'feature' }, { id: 'cards', name: () => t('Tarjetas con texto', 'Cards with text'), cells: 'cards' }];
/** Places the pictures and leaves every text as an object that can be edited. */
async function compose(layout: string, title: string, list: Item[], dark: boolean) {
  const W = 1600, M = 64, G = 40, pics = await Promise.all(list.map(async i => decode(await (await fetch(libUrl(i.id, 'preview.png'))).blob()))), objects: Obj[] = [], st = starting(1300), ink = dark ? '#f3f6f7' : '#1a2024', soft = dark ? '#a9b5bc' : '#5a666e', files: Record<string, Uint8Array> = {}, seen = new Map<number, string>();
  const text = (s: string, x: number, y: number, w: number, size: number, bold = true, color = ink, align: 'left' | 'center' = 'left') => { const o = fit({ id: uid(), type: 'text', x, y, w, h: 0, text: s, style: { ...st.text, size, bold, color, stroke: color, align } }); objects.push(o); return o.h; };
  const place = async (n: number, r: Rect) => { const p = pics[n], k = Math.min(r.w / p.width, r.h / p.height, 1.5), w = p.width * k, h = p.height * k; if (!seen.has(n)) { const c = canvas(p.width, p.height); context(c).drawImage(p, 0, 0); const name = `p${n}.png`; files[name] = await bytes(await toBlob(c)); seen.set(n, name); } const o: Obj = { id: uid(), type: 'image', asset: seen.get(n), x: r.x + (r.w - w) / 2, y: r.y, w, h, style: { ...st.image, shadow: true } }; objects.push(o); return o; };
  const badge = (n: number, x: number, y: number) => objects.push({ id: uid(), type: 'step', n, x, y, w: 52, h: 52, style: { ...st.step, shadow: false } });
  let y = M; const inner = W - M * 2, say = t('Escribe aquí la explicación', 'Write the explanation here');
  if (title) y += text(title, M, y, inner, 52) + 36;
  if (layout === 'steps') for (let i = 0; i < pics.length; i++) { badge(i + 1, M, y); const o = await place(i, { x: M + 84, y, w: 860, h: 1400 }); const h = text(t(`Paso ${i + 1}`, `Step ${i + 1}`), M + 84 + 900, y + 4, inner - 984, 34), h2 = text(say, M + 984, y + h + 14, inner - 984, 23, false, soft); y += Math.max(o.h, h + h2 + 14) + G + 12; }
  else if (layout === 'compare') { const w = (inner - G) / 2; let row = 0; for (let i = 0; i < pics.length; i++) { const x = M + (i % 2) * (w + G), h = text(i % 2 ? t('Después', 'After') : t('Antes', 'Before'), x, y, w, 32), o = await place(i, { x, y: y + h + 12, w, h: 1600 }); row = Math.max(row, h + 12 + o.h); if (i % 2 || i === pics.length - 1) { y += row + G; row = 0; } } }
  else if (layout === 'line') { const n = pics.length, w = (inner - G * (n - 1)) / n; objects.push({ id: uid(), type: 'line', x: M, y: y + 26, w: inner, h: 0, style: { ...st.line, stroke: soft, width: 4 } }); let max = 0; for (let i = 0; i < n; i++) { const x = M + i * (w + G); badge(i + 1, x + w / 2 - 26, y); const o = await place(i, { x, y: y + 80, w, h: 1200 }), h = text(say, x, y + 80 + o.h + 16, w, 21, false, soft, 'center'); max = Math.max(max, o.h + h + 100); } y += max + G; }
  else if (layout === 'feature') { const o = await place(0, { x: M, y, w: inner, h: 1000 }); y += o.h + G; const n = Math.max(1, Math.min(4, pics.length - 1)), w = (inner - G * (n - 1)) / n; let row = 0; for (let i = 1; i < pics.length; i++) { const c = (i - 1) % n, p = await place(i, { x: M + c * (w + G), y, w, h: 700 }); row = Math.max(row, p.h); if (c === n - 1 || i === pics.length - 1) { y += row + G; row = 0; } } }
  else { const n = pics.length < 2 ? 1 : pics.length < 5 ? 2 : 3, w = (inner - G * (n - 1)) / n; let row = 0; for (let i = 0; i < pics.length; i++) { const c = i % n, x = M + c * (w + G), o = await place(i, { x, y, w, h: 1200 }), h = layout === 'cards' ? text(list[i].title || t(`Elemento ${i + 1}`, `Item ${i + 1}`), x, y + o.h + 18, w, 28) + 26 : 0; if (layout === 'cards') row = Math.max(row, o.h + h + text(say, x, y + o.h + h, w, 21, false, soft)); else row = Math.max(row, o.h); if (c === n - 1 || i === pics.length - 1) { y += row + G; row = 0; } } }
  const doc: Doc = { v: 1, w: W, h: Math.round(y - G + M), base: null, bg: dark ? '#1c2125' : '#ffffff', objects, fx: structuredClone(NO_FX) };
  return call<Item>('lib:blank', 'image', { title: title || t('Combinación', 'Combination'), w: doc.w, h: doc.h, mode: 'template' }, { ...files, 'doc.json': JSON.stringify(doc) });
}
export function Templates({ ids, setIds, created }: { ids: string[]; setIds: (l: string[]) => void; created: (i: Item) => void }) {
  const items = useItems(), [layout, setLayout] = useState('steps'), [title, setTitle] = useState(''), [dark, setDark] = useState(false), [busy, setBusy] = useState(false), list = ids.map(id => items.find(i => i.id === id)).filter((i): i is Item => !!i);
  return <div className="compose"><div className="scroll"><h1>{t('Plantillas', 'Templates')}</h1><p className="lead">{t('Junta varias capturas en una sola imagen. Los textos quedan editables.', 'Join several captures into one image. The texts stay editable.')}</p>
    <div className="layouts">{LAYOUTS.map(l => <button type="button" key={l.id} aria-pressed={layout === l.id} onClick={() => setLayout(l.id)}><i className={`mini ${l.cells}`}>{[1, 2, 3, 4].map(n => <u key={n} />)}</i>{l.name()}</button>)}</div>
    <Field label={t('Título', 'Title')}><input value={title} onChange={e => setTitle(e.target.value)} placeholder={t('Opcional', 'Optional')} /></Field><Switch label={t('Fondo oscuro', 'Dark background')} value={dark} set={setDark} />
    <h3>{t('Capturas, en orden', 'Captures, in order')}</h3><Chosen ids={ids} set={setIds} /></div>
    <footer className="foot"><Btn kind="primary" disabled={!list.length || busy} onClick={() => { setBusy(true); run(compose(layout, title, list, dark).then(i => { setIds([]); created(i); }).finally(() => setBusy(false))); }}>{busy ? t('Preparando…', 'Preparing…') : t('Crear imagen', 'Create image')}</Btn></footer></div>;
}

export function Batch({ ids, setIds, settings }: { ids: string[]; setIds: (l: string[]) => void; settings: Settings }) {
  const items = useItems(), [max, setMax] = useState(0), [fx, setFx] = useState<Partial<Effects>>({}), [mark, setMark] = useState(''), [redact, setRedact] = useState(false), [format, setFormat] = useState<'png' | 'jpg' | 'webp' | 'pdf'>(settings.format), [done, setDone] = useState<number | null>(null), [prefix, setPrefix] = useState('');
  const list = ids.map(id => items.find(i => i.id === id)).filter((i): i is Item => !!i);
  const go = () => run((async () => {
    const dir = await call<string | null>('pick:dir');
    if (!dir) return;
    setDone(0);
    let bad = 0;
    for (const [n, i] of list.entries()) {
      try {
        const { doc, assets } = await loadDoc(i.id);
        if (redact) { const b = assets.get(doc.base); if (b) for (const l of await recognize(b)) for (const r of findSensitive(l.words, ['email', 'phone', 'card', 'ip', 'id', 'key'])) doc.objects.push({ id: uid(), type: 'blur', mode: 'solid', x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6, style: { ...starting(doc.w).blur, fill: '#1c2024' } }); }
        doc.fx = { ...doc.fx, ...fx };
        if (mark) { const size = Math.max(14, Math.round(doc.w * 0.022)); doc.objects.push(fit({ id: uid(), type: 'text', x: doc.w * 0.02, y: 0, w: doc.w * 0.96, h: 0, text: mark, style: { ...starting(doc.w).text, size, color: '#ffffff', stroke: '#ffffff', shadow: true, opacity: 0.85, align: 'right' } })); const o = doc.objects[doc.objects.length - 1]; o.y = doc.h - o.h - doc.w * 0.012; }
        let c = renderFinal(doc, assets);
        if (max && c.width > max) c = resized(c, max, Math.round(c.height * max / c.width));
        await call('save:in', dir, `${prefix ? `${prefix.replace(/[<>:"/\\|?*]/g, ' ')} ${String(n + 1).padStart(2, '0')}` : nameOf(i, settings)}.${format}`, await encode(c, format, settings.jpgQuality));
      } catch (e) { console.error(e); bad++; }
      setDone(n + 1);
    }
    setDone(null);
    toast(bad ? t(`Listo, pero ${bad} fallaron`, `Done, but ${bad} failed`) : t(`${list.length} imágenes exportadas`, `${list.length} images exported`), undefined, bad > 0);
  })());
  return <div className="compose"><div className="scroll"><h1>{t('Editar en lote', 'Batch edit')}</h1><p className="lead">{t('Aplica los mismos cambios a muchas imágenes y guárdalas en una carpeta. Las de tu biblioteca no cambian.', 'Apply the same changes to many images and save them in a folder. The ones in your library do not change.')}</p>
    <Chosen ids={ids} set={setIds} />
    <div className="cols"><Field label={t('Ancho máximo', 'Maximum width')}><select value={max} onChange={e => setMax(+e.target.value)}><option value={0}>{t('Sin cambio', 'No change')}</option>{[2560, 1920, 1280, 1080, 800, 640].map(v => <option key={v} value={v}>{v} px</option>)}</select></Field>
      <Field label={t('Formato', 'Format')}><select value={format} onChange={e => setFormat(e.target.value as typeof format)}>{['png', 'jpg', 'webp', 'pdf'].map(f => <option key={f} value={f}>{f.toUpperCase()}</option>)}</select></Field>
      <Field label={t('Marca de agua', 'Watermark')}><input value={mark} onChange={e => setMark(e.target.value)} placeholder={t('Texto abajo a la derecha', 'Text at the bottom right')} /></Field><Field label={t('Nombre', 'Name')}><input value={prefix} onChange={e => setPrefix(e.target.value)} placeholder={t('El de cada captura', 'The one of each capture')} /></Field>
      <Slider label={t('Sombra', 'Shadow')} value={fx.shadow ?? 0} min={0} max={60} unit=" px" set={shadow => setFx({ ...fx, shadow })} /><Slider label={t('Esquinas', 'Corners')} value={fx.radius ?? 0} min={0} max={60} unit=" px" set={radius => setFx({ ...fx, radius })} /><Slider label={t('Borde', 'Border')} value={fx.border ?? 0} min={0} max={30} unit=" px" set={border => setFx({ ...fx, border })} />
      <Switch label={t('Tapar correos, teléfonos, tarjetas y claves', 'Cover emails, phones, cards and keys')} value={redact} set={setRedact} /></div></div>
    <footer className="foot">{done !== null && <div className="progress"><progress max={list.length} value={done} /></div>}<Seg label={t('Acabado', 'Finish')} value={JSON.stringify(fx)} set={v => setFx(JSON.parse(v) as Partial<Effects>)} options={[{ v: '{}', label: t('Original', 'Original') }, { v: JSON.stringify({ shadow: 26, radius: 10 }), label: t('Con sombra', 'With shadow') }, { v: JSON.stringify({ border: 3 }), label: t('Con marco', 'With frame') }]} /><span className="grow" /><Btn icon={FolderOutput} kind="primary" disabled={!list.length || done !== null} onClick={go}>{t('Elegir carpeta y exportar', 'Choose folder and export')}</Btn></footer></div>;
}
