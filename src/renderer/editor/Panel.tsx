import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, Bold, Copy, Italic, Plus, Trash2 } from 'lucide-react';
import { t } from '../../shared/i18n';
import { NO_FX, type Doc, type Edge, type Effects, type Obj, type QuickStyle, type Settings, type Style } from '../../shared/types';
import { drawStamp, EMOJI, SHAPES, STAMPS, WORDS } from '../engine/draw';
import { canvas, context } from '../engine/assets';
import { Btn, Color, Field, Seg, Slider, Switch } from '../ui/kit';
import { getLang } from '../../shared/i18n';
import type { Tool } from './doc';

export const NAMES: Record<Tool, [string, string]> = { select: ['Seleccionar', 'Select'], arrow: ['Flecha', 'Arrow'], line: ['Línea', 'Line'], rect: ['Recuadro', 'Rectangle'], ellipse: ['Elipse', 'Ellipse'], shape: ['Formas', 'Shapes'], pen: ['Lápiz', 'Pen'], highlight: ['Marcador', 'Highlighter'], text: ['Texto', 'Text'], callout: ['Globo', 'Callout'], step: ['Pasos', 'Steps'], stamp: ['Sellos', 'Stamps'], blur: ['Ocultar', 'Hide'], magnify: ['Lupa', 'Magnify'], spotlight: ['Foco', 'Spotlight'], image: ['Imagen', 'Image'], crop: ['Recortar', 'Crop'], cut: ['Quitar franja', 'Cut out'], move: ['Mover elementos', 'Move elements'], erase: ['Borrador', 'Eraser'], fill: ['Relleno', 'Fill'], words: ['Editar texto', 'Edit text'] };
export interface Extra { kind: Record<string, string>; mode: 'blur' | 'pixel' | 'solid'; strength: number; zoom: number; color: string; tolerance: number; everywhere: boolean; size: number; edge: Edge; axis: 'x' | 'y'; ratio: number }
export const EXTRA: Extra = { kind: { shape: 'bigarrow', stamp: 'check', step: 'circle', spotlight: 'rect', magnify: 'ellipse' }, mode: 'pixel', strength: 12, zoom: 2, color: '#ffffff', tolerance: 18, everywhere: false, size: 30, edge: 'torn', axis: 'y', ratio: 0 };

const thumbs = new Map<string, string>();
function stampUrl(kind: string) {
  const key = kind + getLang();
  if (!thumbs.has(key)) { const word = !!WORDS[kind], c = canvas(word ? 160 : 64, 64); drawStamp(context(c), kind, { x: 2, y: word ? 8 : 2, w: c.width - 4, h: word ? 48 : 60 }, WORDS[kind]?.[getLang()]); thumbs.set(key, c.toDataURL()); }
  return thumbs.get(key)!;
}
function Shape({ kind }: { kind: string }) {
  const key = `s-${kind}`;
  if (!thumbs.has(key)) { const c = canvas(56, 56), q = context(c), p = SHAPES[kind]({ x: 6, y: 6, w: 44, h: 44 }); q.strokeStyle = q.fillStyle = '#7f8b93'; q.lineWidth = 4; if (kind === 'bracket') q.stroke(p); else q.fill(p); thumbs.set(key, c.toDataURL()); }
  return <img src={thumbs.get(key)} alt="" />;
}
const EDGES: { v: Edge; es: string; en: string }[] = [{ v: 'none', es: 'Recto', en: 'Straight' }, { v: 'torn', es: 'Roto', en: 'Torn' }, { v: 'wave', es: 'Onda', en: 'Wave' }, { v: 'saw', es: 'Sierra', en: 'Saw' }, { v: 'fade', es: 'Difuso', en: 'Fade' }];
const BACKS = ['', '#ffffff', '#1c2024', '#f2a007,#d63c1e', '#1b76d2,#7a4fd0', '#1f9d61,#1b76d2', '#d6336c,#7a4fd0', '#dfe7eb,#aebcc5'];

