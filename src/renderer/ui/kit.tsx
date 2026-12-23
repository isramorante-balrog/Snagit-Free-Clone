import { Check, ChevronDown, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../shared/i18n';

export function Btn({ icon: I, children, kind = '', title, on, ...p }: { icon?: LucideIcon; kind?: '' | 'primary' | 'ghost' | 'danger'; on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`btn ${kind}${on ? ' on' : ''}${children ? '' : ' icon'}`} title={title} aria-label={children ? undefined : title} aria-pressed={on} {...p}>{I && <I size={17} strokeWidth={2} />}{children}</button>;
}
export function Switch({ label, value, set, disabled }: { label: ReactNode; value: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return <label className="switch"><span>{label}</span><input type="checkbox" role="switch" checked={value} disabled={disabled} onChange={e => set(e.target.checked)} /></label>;
}
export function Slider({ label, value, set, min, max, step = 1, unit = '', done }: { label: string; value: number; set: (v: number) => void; min: number; max: number; step?: number; unit?: string; done?: () => void }) {
  return <label className="slider"><span>{label}</span><output>{Math.round(value * 100) / 100}{unit}</output><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => set(+e.target.value)} onPointerUp={done} onKeyUp={done} /></label>;
}
export function Seg<T extends string | number>({ value, set, options, label }: { value: T; set: (v: T) => void; label?: string; options: { v: T; label: ReactNode; title?: string }[] }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(o => <button type="button" key={String(o.v)} role="radio" aria-checked={o.v === value} title={o.title} aria-label={o.title} onClick={() => set(o.v)}>{o.label}</button>)}</div>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="field"><span>{label}</span>{children}</label>; }
export function Color({ label, value, set, palette, none }: { label: string; value: string; set: (v: string) => void; palette: string[]; none?: boolean }) {
  const custom = value && !palette.some(p => p.toLowerCase() === value.toLowerCase());
  return <div className="color" role="group" aria-label={label}><span>{label}</span><div>
    {none && <button type="button" className={`sw none${value ? '' : ' on'}`} title={t('Sin color', 'No colour')} aria-label={t('Sin color', 'No colour')} onClick={() => set('')} />}
    {palette.map(p => <button type="button" key={p} className={`sw${value.toLowerCase() === p.toLowerCase() ? ' on' : ''}`} style={{ background: p }} title={p} aria-label={p} onClick={() => set(p)} />)}
    <label className={`sw pick${custom ? ' on' : ''}`} style={custom ? { background: value } : undefined} title={t('Otro color', 'Other colour')}><input type="color" aria-label={t('Otro color', 'Other colour')} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#d63c1e'} onChange={e => set(e.target.value)} /></label>
  </div></div>;
}
/** A button with a list. It closes on a choice, outside or with Escape. */
export type Entry = { label: string; icon?: LucideIcon; run?: () => void; hint?: string; on?: boolean; off?: boolean; danger?: boolean } | '-' | { head: string };
export function MenuList({ at, items, close }: { at: { x: number; y: number; right?: boolean; up?: boolean }; items: Entry[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const b = ref.current!.getBoundingClientRect(), left = at.right ? at.x - b.width : at.x, top = at.up || at.y + b.height > innerHeight - 8 ? at.y - b.height - (at.up ? 0 : 36) : at.y;
    setPos({ left: Math.max(8, Math.min(innerWidth - b.width - 8, left)), top: Math.max(8, top) });
    ref.current!.querySelector('button')?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    addEventListener('pointerdown', out, true); addEventListener('blur', close);
    return () => { removeEventListener('pointerdown', out, true); removeEventListener('blur', close); };
     
  }, []);
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); return; }
    const all = [...ref.current!.querySelectorAll('button:not(:disabled)')] as HTMLElement[], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length]?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length]?.focus(); }
  };
  return createPortal(<div ref={ref} className="menu" role="menu" style={pos ?? { left: 0, top: 0, visibility: 'hidden' }} onKeyDown={key}>{items.map((m, i) => m === '-' ? <hr key={i} /> : 'head' in m ? <h6 key={i}>{m.head}</h6> :
    <button type="button" role="menuitem" key={i} disabled={m.off} className={m.danger ? 'danger' : ''} onClick={() => { close(); m.run?.(); }}>{m.icon ? <m.icon size={16} /> : <i />}<span>{m.label}</span>{m.on && <Check size={15} />}{m.hint && <kbd>{m.hint}</kbd>}</button>)}</div>, document.body);
}
export function Menu({ items, right, up, children, icon, kind = '', title }: { items: Entry[] | (() => Entry[]); right?: boolean; up?: boolean; children?: ReactNode; icon?: LucideIcon; kind?: '' | 'primary' | 'ghost'; title?: string }) {
  const [at, setAt] = useState<{ x: number; y: number; right?: boolean; up?: boolean } | null>(null), ref = useRef<HTMLSpanElement>(null);
  const I = icon;
  const open = () => { const b = ref.current!.getBoundingClientRect(); setAt({ x: right ? b.right : b.left, y: up ? b.top - 4 : b.bottom + 4, right, up }); };
  return <span ref={ref} className="menuwrap"><button type="button" className={`btn ${kind}${children ? '' : ' icon'}`} title={title} aria-label={children ? undefined : title} aria-haspopup="menu" aria-expanded={!!at} onClick={open}>{I && <I size={17} />}{children}{(children || !I) && <ChevronDown size={14} />}</button>
    {at && <MenuList at={at} items={typeof items === 'function' ? items() : items} close={() => { setAt(null); ref.current?.querySelector('button')?.focus(); }} />}</span>;
}
export function Dialog({ title, children, close, actions, wide }: { title: string; children: ReactNode; close: () => void; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return createPortal(<dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={e => { e.preventDefault(); close(); }} onKeyDown={e => e.stopPropagation()}><header><h2>{title}</h2><Btn icon={X} kind="ghost" title={t('Cerrar', 'Close')} onClick={close} /></header><div className="body">{children}</div>{actions && <footer>{actions}</footer>}</dialog>, document.body);
}

export type ToastFn = (text: string, action?: { label: string; run: () => void }, bad?: boolean) => void;
let push: ToastFn = () => {};
export const toast: ToastFn = (...a) => push(...a);
export const failed = (e: unknown) => toast(String((e as Error).message ?? e), undefined, true);
/** Runs a task and shows its error, if any, instead of losing it. */
export const run = (p: Promise<unknown>) => { p.catch(e => { console.error(e); failed(e); }); };
export function Toasts() {
  const [list, setList] = useState<{ id: number; text: string; action?: { label: string; run: () => void }; bad?: boolean }[]>([]);
  useEffect(() => { let n = 0; push = (text, action, bad) => { const id = ++n; setList(l => [...l.slice(-2), { id, text, action, bad }]); setTimeout(() => setList(l => l.filter(x => x.id !== id)), bad || action ? 8000 : 3500); }; return () => { push = () => {}; }; }, []);
  return createPortal(<div className="toasts" role="status">{list.map(x => <div key={x.id} className={x.bad ? 'bad' : ''}><span>{x.text}</span>{x.action && <button type="button" onClick={() => { x.action!.run(); setList(l => l.filter(y => y !== x)); }}>{x.action.label}</button>}<button type="button" aria-label={t('Cerrar', 'Close')} onClick={() => setList(l => l.filter(y => y !== x))}><X size={14} /></button></div>)}</div>, document.body);
}
export function applyTheme(theme: 'system' | 'light' | 'dark') {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
