import { Film, ListOrdered } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n';
import { clock } from '../../shared/names';
import type { Item } from '../../shared/types';
import { thumb, titleOf, useItems } from './data';

/** Thumbnail that tolerates an item without a picture yet. */
export function Thumb({ item }: { item: Item }) {
  const [bad, setBad] = useState(0);
  const I = item.type === 'video' ? Film : ListOrdered;
  return <>{bad === item.updated ? <span className="nothumb"><I size={26} /></span> : <img src={thumb(item)} alt="" loading="lazy" draggable={false} onError={() => setBad(item.updated)} />}
    {item.type !== 'image' && <b className="badge"><I size={12} />{item.type === 'video' ? clock(item.duration ?? 0) : t('Guía', 'Guide')}</b>}</>;
}
/** The latest captures, always at hand under the editors. */
export function Strip({ current, open }: { current: string; open: (id: string) => void }) {
  const items = useItems(), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [current]);
  return <div className="strip" ref={ref} aria-label={t('Capturas recientes', 'Recent captures')} onWheel={e => { if (!e.deltaX) ref.current!.scrollLeft += e.deltaY; }}>{items.slice(0, 40).map(i => <button type="button" key={i.id} aria-current={i.id === current} title={titleOf(i)} aria-label={titleOf(i)} draggable onDragStart={e => { e.preventDefault(); window.zarpa.drag(i.id); }} onClick={() => open(i.id)}><Thumb item={i} /></button>)}</div>;
}
