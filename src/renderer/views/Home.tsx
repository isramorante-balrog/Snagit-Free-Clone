import { AppWindow, ClipboardPaste, Camera, FolderOpen, Frame, GalleryVerticalEnd, Lasso, ListOrdered, Monitor, MousePointer2, MoveVertical, Pipette, Repeat, ScanText, Timer, Video, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../shared/i18n';
import type { AfterCapture, CaptureMode, CaptureRequest, Settings } from '../../shared/types';
import { platform } from '../bridge';
import { Btn, Seg, Switch } from '../ui/kit';
import { Strip } from './Strip';
import { useItems } from './data';

export const keyLabel = (k: string) => k.replace('CommandOrControl', platform === 'darwin' ? '⌘' : 'Ctrl').replace('Shift', t('Mayús', 'Shift')).replace('PrintScreen', t('Impr Pant', 'PrtSc')).replaceAll('+', ' ');
export const MODES: { mode: CaptureMode; icon: LucideIcon; name: () => string; note: () => string }[] = [
  { mode: 'region', icon: Frame, name: () => t('Región', 'Region'), note: () => t('Arrastra un rectángulo', 'Drag a rectangle') },
  { mode: 'window', icon: AppWindow, name: () => t('Ventana', 'Window'), note: () => t('Un clic sobre la ventana', 'One click on the window') },
  { mode: 'full', icon: Monitor, name: () => t('Pantalla completa', 'Full screen'), note: () => t('El monitor donde está el puntero', 'The display with the pointer') },
  { mode: 'scroll', icon: MoveVertical, name: () => t('Con desplazamiento', 'Scrolling'), note: () => t('Páginas largas en una sola imagen', 'Long pages in one image') },
  { mode: 'text', icon: ScanText, name: () => t('Copiar texto', 'Grab text'), note: () => t('Lee el texto de la pantalla', 'Reads text from the screen') },
  { mode: 'steps', icon: ListOrdered, name: () => t('Guía paso a paso', 'Step guide'), note: () => t('Una captura en cada clic', 'One capture per click') },
];
const MORE: { mode: CaptureMode; icon: LucideIcon; name: () => string }[] = [
  { mode: 'multi', icon: GalleryVerticalEnd, name: () => t('Varias regiones', 'Several regions') }, { mode: 'freehand', icon: Lasso, name: () => t('A mano alzada', 'Freehand') }, { mode: 'panoramic', icon: MousePointer2, name: () => t('Panorámica', 'Manual panorama') },
  { mode: 'timelapse', icon: Timer, name: () => t('Por intervalos', 'Time-lapse') }, { mode: 'last', icon: Repeat, name: () => t('Repetir última', 'Repeat last') }, { mode: 'color', icon: Pipette, name: () => t('Tomar color', 'Pick a colour') }, { mode: 'webcam', icon: Camera, name: () => t('Cámara', 'Camera photo') },
];
export function Home({ settings, setSettings, capture, open, paste, pick }: { settings: Settings; setSettings: (p: Partial<Settings>) => void; capture: (r: CaptureRequest) => void; open: (id: string) => void; paste: () => void; pick: () => void }) {
  const [delay, setDelay] = useState(0), [axis, setAxis] = useState<'x' | 'y'>('y'), [every, setEvery] = useState(5), [fixed, setFixed] = useState(false), [size, setSize] = useState({ w: 1280, h: 720 }), items = useItems();
  const go = (mode: CaptureMode) => capture({ mode, delay, axis, every, ...(fixed && (mode === 'region' || mode === 'all') ? { size } : {}) });
  const key = (id: string) => { const k = settings.presets.find(p => p.id === id)?.hotkey; return k ? <kbd>{keyLabel(k)}</kbd> : null; };
  return <div className="home"><div className="scroll">
    <section className="hero">
      <button type="button" className="shoot" onClick={() => go('all')}><i className="drop"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 5c1.2 8 3.5 10.5 11 12-7.5 1.5-9.8 4-11 12-1.2-8-3.5-10.5-11-12 7.5-1.5 9.8-4 11-12zM7 34c9 5.5 25 5.5 34 0M15 42c5 2.5 13 2.5 18 0" /></svg></i><span><b>{t('Capturar', 'Capture')}</b><em>{t('Región, ventana o pantalla, tú decides al momento', 'Region, window or screen, you choose on the spot')}</em></span>{key('all')}</button>
      <button type="button" className="shoot rec" onClick={() => go('video')}><Video size={30} /><span><b>{t('Grabar video', 'Record video')}</b><em>{t('Pantalla, cámara, micrófono y sonido', 'Screen, camera, microphone and sound')}</em></span>{key('video')}</button>
    </section>
    <section className="modes">{MODES.map(m => <button type="button" key={m.mode} onClick={() => go(m.mode)}><m.icon size={22} /><span><b>{m.name()}</b><em>{m.note()}</em></span>{key(m.mode)}</button>)}</section>
    <section className="more">{MORE.map(m => <Btn key={m.mode} icon={m.icon} onClick={() => go(m.mode)}>{m.name()}</Btn>)}</section>
    <section className="options">
      <div><h3>{t('Antes de capturar', 'Before capturing')}</h3>
        <div className="opt"><span>{t('Esperar', 'Wait')}</span><Seg label={t('Esperar', 'Wait')} value={delay} set={setDelay} options={[0, 3, 5, 10].map(v => ({ v, label: v ? `${v} s` : 'No' }))} /></div>
        <Switch label={t('Incluir el puntero (se puede quitar después)', 'Include the pointer (removable later)')} value={settings.cursor} set={cursor => setSettings({ cursor })} />
        <Switch label={t('Tamaño fijo', 'Fixed size')} value={fixed} set={setFixed} />
        {fixed && <div className="opt two"><input type="number" aria-label={t('Ancho', 'Width')} min={10} value={size.w} onChange={e => setSize({ ...size, w: Math.max(1, +e.target.value) })} />×<input type="number" aria-label={t('Alto', 'Height')} min={10} value={size.h} onChange={e => setSize({ ...size, h: Math.max(1, +e.target.value) })} /></div>}
        <div className="opt"><span>{t('Desplazar hacia', 'Scroll towards')}</span><Seg label={t('Desplazar hacia', 'Scroll towards')} value={axis} set={setAxis} options={[{ v: 'y', label: t('Abajo', 'Down') }, { v: 'x', label: t('La derecha', 'The right') }]} /></div>
        <div className="opt"><span>{t('Repetir cada', 'Repeat every')}</span><Seg label={t('Repetir cada', 'Repeat every')} value={every} set={setEvery} options={[2, 5, 30, 60].map(v => ({ v, label: `${v} s` }))} /></div></div>
      <div><h3>{t('Después de capturar', 'After capturing')}</h3>
        <Seg<AfterCapture> label={t('Después de capturar', 'After capturing')} value={settings.after} set={after => setSettings({ after })} options={[{ v: 'editor', label: t('Editar', 'Edit') }, { v: 'clipboard', label: t('Copiar', 'Copy') }, { v: 'file', label: t('Guardar', 'Save') }, { v: 'library', label: t('Solo biblioteca', 'Library only') }]} />
        <Switch label={t('Copiar siempre al portapapeles', 'Always copy to the clipboard')} value={settings.copyAlways} set={copyAlways => setSettings({ copyAlways })} />
        <div className="opt"><Btn icon={ClipboardPaste} onClick={paste}>{t('Pegar imagen', 'Paste image')}</Btn><Btn icon={FolderOpen} onClick={pick}>{t('Abrir archivo', 'Open file')}</Btn></div></div>
    </section></div>
    {items.length > 0 && <Strip current="" open={open} />}
  </div>;
}