export interface PanelProps {
  tool: Tool; doc: Doc; sel: Obj[]; settings: Settings; style: Style; extra: Extra;
  setStyle: (p: Partial<Style>, live?: boolean) => void; setExtra: (p: Partial<Extra>) => void; setObj: (p: Partial<Obj>, live?: boolean) => void; done: () => void;
  fx: (f: Partial<Effects>, live?: boolean) => void; order: (up: boolean) => void; remove: () => void; copy: () => void; renumber: () => void;
  saveStyle: () => void; useStyle: (q: QuickStyle) => void; dropStyle: (id: string) => void; children?: React.ReactNode;
}
export function Panel(p: PanelProps) {
  const { tool, sel, settings, extra } = p, one = sel.length === 1 ? sel[0] : null, type = one?.type ?? (sel.length ? null : tool), s = one?.style ?? p.style, palette = settings.palette;
  const has = (...a: string[]) => !!type && a.includes(type);
  const live = (x: Partial<Style>) => p.setStyle(x, true);
  const styles = settings.styles.filter(q => q.type === type), kindOf = one?.kind ?? extra.kind[type ?? ''] ?? '';
  const setKind = (k: string) => { if (type) p.setExtra({ kind: { ...extra.kind, [type]: k } }); if (one) p.setObj({ kind: k }); };
  const drawn = has('arrow', 'line', 'rect', 'ellipse', 'shape', 'pen', 'highlight', 'text', 'callout', 'step', 'magnify');
  if (tool === 'select' && !sel.length) return <aside className="panel" aria-label={t('Acabado', 'Finish')}><h3>{t('Acabado de la imagen', 'Image finish')}</h3><Finish {...p} />{p.children}</aside>;
  return <aside className="panel" aria-label={t('Propiedades', 'Properties')}>
    <h3>{sel.length > 1 ? t(`${sel.length} objetos`, `${sel.length} objects`) : t(...NAMES[one?.cursor ? 'image' : type as Tool ?? 'select'])}</h3>
    {drawn && <div className="styles">{styles.map(q => <span key={q.id}><button type="button" title={q.name} aria-label={q.name} style={{ background: q.style.fill || q.style.stroke, borderColor: q.style.stroke }} onClick={() => p.useStyle(q)} onContextMenu={e => { e.preventDefault(); p.dropStyle(q.id); }} /></span>)}<button type="button" className="add" title={t('Guardar este estilo. Clic derecho en uno guardado para quitarlo', 'Save this style. Right-click a saved one to remove it')} aria-label={t('Guardar estilo', 'Save style')} onClick={p.saveStyle}><Plus size={15} /></button>{!styles.length && <em>{t('Guardar estilo', 'Save style')}</em>}</div>}
    {has('shape') && <div className="grid">{Object.keys(SHAPES).map(k => <button type="button" key={k} aria-label={k} aria-pressed={kindOf === k} onClick={() => setKind(k)}><Shape kind={k} /></button>)}</div>}
    {has('stamp') && <><div className="grid">{[...Object.keys(STAMPS), ...EMOJI].map(k => <button type="button" key={k} aria-label={k} aria-pressed={kindOf === k} onClick={() => setKind(k)}><img src={stampUrl(k)} alt="" /></button>)}</div><div className="grid two">{Object.keys(WORDS).map(k => <button type="button" key={k} aria-label={WORDS[k][getLang()]} aria-pressed={kindOf === k} onClick={() => setKind(k)}><img src={stampUrl(k)} alt="" /></button>)}</div>{!one && <Slider label={t('Tamaño', 'Size')} value={s.size ?? 64} min={20} max={300} unit=" px" set={size => p.setStyle({ size }, true)} done={p.done} />}</>}
    {has('arrow', 'line') && <><Color label={t('Color', 'Colour')} value={s.stroke} set={stroke => p.setStyle({ stroke })} palette={palette} /><Seg label={t('Puntas', 'Ends')} value={s.head ?? 'none'} set={head => p.setStyle({ head })} options={[{ v: 'none', label: '—', title: t('Sin punta', 'No head') }, { v: 'end', label: '→', title: t('Una punta', 'One head') }, { v: 'both', label: '↔', title: t('Dos puntas', 'Two heads') }, { v: 'dot', label: '•–•', title: t('Puntos', 'Dots') }]} /></>}
    {has('rect', 'ellipse', 'shape') && <><Color label={t('Borde', 'Border')} value={s.stroke} set={stroke => p.setStyle({ stroke, width: s.width || 4 })} palette={palette} /><Color label={t('Relleno', 'Fill')} value={s.fill} set={fill => p.setStyle({ fill })} palette={palette} none /></>}
    {has('pen', 'highlight') && <Color label={t('Color', 'Colour')} value={s.stroke} set={stroke => p.setStyle({ stroke })} palette={type === 'highlight' ? ['#ffe14d', '#9cf08a', '#8adcff', '#ffb3d1', '#ffc46b'] : palette} />}
    {has('text') && <Color label={t('Color', 'Colour')} value={s.color ?? s.stroke} set={color => p.setStyle({ color, stroke: color })} palette={palette} />}
    {has('text') && <Color label={t('Fondo', 'Background')} value={s.fill} set={fill => p.setStyle({ fill })} palette={palette} none />}
    {has('callout', 'step') && <><Color label={t('Fondo', 'Background')} value={s.fill} set={fill => p.setStyle({ fill, color: undefined })} palette={palette} /><Color label={t('Borde', 'Border')} value={s.stroke} set={stroke => p.setStyle({ stroke })} palette={palette} /></>}
    {has('callout') && <Color label={t('Letra', 'Lettering')} value={s.color ?? ''} set={color => p.setStyle({ color: color || undefined })} palette={palette} none />}
    {has('magnify') && <><Color label={t('Borde', 'Border')} value={s.stroke} set={stroke => p.setStyle({ stroke })} palette={palette} /><Slider label={t('Aumento', 'Zoom')} value={one?.zoom ?? extra.zoom} min={1.2} max={6} step={0.1} unit="×" set={zoom => { p.setExtra({ zoom }); if (one) p.setObj({ zoom }, true); }} done={p.done} /></>}
    {has('magnify', 'spotlight', 'step') && <Seg label={t('Forma', 'Shape')} value={kindOf} set={setKind} options={type === 'step' ? [{ v: 'circle', label: t('Círculo', 'Circle') }, { v: 'square', label: t('Cuadro', 'Square') }] : [{ v: 'rect', label: t('Rectángulo', 'Rectangle') }, { v: 'ellipse', label: t('Elipse', 'Ellipse') }]} />}
    {has('spotlight') && <><Slider label={t('Oscuridad', 'Darkness')} value={Math.round(s.opacity * 100)} min={0} max={95} unit="%" set={v => live({ opacity: v / 100 })} done={p.done} />{one && <Switch label={t('Desenfocar el resto', 'Blur the rest')} value={one.mode === 'blur'} set={v => p.setObj({ mode: v ? 'blur' : undefined })} />}</>}
    {has('blur') && <><Seg label={t('Modo', 'Mode')} value={one?.mode ?? extra.mode} set={mode => { p.setExtra({ mode }); if (one) p.setObj({ mode }); }} options={[{ v: 'pixel', label: t('Pixelar', 'Pixelate') }, { v: 'blur', label: t('Difuminar', 'Blur') }, { v: 'solid', label: t('Tapar', 'Cover') }]} />
      {(one?.mode ?? extra.mode) === 'solid' ? <Color label={t('Color', 'Colour')} value={s.fill || '#1c2024'} set={fill => p.setStyle({ fill })} palette={palette} /> : <Slider label={t('Fuerza', 'Strength')} value={one?.strength ?? extra.strength} min={4} max={48} unit=" px" set={strength => { p.setExtra({ strength }); if (one) p.setObj({ strength }, true); }} done={p.done} />}
      <p className="note">{t('Para contraseñas y tarjetas usa Tapar: lo pixelado a veces se puede reconstruir.', 'For passwords and cards use Cover: pixelated text can sometimes be rebuilt.')}</p></>}
    {has('text', 'callout') && <><Slider label={t('Tamaño de letra', 'Font size')} value={s.size ?? 24} min={8} max={160} unit=" px" set={size => live({ size })} done={p.done} />
      <div className="line"><Btn icon={Bold} title={t('Negrita', 'Bold')} on={!!s.bold} onClick={() => p.setStyle({ bold: !s.bold })} /><Btn icon={Italic} title={t('Cursiva', 'Italic')} on={!!s.italic} onClick={() => p.setStyle({ italic: !s.italic })} /><Seg label={t('Alineación', 'Alignment')} value={s.align ?? (type === 'text' ? 'left' : 'center')} set={align => p.setStyle({ align })} options={[{ v: 'left', label: <AlignLeft size={16} />, title: t('Izquierda', 'Left') }, { v: 'center', label: <AlignCenter size={16} />, title: t('Centro', 'Centre') }, { v: 'right', label: <AlignRight size={16} />, title: t('Derecha', 'Right') }]} /></div>
      <Field label={t('Tipo de letra', 'Typeface')}><select value={s.font ?? ''} onChange={e => p.setStyle({ font: e.target.value || undefined })}><option value="">Hanken Grotesk</option>{['Segoe UI', 'Arial', 'Calibri', 'Georgia', 'Times New Roman', 'Courier New', 'Consolas', 'Impact', 'Comic Sans MS'].map(f => <option key={f}>{f}</option>)}</select></Field></>}
    {has('step') && <>{one ? <Field label={t('Número o letra', 'Number or letter')}><input value={one.text || String(one.n ?? 1)} maxLength={4} onChange={e => p.setObj(/^\d+$/.test(e.target.value) ? { n: +e.target.value, text: '' } : { text: e.target.value }, true)} onBlur={p.done} /></Field> : <Slider label={t('Tamaño', 'Size')} value={s.size ?? 40} min={16} max={160} unit=" px" set={size => live({ size })} />}<Btn onClick={p.renumber}>{t('Renumerar desde 1', 'Renumber from 1')}</Btn></>}
    {has('arrow', 'line', 'rect', 'ellipse', 'shape', 'pen', 'highlight', 'magnify', 'callout', 'step') && <Slider label={t('Grosor', 'Thickness')} value={s.width} min={type === 'pen' || type === 'arrow' || type === 'line' || type === 'highlight' ? 1 : 0} max={type === 'highlight' ? 80 : 40} unit=" px" set={width => live({ width })} done={p.done} />}
    {has('rect', 'callout') && <Slider label={t('Esquinas', 'Corners')} value={s.radius ?? 0} min={0} max={80} unit=" px" set={radius => live({ radius })} done={p.done} />}
    {has('arrow', 'line', 'rect', 'ellipse', 'shape', 'callout') && <Switch label={t('Línea discontinua', 'Dashed line')} value={!!s.dash} set={dash => p.setStyle({ dash })} />}
    {(drawn || has('stamp', 'image')) && !has('highlight', 'magnify') && <Switch label={t('Sombra', 'Shadow')} value={s.shadow} set={shadow => p.setStyle({ shadow })} />}
    {(drawn || has('stamp', 'image')) && !has('magnify') && <Slider label={t('Opacidad', 'Opacity')} value={Math.round(s.opacity * 100)} min={10} max={100} unit="%" set={v => live({ opacity: v / 100 })} done={p.done} />}
    {tool === 'fill' && !sel.length && <><Color label={t('Color', 'Colour')} value={extra.color} set={color => p.setExtra({ color })} palette={palette} none /><p className="note">{t('Sin color deja la zona transparente.', 'No colour makes the area transparent.')}</p><Slider label={t('Tolerancia', 'Tolerance')} value={extra.tolerance} min={0} max={100} set={tolerance => p.setExtra({ tolerance })} /><Switch label={t('Toda la imagen', 'Whole image')} value={extra.everywhere} set={everywhere => p.setExtra({ everywhere })} /></>}
    {tool === 'erase' && !sel.length && <Slider label={t('Tamaño', 'Size')} value={extra.size} min={4} max={200} unit=" px" set={size => p.setExtra({ size })} />}
    {tool === 'cut' && <><Seg label={t('Dirección', 'Direction')} value={extra.axis} set={axis => p.setExtra({ axis })} options={[{ v: 'y', label: t('Franja horizontal', 'Horizontal band') }, { v: 'x', label: t('Franja vertical', 'Vertical band') }]} /><Field label={t('Unión', 'Joint')}><select value={extra.edge} onChange={e => p.setExtra({ edge: e.target.value as Edge })}>{EDGES.filter(e => e.v !== 'fade').map(e => <option key={e.v} value={e.v}>{e.v === 'none' ? t('Sin marca', 'No mark') : t(e.es, e.en)}</option>)}</select></Field><p className="note">{t('Arrastra sobre la parte que sobra. El resto se junta.', 'Drag over the part you do not need. The rest joins.')}</p></>}
    {tool === 'move' && !sel.length && <p className="note">{t('Pasa sobre un botón, icono o texto y arrástralo. El hueco toma el color del fondo.', 'Point at a button, icon or text and drag it. The gap takes the background colour.')}</p>}
    {tool === 'words' && !sel.length && <p className="note">{t('Haz clic en una línea reconocida para cambiarla.', 'Click a recognized line to change it.')}</p>}
    {tool === 'crop' && p.children}
    {sel.length > 0 && <div className="line end"><Btn icon={ArrowUpToLine} title={t('Traer al frente', 'Bring to front')} onClick={() => p.order(true)} /><Btn icon={ArrowDownToLine} title={t('Enviar al fondo', 'Send to back')} onClick={() => p.order(false)} /><Btn icon={Copy} title={t('Duplicar', 'Duplicate')} onClick={p.copy} /><Btn icon={Trash2} kind="danger" title={t('Eliminar', 'Delete')} onClick={p.remove} /></div>}
  </aside>;
}
function Finish({ doc, fx, done, settings }: PanelProps) {
  const f = doc.fx, clean = JSON.stringify(f) === JSON.stringify(NO_FX);
  const pick = (x: Partial<Effects>) => fx({ ...NO_FX, ...x });
  const looks: { name: string; fx: Partial<Effects> }[] = [
    { name: t('Limpia', 'Clean'), fx: {} }, { name: t('Sombra', 'Shadow'), fx: { shadow: 26, radius: 10 } }, { name: t('Marco', 'Frame'), fx: { border: 3 } },
    { name: t('Rota', 'Torn'), fx: { shadow: 14, edges: { t: 'none', r: 'none', b: 'torn', l: 'none' } } }, { name: t('Póster', 'Poster'), fx: { shadow: 30, radius: 14, padding: 48, background: '#f2a007,#d63c1e' } }, { name: t('Difusa', 'Fade'), fx: { edges: { t: 'none', r: 'none', b: 'fade', l: 'none' } } },
  ];
  return <><div className="looks">{looks.map((l, i) => <button type="button" key={i} onClick={() => pick(l.fx)}><i className={`look l${i}`} />{l.name}</button>)}</div>
    <Slider label={t('Sombra', 'Shadow')} value={f.shadow} min={0} max={60} unit=" px" set={shadow => fx({ shadow }, true)} done={done} />
    <Slider label={t('Esquinas', 'Corners')} value={f.radius} min={0} max={80} unit=" px" set={radius => fx({ radius }, true)} done={done} />
    <Slider label={t('Borde', 'Border')} value={f.border} min={0} max={40} unit=" px" set={border => fx({ border }, true)} done={done} />
    {f.border > 0 && <Color label={t('Color del borde', 'Border colour')} value={f.borderColor} set={borderColor => fx({ borderColor })} palette={settings.palette} />}
    <Slider label={t('Margen', 'Margin')} value={f.padding} min={0} max={200} unit=" px" set={padding => fx({ padding }, true)} done={done} />
    <div className="color"><span>{t('Fondo', 'Background')}</span><div>{BACKS.map(b => <button type="button" key={b} className={`sw${b ? '' : ' none'}${f.background === b ? ' on' : ''}`} aria-label={b || t('Transparente', 'Transparent')} title={b || t('Transparente', 'Transparent')} style={b ? { background: b.includes(',') ? `linear-gradient(135deg, ${b})` : b } : undefined} onClick={() => fx({ background: b, padding: b && !f.padding ? 40 : f.padding })} />)}</div></div>
    <div className="edges"><span>{t('Orillas', 'Edges')}</span>{(['t', 'r', 'b', 'l'] as const).map((k, i) => <select key={k} aria-label={[t('Arriba', 'Top'), t('Derecha', 'Right'), t('Abajo', 'Bottom'), t('Izquierda', 'Left')][i]} title={[t('Arriba', 'Top'), t('Derecha', 'Right'), t('Abajo', 'Bottom'), t('Izquierda', 'Left')][i]} value={f.edges[k]} onChange={e => fx({ edges: { ...f.edges, [k]: e.target.value as Edge } })}>{EDGES.map(e => <option key={e.v} value={e.v}>{'↑→↓←'[i]} {t(e.es, e.en)}</option>)}</select>)}</div>
    {!clean && <Btn kind="ghost" onClick={() => pick({})}>{t('Quitar acabado', 'Remove finish')}</Btn>}</>;
}
