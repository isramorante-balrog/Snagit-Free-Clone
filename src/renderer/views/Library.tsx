import { Copy, FolderOpen, Images, LayoutTemplate, ListFilter, Search, Star, Tag, Trash2, Wand2 } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { t } from '../../shared/i18n';
import type { Item, ItemType, Settings } from '../../shared/types';
import { call } from '../bridge';
import { Btn, Dialog, Field, MenuList, run, Seg, toast, type Entry } from '../ui/kit';
import { titleOf, useItems } from './data';
import { Thumb } from './Strip';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function Library({ settings, open, batch, template, share }: { settings: Settings; open: (id: string) => void; batch: (ids: string[]) => void; template: (ids: string[]) => void; share: (i: Item) => Entry[] }) {
  const items = useItems(), [q, setQ] = useState(''), [type, setType] = useState<ItemType | 'all'>('all'), [by, setBy] = useState(''), [sel, setSel] = useState<string[]>([]), [sort, setSort] = useState<'new' | 'old' | 'name'>('new'), [menu, setMenu] = useState<{ x: number; y: number; item: Item } | null>(null), [tagging, setTagging] = useState<Item[] | null>(null);
  const text = useDeferredValue(q);
  const tags = useMemo(() => [...new Set(items.flatMap(i => i.tags))].sort((a, b) => a.localeCompare(b)), [items]), apps = useMemo(() => [...new Set(items.map(i => i.app).filter((a): a is string => !!a))].sort((a, b) => a.localeCompare(b)), [items]);
  const list = useMemo(() => {
    const words = plain(text).split(/\s+/).filter(Boolean);
    const out = items.filter(i => (type === 'all' || i.type === type) && (!by || (by === '*' ? i.favorite : by.startsWith('#') ? i.tags.includes(by.slice(1)) : i.app === by.slice(1))) && (!words.length || (h => words.every(w => h.includes(w)))(plain([i.title, i.source, i.app, i.ocr, ...i.tags, new Date(i.created).toLocaleDateString(settings.lang, { dateStyle: 'full' })].join(' ')))));
    return sort === 'new' ? out : sort === 'old' ? [...out].reverse() : [...out].sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
  }, [items, text, type, by, sort, settings.lang]);
  const groups = useMemo(() => {
    if (sort === 'name') return [['', list]] as [string, Item[]][];
    const m = new Map<string, Item[]>(), today = new Date().toDateString(), y = new Date(Date.now() - 864e5).toDateString();
    for (const i of list) { const d = new Date(i.created), s = d.toDateString(), k = s === today ? t('Hoy', 'Today') : s === y ? t('Ayer', 'Yesterday') : d.toLocaleDateString(settings.lang, { day: 'numeric', month: 'long', year: 'numeric' }); m.set(k, [...m.get(k) ?? [], i]); }
    return [...m];
  }, [list, sort, settings.lang]);
  const chosen = items.filter(i => sel.includes(i.id));
  const click = (e: React.MouseEvent, i: Item) => {
    if (e.shiftKey && sel.length) { const a = list.findIndex(x => x.id === sel[sel.length - 1]), b = list.indexOf(i); setSel([...new Set([...sel, ...list.slice(Math.min(a, b), Math.max(a, b) + 1).map(x => x.id)])]); }
    else if (e.ctrlKey || e.metaKey) setSel(sel.includes(i.id) ? sel.filter(x => x !== i.id) : [...sel, i.id]);
    else setSel([i.id]);
  };
  const remove = (l: Item[]) => run((async () => { await call('lib:remove', l.map(i => i.id)); setSel([]); toast(t(`${l.length === 1 ? 'Captura enviada' : `${l.length} capturas enviadas`} a la papelera del sistema`, `${l.length === 1 ? 'Capture moved' : `${l.length} captures moved`} to the system trash`)); })());
  const entries = (i: Item): Entry[] => [
    { label: t('Abrir', 'Open'), run: () => open(i.id) }, { label: i.favorite ? t('Quitar de favoritas', 'Remove from favourites') : t('Marcar como favorita', 'Mark as favourite'), icon: Star, run: () => void call('lib:patch', i.id, { favorite: !i.favorite }) }, { label: t('Etiquetas', 'Tags'), icon: Tag, run: () => setTagging([i]) },
    { label: t('Duplicar', 'Duplicate'), icon: Copy, run: () => run(call('lib:duplicate', i.id)) }, { label: t('Ver en la carpeta', 'Show in folder'), icon: FolderOpen, run: () => void call('lib:show', i.id) }, ...(i.type === 'image' ? ['-' as const, ...share(i).slice(0, 2)] : []), '-', { label: t('Eliminar', 'Delete'), icon: Trash2, danger: true, run: () => remove([i]) }];
  return <div className="library" onKeyDown={e => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.key === 'Delete' && chosen.length) remove(chosen); if (e.key === 'Escape') setSel([]); if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); setSel(list.map(i => i.id)); } }}>
    <header className="bar"><div className="search"><Search size={16} /><input type="search" aria-label={t('Buscar', 'Search')} placeholder={t('Busca por título, app, etiqueta o texto de la imagen', 'Search by title, app, tag or text in the image')} value={q} onChange={e => setQ(e.target.value)} /></div>
      <Seg label={t('Tipo', 'Type')} value={type} set={setType} options={[{ v: 'all', label: t('Todo', 'All') }, { v: 'image', label: t('Imágenes', 'Images') }, { v: 'video', label: t('Videos', 'Videos') }, { v: 'guide', label: t('Guías', 'Guides') }]} />
      <label className="filter"><ListFilter size={16} /><select aria-label={t('Filtrar', 'Filter')} value={by} onChange={e => setBy(e.target.value)}><option value="">{t('Sin filtro', 'No filter')}</option><option value="*">{t('Favoritas', 'Favourites')}</option>{tags.length > 0 && <optgroup label={t('Etiquetas', 'Tags')}>{tags.map(x => <option key={x} value={`#${x}`}>{x}</option>)}</optgroup>}{apps.length > 0 && <optgroup label={t('Programas', 'Programs')}>{apps.map(x => <option key={x} value={`@${x}`}>{x}</option>)}</optgroup>}</select></label>
      <select aria-label={t('Ordenar', 'Sort')} value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="new">{t('Recientes primero', 'Newest first')}</option><option value="old">{t('Antiguas primero', 'Oldest first')}</option><option value="name">{t('Por nombre', 'By name')}</option></select></header>
    <div className="scroll" onClick={e => { if (e.target === e.currentTarget) setSel([]); }}>
      {!items.length && <div className="empty"><Images size={40} /><h2>{t('Aquí se guarda cada captura', 'Every capture is kept here')}</h2><p>{t('Haz la primera desde Capturar.', 'Take the first one from Capture.')}</p></div>}
      {items.length > 0 && !list.length && <div className="empty"><Search size={40} /><h2>{t('Nada coincide con la búsqueda', 'Nothing matches the search')}</h2><Btn onClick={() => { setQ(''); setBy(''); setType('all'); }}>{t('Quitar filtros', 'Clear filters')}</Btn></div>}
      {groups.map(([name, l]) => <section key={name}>{name && <h3>{name}</h3>}<div className="cards">{l.map(i => <button type="button" key={i.id} className="card" aria-pressed={sel.includes(i.id)} aria-label={titleOf(i)} draggable onDragStart={e => { e.preventDefault(); window.zarpa.drag(i.id); }} onClick={e => click(e, i)} onDoubleClick={() => open(i.id)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); open(i.id); } }} onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, item: i }); }}>
        <span className="pic"><Thumb item={i} />{i.favorite && <Star className="fav" size={16} />}</span><b>{titleOf(i)}</b><em>{[i.app, i.w ? `${i.w} × ${i.h}` : '', ...i.tags.map(x => `#${x}`)].filter(Boolean).join('  ')}</em></button>)}</div></section>)}
    </div>
    {chosen.length > 0 && <div className="selection" role="toolbar"><b>{t(`${chosen.length} elegidas`, `${chosen.length} selected`)}</b>{chosen.length === 1 && <Btn onClick={() => open(chosen[0].id)}>{t('Abrir', 'Open')}</Btn>}{chosen.every(i => i.type === 'image') && <><Btn icon={Wand2} onClick={() => batch(sel)}>{t('Editar en lote', 'Batch edit')}</Btn><Btn icon={LayoutTemplate} onClick={() => template(sel)}>{t('Combinar', 'Combine')}</Btn></>}<Btn icon={Tag} onClick={() => setTagging(chosen)}>{t('Etiquetas', 'Tags')}</Btn><Btn icon={Trash2} kind="danger" onClick={() => remove(chosen)}>{t('Eliminar', 'Delete')}</Btn></div>}
    {menu && <MenuList at={menu} items={entries(menu.item)} close={() => setMenu(null)} />}
    {tagging && <Tags items={tagging} all={tags} close={() => setTagging(null)} />}
  </div>;
}
function Tags({ items, all, close }: { items: Item[]; all: string[]; close: () => void }) {
  const [v, setV] = useState(items.length === 1 ? items[0].tags.join(', ') : '');
  const save = () => { const l = [...new Set(v.split(',').map(x => x.trim().replace(/^#/, '')).filter(Boolean))]; run(Promise.all(items.map(i => call('lib:patch', i.id, { tags: items.length === 1 ? l : [...new Set([...i.tags, ...l])] })))); close(); };
  return <Dialog title={t('Etiquetas', 'Tags')} close={close} actions={<><Btn onClick={close}>{t('Cancelar', 'Cancel')}</Btn><Btn kind="primary" onClick={save}>{t('Guardar', 'Save')}</Btn></>}><Field label={items.length === 1 ? t('Separadas por comas', 'Separated by commas') : t('Se añaden a todas las elegidas', 'Added to every selected capture')}><input autoFocus value={v} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} /></Field>{all.length > 0 && <div className="chips">{all.slice(0, 30).map(x => <button type="button" key={x} onClick={() => setV(s => [...s.split(',').map(y => y.trim()).filter(Boolean), x].join(', '))}>#{x}</button>)}</div>}</Dialog>;
}
