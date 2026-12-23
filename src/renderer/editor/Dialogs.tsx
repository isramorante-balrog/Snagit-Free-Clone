import { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n';
import { findSensitive, KINDS, type Sensitive } from '../../shared/redact';
import type { Rect } from '../../shared/types';
import { call } from '../bridge';
import { canvas, context, type Pixels } from '../engine/assets';
import { plain, type Line } from '../engine/ocr';
import { adjusted, resized } from '../engine/pixels';
import { Btn, Dialog, failed, Field, Seg, Slider, Switch, toast } from '../ui/kit';

export function Resize({ w, h, apply, close }: { w: number; h: number; apply: (w: number, h: number) => void; close: () => void }) {
  const [a, setA] = useState(w), [b, setB] = useState(h), [lock, setLock] = useState(true), ok = a >= 1 && b >= 1 && a * b < 2e8;
  return <Dialog title={t('Cambiar tamaño', 'Resize')} close={close} actions={<><Btn onClick={close}>{t('Cancelar', 'Cancel')}</Btn><Btn kind="primary" disabled={!ok} onClick={() => apply(Math.round(a), Math.round(b))}>{t('Aplicar', 'Apply')}</Btn></>}>
    <div className="line"><Field label={t('Ancho', 'Width')}><input type="number" min={1} value={a} onChange={e => { const v = +e.target.value; setA(v); if (lock) setB(Math.max(1, Math.round(v * h / w))); }} /></Field><Field label={t('Alto', 'Height')}><input type="number" min={1} value={b} onChange={e => { const v = +e.target.value; setB(v); if (lock) setA(Math.max(1, Math.round(v * w / h))); }} /></Field></div>
    <div className="line">{[25, 50, 75, 150, 200].map(p => <Btn key={p} onClick={() => { setA(Math.round(w * p / 100)); setB(Math.round(h * p / 100)); }}>{p}%</Btn>)}</div>
    <Switch label={t('Mantener proporción', 'Keep proportions')} value={lock} set={setLock} /></Dialog>;
}
type Filter = Parameters<typeof adjusted>[1];
const PLAIN: Filter = { brightness: 100, contrast: 100, saturate: 100, grayscale: false, invert: false, sharpen: false };
export function Adjust({ pixels, apply, close }: { pixels: Pixels | null; apply: (f: Filter) => void; close: () => void }) {
  const [f, setF] = useState(PLAIN), ref = useRef<HTMLCanvasElement>(null), set = (p: Partial<Filter>) => setF({ ...f, ...p });
  useEffect(() => { if (!pixels || !ref.current) return; const k = Math.min(1, 760 / pixels.width, 320 / pixels.height), c = adjusted(resized(pixels, pixels.width * k, pixels.height * k), f), o = ref.current; o.width = c.width; o.height = c.height; context(o).drawImage(c, 0, 0); }, [f, pixels]);
  return <Dialog wide title={t('Ajustar color y nitidez', 'Adjust colour and sharpness')} close={close} actions={<><Btn kind="ghost" onClick={() => setF(PLAIN)}>{t('Restablecer', 'Reset')}</Btn><Btn onClick={close}>{t('Cancelar', 'Cancel')}</Btn><Btn kind="primary" onClick={() => apply(f)}>{t('Aplicar', 'Apply')}</Btn></>}>
    <canvas ref={ref} className="preview" /><div className="cols"><Slider label={t('Brillo', 'Brightness')} value={f.brightness} min={20} max={200} unit="%" set={brightness => set({ brightness })} /><Slider label={t('Contraste', 'Contrast')} value={f.contrast} min={20} max={200} unit="%" set={contrast => set({ contrast })} /><Slider label={t('Saturación', 'Saturation')} value={f.saturate} min={0} max={250} unit="%" set={saturate => set({ saturate })} /><Switch label={t('Nitidez', 'Sharpen')} value={f.sharpen} set={sharpen => set({ sharpen })} /><Switch label={t('Blanco y negro', 'Black and white')} value={f.grayscale} set={grayscale => set({ grayscale })} /><Switch label={t('Invertir colores', 'Invert colours')} value={f.invert} set={invert => set({ invert })} /></div></Dialog>;
}
function useLines(read: () => Promise<Line[]>) {
  const [lines, setLines] = useState<Line[] | null>(null);
   
  useEffect(() => { read().then(setLines, e => { failed(e); setLines([]); }); }, []);
  return lines;
}
const LABEL: Record<Sensitive, [string, string]> = { email: ['Correos', 'Emails'], phone: ['Teléfonos', 'Phone numbers'], card: ['Tarjetas', 'Cards'], ip: ['Direcciones IP', 'IP addresses'], id: ['RFC, CURP, CLABE, IBAN', 'IDs and IBAN'], key: ['Claves y tokens', 'Keys and tokens'], url: ['Enlaces', 'Links'], money: ['Cantidades de dinero', 'Amounts of money'] };
export function Redact({ read, apply, close }: { read: () => Promise<Line[]>; apply: (r: Rect[], mode: 'solid' | 'pixel') => void; close: () => void }) {
  const lines = useLines(read), [off, setOff] = useState<Set<Sensitive>>(new Set(['url', 'money'])), [mode, setMode] = useState<'solid' | 'pixel'>('solid');
  const hits = (lines ?? []).flatMap(l => findSensitive(l.words)), on = hits.filter(h => !off.has(h.kind));
  return <Dialog title={t('Ocultar datos sensibles', 'Hide sensitive data')} close={close} actions={<><Btn onClick={close}>{t('Cancelar', 'Cancel')}</Btn><Btn kind="primary" disabled={!on.length} onClick={() => apply(on, mode)}>{t(`Ocultar ${on.length}`, `Hide ${on.length}`)}</Btn></>}>
    {!lines ? <p>{t('Leyendo el texto…', 'Reading the text…')}</p> : !hits.length ? <p>{t('No se detectaron datos sensibles. Revisa la imagen: el reconocimiento puede fallar.', 'No sensitive data was detected. Check the image: recognition can miss things.')}</p> : <>
      {KINDS.filter(k => hits.some(h => h.kind === k)).map(k => <Switch key={k} label={<>{t(...LABEL[k])} <small>{hits.filter(h => h.kind === k).map(h => h.text).join(', ').slice(0, 60)}</small></>} value={!off.has(k)} set={v => { const n = new Set(off); if (v) n.delete(k); else n.add(k); setOff(n); }} />)}
      <Seg label={t('Modo', 'Mode')} value={mode} set={setMode} options={[{ v: 'solid', label: t('Tapar', 'Cover') }, { v: 'pixel', label: t('Pixelar', 'Pixelate') }]} />
      <p className="note">{t('Revisa el resultado antes de compartir. El original se queda en tu biblioteca; lo que exportas ya va cubierto.', 'Check the result before sharing. The original stays in your library; what you export is already covered.')}</p></>}</Dialog>;
}
export function TextResult({ read, close }: { read: () => Promise<Line[]>; close: () => void }) {
  const lines = useLines(read), [text, setText] = useState<string | null>(null);
  useEffect(() => { if (lines) { const s = plain(lines); setText(s); if (s) void call('clip:text', s).then(() => toast(t('Texto copiado', 'Text copied'))); } }, [lines]);
  return <Dialog wide title={t('Texto reconocido', 'Recognized text')} close={close} actions={<><Btn onClick={close}>{t('Cerrar', 'Close')}</Btn><Btn kind="primary" disabled={!text} onClick={() => { void call('clip:text', text ?? '').then(() => toast(t('Texto copiado', 'Text copied'))); close(); }}>{t('Copiar', 'Copy')}</Btn></>}>
    {text === null ? <p>{t('Leyendo el texto…', 'Reading the text…')}</p> : text ? <textarea rows={14} aria-label={t('Texto reconocido', 'Recognized text')} value={text} onChange={e => setText(e.target.value)} /> : <p>{t('No se encontró texto en la imagen.', 'No text was found in the image.')}</p>}</Dialog>;
}
export const blank = (w: number, h: number, color = '#ffffff') => { const c = canvas(w, h), q = context(c); q.fillStyle = color; q.fillRect(0, 0, c.width, c.height); return c; };
