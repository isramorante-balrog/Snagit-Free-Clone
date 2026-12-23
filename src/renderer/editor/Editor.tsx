import { ArrowLeft, ArrowUpRight, Circle, Crop, Eraser, EyeOff, Focus, Hash, Highlighter, ImageDown, MessageSquare, Minus, MousePointer2, Move, PaintBucket, PenLine, Redo2, ScanText, Scissors, Search, Shapes, Share2, Square, Stamp, TextCursorInput, Type, Undo2, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getLang, t } from '../../shared/i18n';
import type { Doc, Item, Obj, ObjType, Point, QuickStyle, Rect, Settings, Style } from '../../shared/types';
import { call } from '../bridge';
import { decode, type Pixels } from '../engine/assets';
import { center, hit, lineOf, LINES, local, norm, onCurve, PAD, renderFinal, renderFlat, textHeight, textWidth, turn, WORDS, LEADING, FONT } from '../engine/draw';
import { recognize, type Line } from '../engine/ocr';
import * as px from '../engine/pixels';
import { Btn, failed, Menu, run, toast } from '../ui/kit';
import { Strip } from '../views/Strip';
import { Adjust, Redact, Resize, TextResult } from './Dialogs';
import { EXTRA, NAMES, Panel, type Extra } from './Panel';
import { fit, starting, uid, update, useDoc, type Tool } from './doc';
import { copyImage, quickSave, shareEntries } from './share';

const TOOLS: ([Tool, LucideIcon, string] | null)[] = [['select', MousePointer2, 'V'], ['arrow', ArrowUpRight, 'A'], ['text', Type, 'T'], ['callout', MessageSquare, 'C'], ['step', Hash, 'N'], ['rect', Square, 'R'], ['ellipse', Circle, 'O'], ['line', Minus, 'I'], ['shape', Shapes, 'F'], ['pen', PenLine, 'P'], ['highlight', Highlighter, 'H'], ['stamp', Stamp, 'S'], null,
  ['blur', EyeOff, 'B'], ['spotlight', Focus, 'L'], ['magnify', Search, 'M'], null, ['crop', Crop, 'X'], ['cut', Scissors, 'K'], ['move', Move, 'G'], ['words', TextCursorInput, 'W'], ['erase', Eraser, 'E'], ['fill', PaintBucket, 'U']];
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot' | 'a' | 'b' | 'mid' | 'tail';
const BOX: [Handle, number, number][] = [['nw', 0, 0], ['n', .5, 0], ['ne', 1, 0], ['e', 1, .5], ['se', 1, 1], ['s', .5, 1], ['sw', 0, 1], ['w', 0, .5]];
type Drag = { kind: 'make' | 'move' | 'size' | 'box' | 'crop' | 'cropmove' | 'band' | 'erase' | 'pan'; from: Point; objs: Obj[]; handle?: Handle; rect?: Rect; moved?: boolean; path?: Point[]; scroll?: Point };
const KEEP = new Set<ObjType>(['stamp', 'step', 'image']);
let copied: Obj[] = [];

function resize(o: Obj, h: Handle, p: Point, keep: boolean): Partial<Obj> {
  const c = center(o), q = turn(p, c, -(o.rot ?? 0));
  let l = o.x, tp = o.y, r = o.x + o.w, b = o.y + o.h;
  if (h.includes('w')) l = Math.min(q.x, r - 6); if (h.includes('e')) r = Math.max(q.x, l + 6); if (h[0] === 'n') tp = Math.min(q.y, b - 6); if (h[0] === 's') b = Math.max(q.y, tp + 6);
  if (keep && h.length === 2) { const k = Math.max((r - l) / o.w, (b - tp) / o.h), w = o.w * k, hh = o.h * k; if (h.includes('w')) l = r - w; else r = l + w; if (h[0] === 'n') tp = b - hh; else b = tp + hh; }
  const n = turn({ x: (l + r) / 2, y: (tp + b) / 2 }, c, o.rot ?? 0), w = r - l, hh = b - tp;
  // Tail and lens keep pointing at the same place while the box changes.
  const pts = (o.type === 'callout' || o.type === 'magnify') && o.pts ? [{ x: o.pts[0].x + o.x - (n.x - w / 2), y: o.pts[0].y + o.y - (n.y - hh / 2) }] : o.pts;
  return { x: n.x - w / 2, y: n.y - hh / 2, w, h: hh, pts };
}

export function Editor({ item, settings, setSettings, clouds, back, open }: { item: Item; settings: Settings; setSettings: (p: Partial<Settings>) => void; clouds: { name: string; dir: string }[]; back: () => void; open: (id: string) => void }) {
  const { doc, assets, now, change, commit, undo, redo, marks, save } = useDoc(item);
  const [tool, setTool_] = useState<Tool>('select'), [sel, setSel] = useState<string[]>([]), [zoom, setZoom] = useState(1), [styles, setStyles] = useState<Record<ObjType, Style> | null>(null), [extra, setExtra_] = useState<Extra>(EXTRA);
  const [editing, setEditing] = useState<string | null>(null), [area, setArea] = useState<Rect | null>(null), [cropping, setCropping] = useState<Rect | null>(null), [band, setBand] = useState<Rect | null>(null), [spot, setSpot] = useState<Rect | null>(null), [lines, setLines] = useState<Line[] | null>(null), [busy, setBusy] = useState(''), [dialog, setDialog] = useState<'resize' | 'adjust' | 'redact' | 'text' | null>(null), [title, setTitle] = useState(item.title);
  const flat = useRef<HTMLCanvasElement>(null), board = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null), space = useRef(false), raf = useRef(0), readFor = useRef<string | null>(null);
  const setExtra = (p: Partial<Extra>) => setExtra_(e => ({ ...e, ...p }));
  const picked = useMemo(() => doc?.objects.filter(o => sel.includes(o.id)) ?? [], [doc, sel]);
  const one = picked.length === 1 ? picked[0] : null, st = styles ?? starting(1300);
  const base = () => assets?.get(now.current?.base) ?? null;

  useEffect(() => { if (doc && !styles) setStyles(starting(doc.w)); }, [doc, styles]);
  useEffect(() => { if (!doc || !assets) return; cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { if (flat.current) renderFlat(flat.current, doc, assets, editing ?? undefined); }); }, [doc, assets, editing]);
  useEffect(() => { void document.fonts.ready.then(() => { if (flat.current && now.current && assets) renderFlat(flat.current, now.current, assets); }); }, [assets, now]);
  const fitView = useCallback(() => { const b = board.current, d = now.current; if (!b || !d) return; const k = Math.min((b.clientWidth - 72) / d.w, (b.clientHeight - 72) / d.h, 1); setZoom(d.h / d.w > 3 ? Math.min(1, (b.clientWidth - 72) / d.w) : Math.max(0.05, k)); }, [now]);
  const shown = !!doc;
  useLayoutEffect(() => { if (shown) fitView(); }, [shown, fitView]);
  const setTool = useCallback((x: Tool) => { setTool_(x); setEditing(null); setBand(null); setSpot(null); setArea(null); setCropping(x === 'crop' && now.current ? { x: 0, y: 0, w: now.current.w, h: now.current.h } : null); if (x !== 'select') setSel([]); }, [now]);
  const zoomTo = useCallback((k: number, at?: Point) => {
    const b = board.current!, next = Math.max(0.05, Math.min(8, k)), r = stage.current!.getBoundingClientRect(), v = at ?? { x: b.getBoundingClientRect().left + b.clientWidth / 2, y: b.getBoundingClientRect().top + b.clientHeight / 2 };
    const p = { x: (v.x - r.left) / zoom, y: (v.y - r.top) / zoom };
    setZoom(next);
    requestAnimationFrame(() => { const q = stage.current!.getBoundingClientRect(); b.scrollLeft += q.left + p.x * next - v.x; b.scrollTop += q.top + p.y * next - v.y; });
  }, [zoom]);
  useEffect(() => {
    const b = board.current; if (!b) return;
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * 0.0016), { x: e.clientX, y: e.clientY }); };
    b.addEventListener('wheel', wheel, { passive: false });
    return () => b.removeEventListener('wheel', wheel);
  }, [zoom, zoomTo, shown]);

  const task = useCallback((label: string, f: () => Promise<void>) => { setBusy(label); f().catch(failed).finally(() => setBusy('')); }, []);
  /** Recognized text of the current pixels, read once per picture. */
  const read = useCallback(async (): Promise<Line[]> => {
    const d = now.current, b = base();
    if (!d || !b) return [];
    if (lines && readFor.current === d.base) return lines;
    const l = await recognize(b);
    readFor.current = d.base; setLines(l);
    void call('lib:patch', item.id, { ocr: l.map(x => x.text).join('\n').slice(0, 20000) });
    return l;
     
  }, [lines, assets, item.id]);
  useEffect(() => { if (tool === 'words') task(t('Leyendo el texto…', 'Reading the text…'), async () => { if (!(await read()).length) toast(t('No se encontró texto', 'No text was found')); });   }, [tool, doc?.base]);
  /** Replaces the pixels; objects move with them. */
  const pixels = useCallback((f: (p: Pixels, d: Doc) => HTMLCanvasElement, move?: (o: Obj) => Obj) => {
    const b = base(), d = now.current;
    if (!b || !d || !assets) { toast(t('Esta imagen no tiene fondo que editar', 'This image has no background to edit')); return; }
    const c = f(b, d), name = assets.add(c);
    change(x => ({ ...x, base: name, w: c.width, h: c.height, objects: move ? x.objects.map(o => fit(move(o))) : x.objects }));
     
  }, [assets, change]);
  const shift = (o: Obj, dx: number, dy: number): Obj => ({ ...o, x: o.x + dx, y: o.y + dy });

  const make = (type: ObjType, p: Point): Obj => {
    const s = structuredClone(st[type]), o: Obj = { id: uid(), type, x: p.x, y: p.y, w: 0, h: 0, style: s }, kind = extra.kind[type];
    if (kind) o.kind = kind;
    if (type === 'pen' || type === 'highlight') o.pts = [{ x: 0, y: 0 }];
    if (type === 'blur') { o.mode = extra.mode; o.strength = extra.strength; }
    if (type === 'magnify') o.zoom = extra.zoom;
    if (type === 'step') { const z = s.size ?? 40; o.n = Math.max(0, ...doc!.objects.filter(q => q.type === 'step' && !q.text).map(q => q.n ?? 0)) + 1; Object.assign(o, { x: p.x - z / 2, y: p.y - z / 2, w: z, h: z }); }
    if (type === 'stamp') { const z = s.size ?? 64, w = WORDS[kind] ? z * 3.4 : z; o.text = WORDS[kind]?.[getLang()]; Object.assign(o, { x: p.x - w / 2, y: p.y - z / 2, w, h: z }); }
    return o;
  };
  const add = (o: Obj, live = false) => change(d => ({ ...d, objects: [...d.objects, o] }), live);
  const at = (e: { clientX: number; clientY: number }): Point => { const r = stage.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; };
  const handles = (o: Obj): { h: Handle; p: Point }[] => {
    if (LINES.has(o.type)) { const l = lineOf(o); return [{ h: 'a', p: l.a }, { h: 'mid', p: onCurve(o, 0.5) }, { h: 'b', p: l.b }]; }
    const c = center(o), g = 26 / zoom, out = BOX.filter(([h]) => o.type !== 'text' || h === 'e' || h === 'w').map(([h, x, y]) => ({ h, p: turn({ x: o.x + o.w * x, y: o.y + o.h * y }, c, o.rot ?? 0) }));
    if (!['blur', 'spotlight', 'magnify'].includes(o.type)) out.push({ h: 'rot', p: turn({ x: c.x, y: o.y - g }, c, o.rot ?? 0) });
    if (o.type === 'callout' || o.type === 'magnify') { const q = o.pts?.[0] ?? { x: o.w / 2, y: o.type === 'callout' ? o.h + 30 : o.h / 2 }; out.push({ h: 'tail', p: turn({ x: o.x + q.x, y: o.y + q.y }, c, o.rot ?? 0) }); }
    return out;
  };
  const lift = (r: Rect): Obj | null => {
    const b = base();
    if (!b || !assets || r.w < 3 || r.h < 3) return null;
    const q = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }, bg = px.around(b, q), piece = assets.add(px.withoutBackground(px.cropped(b, q), 5)), hole = assets.add(px.filled(b, q, bg));
    const o: Obj = { id: uid(), type: 'image', ...q, asset: piece, style: structuredClone(st.image) };
    change(d => ({ ...d, base: hole, objects: [...d.objects, o] }));
    return o;
  };

  const down = (e: React.PointerEvent) => {
    if (!doc || e.button === 2) return;
    const p = at(e), slack = 5 / zoom;
    (document.activeElement as HTMLElement)?.blur?.();
    if (editing) return;
    board.current!.setPointerCapture(e.pointerId);
    if (e.button === 1 || space.current) { drag.current = { kind: 'pan', from: { x: e.clientX, y: e.clientY }, objs: [], scroll: { x: board.current!.scrollLeft, y: board.current!.scrollTop } }; return; }
    const near = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) < 9 / zoom;
    if (one) { const h = handles(one).reverse().find(x => near(x.p)); if (h) { drag.current = { kind: 'size', handle: h.h, from: p, objs: [one] }; return; } }
    if (tool === 'crop' && cropping) { const h = BOX.find(([, x, y]) => near({ x: cropping.x + cropping.w * x, y: cropping.y + cropping.h * y }))?.[0]; const inside = p.x > cropping.x && p.y > cropping.y && p.x < cropping.x + cropping.w && p.y < cropping.y + cropping.h, whole = cropping.w === doc.w && cropping.h === doc.h; drag.current = h ? { kind: 'crop', handle: h, from: p, objs: [], rect: cropping } : inside && !whole ? { kind: 'cropmove', from: p, objs: [], rect: cropping } : { kind: 'crop', from: p, objs: [] }; return; }
    if (tool === 'cut') { drag.current = { kind: 'band', from: p, objs: [] }; return; }
    if (tool === 'erase') { drag.current = { kind: 'erase', from: p, objs: [], path: [p] }; return; }
    if (tool === 'fill') { if (p.x >= 0 && p.y >= 0 && p.x < doc.w && p.y < doc.h) pixels(b => px.flood(b, p.x, p.y, extra.tolerance, extra.color || null, extra.everywhere)); return; }
    if (tool === 'words') {
      const l = lines?.find(q => p.x >= q.x - 3 && p.y >= q.y - 3 && p.x <= q.x + q.w + 3 && p.y <= q.y + q.h + 3), b = base();
      if (l && b && assets) {
        const r = { x: l.x - 1, y: l.y - 1, w: l.w + 2, h: l.h + 2 }, bg = px.around(b, r), ink = px.inkOf(b, r, bg);
        // The width of the original line gives the size of the letters.
        let size = Math.max(8, l.h); const style: Style = { ...structuredClone(st.text), stroke: ink, color: ink, bold: false, shadow: false, font: 'Segoe UI', fill: '' };
        size = Math.max(7, Math.min(l.h * 1.6, size * l.w / textWidth(l.text, { ...style, size })));
        const o = fit({ id: uid(), type: 'text', x: l.x, y: 0, w: Math.max(l.w * 1.4, l.w + 40), h: 0, text: l.text, style: { ...style, size: Math.round(size * 2) / 2 } }); o.y = l.y + l.h / 2 - o.h / 2;
        const hole = assets.add(px.filled(b, r, bg));
        change(d => ({ ...d, base: hole, objects: [...d.objects, o] }));
        setTool('select'); setSel([o.id]);
        // The press that is still going on would take the focus away from the text box.
        setTimeout(() => setEditing(o.id));
      }
      return;
    }
    if (tool === 'move') {
      const b = base(), r = b && px.detect(b, p.x, p.y);
      if (r) { const o = lift(r); if (o) { setTool('select'); setSel([o.id]); drag.current = { kind: 'move', from: p, objs: [o] }; } } else drag.current = { kind: 'box', from: p, objs: [] };
      return;
    }
    const o = [...doc.objects].reverse().find(q => hit(q, p, slack));
    if (tool === 'select') {
      if (!o) { if (!e.shiftKey) setSel([]); drag.current = { kind: 'box', from: p, objs: [] }; return; }
      const ids = e.shiftKey ? (sel.includes(o.id) ? sel.filter(i => i !== o.id) : [...sel, o.id]) : sel.includes(o.id) ? sel : [o.id];
      setSel(ids); drag.current = { kind: 'move', from: p, objs: doc.objects.filter(q => ids.includes(q.id)) }; return;
    }
    const n = make(tool as ObjType, p);
    setSel([]);
    if (tool === 'step' || tool === 'stamp') { add(n); return; }
    add(n, true);
    drag.current = { kind: 'make', from: p, objs: [n] };
  };
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current, p = at(e);
    if (!d) { if (tool === 'move') { const b = base(); setSpot(b && p.x >= 0 && p.y >= 0 && p.x < b.width && p.y < b.height ? px.detect(b, p.x, p.y) : null); } return; }
    if (d.kind === 'pan') { board.current!.scrollLeft = d.scroll!.x - (e.clientX - d.from.x); board.current!.scrollTop = d.scroll!.y - (e.clientY - d.from.y); return; }
    let dx = p.x - d.from.x, dy = p.y - d.from.y;
    if (!d.moved && Math.hypot(dx, dy) * zoom < 3) return;
    d.moved = true;
    const span = (sq: boolean): Rect => { let w = dx, h = dy; if (sq) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; } return norm({ x: d.from.x, y: d.from.y, w, h }); };
    if (d.kind === 'move') { if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } const m = new Map(d.objs.map(o => [o.id, o])); change(update([...m.keys()], o => ({ x: m.get(o.id)!.x + dx, y: m.get(o.id)!.y + dy })), true); }
    else if (d.kind === 'box') setArea(span(false));
    else if (d.kind === 'band') setBand(span(false));
    else if (d.kind === 'erase') { d.path!.push(p); setArea(null); setSpot({ x: p.x - extra.size / 2, y: p.y - extra.size / 2, w: extra.size, h: extra.size }); const c = flat.current!.getContext('2d')!, l = d.path!; c.save(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = extra.size; c.lineCap = 'round'; c.beginPath(); c.moveTo(l[l.length - 2].x, l[l.length - 2].y); c.lineTo(p.x, p.y); c.stroke(); c.restore(); }
    else if (d.kind === 'cropmove') setCropping({ ...d.rect!, x: d.rect!.x + dx, y: d.rect!.y + dy });
    else if (d.kind === 'crop') {
      let r = d.rect ? { ...d.rect, ...resize({ ...d.rect, id: '', type: 'rect', style: st.rect }, d.handle!, p, e.shiftKey) } as Rect : span(e.shiftKey);
      if (extra.ratio) r = { ...r, h: r.w / extra.ratio };
      setCropping({ x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) });
    } else if (d.kind === 'make') {
      const o = d.objs[0];
      if (LINES.has(o.type)) { if (e.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; } change(update([o.id], () => ({ w: dx, h: dy })), true); }
      else if (o.type === 'pen' || o.type === 'highlight') {
        const path = d.path ??= [{ ...d.from }]; if (e.shiftKey) { path.length = 1; path.push({ x: p.x, y: d.from.y }); } else path.push(p);
        const x = Math.min(...path.map(q => q.x)), y = Math.min(...path.map(q => q.y)), w = Math.max(1, Math.max(...path.map(q => q.x)) - x), h = Math.max(1, Math.max(...path.map(q => q.y)) - y);
        change(update([o.id], () => ({ x, y, w, h, pts: path.map(q => ({ x: (q.x - x) / w, y: (q.y - y) / h })) })), true);
      } else change(update([o.id], () => span(e.shiftKey)), true);
    } else if (d.kind === 'size') {
      const o = d.objs[0], h = d.handle!;
      change(update([o.id], () => {
        if (h === 'rot') { const c = center(o); let a = Math.atan2(p.y - c.y, p.x - c.x) + Math.PI / 2; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; return { rot: Math.abs(a) < 0.03 ? 0 : a }; }
        if (h === 'tail') { const q = local(o, p); return { pts: [{ x: q.x - o.x, y: q.y - o.y }] }; }
        if (h === 'a') return { x: p.x, y: p.y, w: o.x + o.w - p.x, h: o.y + o.h - p.y };
        if (h === 'b') return { w: p.x - o.x, h: p.y - o.y };
        if (h === 'mid') { const m = { x: p.x - (o.x + o.w / 2), y: p.y - (o.y + o.h / 2) }; return { pts: Math.hypot(m.x, m.y) < 8 / zoom ? undefined : [m] }; }
        return resize(o, h, p, KEEP.has(o.type) !== e.shiftKey);
      }), true);
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !doc) return;
    if (d.kind === 'make') {
      const o = now.current!.objects.find(q => q.id === d.objs[0].id)!;
      if (o.type === 'text' || o.type === 'callout') {
        const size = o.style.size ?? 24, w = Math.max(o.w, d.moved ? size * 3 : size * 9);
        change(update([o.id], () => ({ w, h: Math.max(o.h, o.type === 'callout' ? size * 2.4 : 0), text: '', ...(o.type === 'callout' ? { pts: [{ x: w * 0.2, y: Math.max(o.h, size * 2.4) + size * 1.6 }] } : {}) })), true);
        setTool('select'); setSel([o.id]); setEditing(o.id); return;
      }
      if (!d.moved) { change(x => ({ ...x, objects: x.objects.filter(q => q.id !== o.id) }), true); commit(); return; }
      if (o.type === 'magnify') change(update([o.id], q => ({ pts: [{ x: q.w / 2, y: q.h / 2 }] })), true);
      commit();
      if (!['pen', 'highlight', 'blur', 'spotlight'].includes(o.type)) setSel([o.id]);
      return;
    }
    if (d.kind === 'box') {
      const r = area; setArea(null);
      if (!r || !d.moved) return;
      if (tool === 'move') { const o = lift(r); if (o) { setTool('select'); setSel([o.id]); } return; }
      setSel(doc.objects.filter(o => { const q = norm(o); return q.x < r.x + r.w && q.y < r.y + r.h && q.x + q.w > r.x && q.y + q.h > r.y; }).map(o => o.id)); return;
    }
    if (d.kind === 'band') {
      const r = band; setBand(null);
      if (!r || !d.moved) return;
      const y = extra.axis === 'y', len = y ? doc.h : doc.w, a = Math.max(0, Math.round(y ? r.y : r.x)), b = Math.min(len, Math.round(y ? r.y + r.h : r.x + r.w)), size = b - a, gap = 14;
      if (size < 2 || size > len - 4) return;
      const g = extra.edge === 'none' ? 0 : gap;
      pixels(p => px.cutOut(p, extra.axis, a, size, extra.edge, gap), o => { const c = center(norm(o)); return (y ? c.y : c.x) > a + size / 2 ? shift(o, y ? 0 : g - size, y ? g - size : 0) : o; });
      return;
    }
    if (d.kind === 'erase') { setSpot(null); pixels(b => px.erased(b, d.path!, extra.size)); return; }
    if (d.moved) commit();
  };
  const applyCrop = (r: Rect) => {
    const d = now.current!;
    if (r.x === 0 && r.y === 0 && r.w === d.w && r.h === d.h) { setTool('select'); return; }
    const name = d.base && assets ? assets.add(px.cropped(base()!, r)) : null;
    change(x => ({ ...x, base: name, w: r.w, h: r.h, objects: x.objects.map(o => shift(o, -r.x, -r.y)) }));
    setTool('select'); requestAnimationFrame(fitView);
  };

  const remove = useCallback(() => { change(d => ({ ...d, objects: d.objects.filter(o => !sel.includes(o.id)) })); setSel([]); }, [change, sel]);
  const paste = useCallback((list: Obj[]) => { const n = list.map(o => ({ ...structuredClone(o), id: uid(), x: o.x + 16, y: o.y + 16, cursor: undefined })); change(d => ({ ...d, objects: [...d.objects, ...n] })); setSel(n.map(o => o.id)); copied = n; }, [change]);
  const insert = useCallback(async (data: Uint8Array, type: string) => { const b = await decode(data, type), d = now.current!, k = Math.min(1, d.w * 0.8 / b.width, d.h * 0.8 / b.height), w = b.width * k, h = b.height * k, o: Obj = { id: uid(), type: 'image', asset: assets!.add(b), x: (d.w - w) / 2, y: (d.h - h) / 2, w, h, style: structuredClone(st.image) }; change(x => ({ ...x, objects: [...x.objects, o] })); setTool('select'); setSel([o.id]); }, [assets, change, now, setTool, st.image]);
  const final = useCallback(async () => { commit(); await document.fonts.ready; return renderFinal(now.current!, assets!); }, [assets, commit, now]);
  const setStyle = (p: Partial<Style>, live = false) => {
    if (sel.length) change(update(sel, o => ({ style: { ...o.style, ...p } })), live);
    const type = one?.type ?? (tool in st ? tool as ObjType : null);
    if (type) setStyles(s => ({ ...(s ?? st), [type]: { ...(s ?? st)[type], ...p } }));
  };
  const setObj = (p: Partial<Obj>, live = false) => change(update(sel, () => p), live);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.matches('input:not([type=range]):not([type=checkbox]), textarea, select');
      if (e.key === ' ' && !typing) { space.current = e.type === 'keydown'; if (el === document.body || el === board.current) e.preventDefault(); }
      if (e.type === 'keyup' || document.querySelector('dialog[open], .menu')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 's') { e.preventDefault(); run(quickSave(final(), item, settings)); return; }
      if (typing) return;
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); setSel([]); }
      else if (mod && k === 'y') { e.preventDefault(); redo(); setSel([]); }
      else if (mod && k === 'c') { e.preventDefault(); if (picked.length && !e.shiftKey) { copied = picked; toast(t('Objeto copiado. Ctrl+Mayús+C copia la imagen', 'Object copied. Ctrl+Shift+C copies the image')); } else { copied = []; run(copyImage(final())); } }
      else if (mod && k === 'x' && picked.length) { copied = picked; remove(); }
      else if (mod && k === 'v') { e.preventDefault(); if (copied.length && copied.every(o => !o.asset || assets?.get(o.asset))) paste(copied); else run((async () => { const i = await call<{ type: string; data: Uint8Array } | null>('clip:read'); if (i) await insert(i.data, i.type); else toast(t('No hay ninguna imagen en el portapapeles', 'There is no image in the clipboard')); })()); }
      else if (mod && k === 'd') { e.preventDefault(); if (picked.length) paste(picked); }
      else if (mod && k === 'a') { e.preventDefault(); setTool('select'); setSel(now.current?.objects.map(o => o.id) ?? []); }
      else if (mod && (k === '0' || k === '1')) { e.preventDefault(); if (k === '0') fitView(); else zoomTo(1); }
      else if (mod && (k === '+' || k === '=' || k === '-')) { e.preventDefault(); zoomTo(zoom * (k === '-' ? 0.8 : 1.25)); }
      else if (mod || e.altKey) return;
      else if ((k === 'delete' || k === 'backspace') && sel.length) remove();
      else if (k === 'escape') { if (tool !== 'select') setTool('select'); else setSel([]); }
      else if (k === 'enter' && cropping) applyCrop(cropping);
      else if (k === 'enter' && one && (one.type === 'text' || one.type === 'callout')) { e.preventDefault(); setEditing(one.id); }
      else if (k.startsWith('arrow') && sel.length && !el.closest('.panel, .menu')) { e.preventDefault(); const n = e.shiftKey ? 10 : 1, dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0; change(update(sel, o => ({ x: o.x + dx, y: o.y + dy }))); }
      else { const x = TOOLS.find(q => q?.[2].toLowerCase() === k); if (x) setTool(x[0]); }
    };
    addEventListener('keydown', key); addEventListener('keyup', key);
    return () => { removeEventListener('keydown', key); removeEventListener('keyup', key); };
  });

  if (!doc || !assets) return <div className="loading">{t('Abriendo…', 'Opening…')}</div>;
  const simplify = () => task(t('Simplificando…', 'Simplifying…'), async () => {
    const l = await read(), b = base();
    if (!b || !l.length) { toast(t('No se encontró texto que simplificar', 'No text to simplify was found')); return; }
    let c: Pixels = b; const bars: Obj[] = [];
    for (const q of l) { const r = { x: q.x - 2, y: q.y - 2, w: q.w + 4, h: q.h + 4 }, bg = px.around(b, r), ink = px.inkOf(b, r, bg); c = px.filled(c, r, bg); bars.push({ id: uid(), type: 'rect', x: q.x, y: q.y + q.h * 0.2, w: q.w, h: q.h * 0.6, style: { stroke: '', fill: ink, width: 0, opacity: 0.32, shadow: false, radius: 99 } }); }
    const name = assets.add(c as HTMLCanvasElement);
    change(d => ({ ...d, base: name, objects: [...bars, ...d.objects] })); setLines(null);
  });
  const caption = () => {
    const h = Math.max(34, Math.round(doc.w * 0.028)), size = Math.round(h * 0.45), text = [item.app, item.source !== item.app ? item.source : '', new Date(item.created).toLocaleString(getLang()), item.os].filter(Boolean).join('  ·  ');
    pixels((b, d) => { const c = px.cropped(b, { x: 0, y: 0, w: d.w, h: d.h + h }), q = c.getContext('2d')!; q.fillStyle = '#1c2024'; q.fillRect(0, d.h, d.w, h); return c; });
    add(fit({ id: uid(), type: 'text', x: 12, y: doc.h + (h - size * LEADING) / 2, w: doc.w - 24, h: 0, text, style: { ...st.text, size, bold: false, stroke: '#ffffff', color: '#ffffff' } }));
  };
  const rotate = (how: 'cw' | 'ccw' | 'h' | 'v') => {
    const { w, h } = doc;
    pixels(b => px.turned(b, how), o => {
      if (LINES.has(o.type)) { const f = (p: Point): Point => how === 'cw' ? { x: h - p.y, y: p.x } : how === 'ccw' ? { x: p.y, y: w - p.x } : how === 'h' ? { x: w - p.x, y: p.y } : { x: p.x, y: h - p.y }, a = f(o), b = f({ x: o.x + o.w, y: o.y + o.h }); return { ...o, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, pts: undefined }; }
      const c = center(o), n = how === 'cw' ? { x: h - c.y, y: c.x } : how === 'ccw' ? { x: c.y, y: w - c.x } : how === 'h' ? { x: w - c.x, y: c.y } : { x: c.x, y: h - c.y }, side = (how === 'cw' || how === 'ccw') && ['rect', 'ellipse', 'blur', 'spotlight', 'highlight'].includes(o.type);
      const rw = side ? o.h : o.w, rh = side ? o.w : o.h; return { ...o, x: n.x - rw / 2, y: n.y - rh / 2, w: rw, h: rh };
    });
    requestAnimationFrame(fitView);
  };
  const edit = editing ? doc.objects.find(o => o.id === editing) : null;
  const endEdit = () => { const o = now.current!.objects.find(q => q.id === editing); setEditing(null); if (o && !o.text?.trim()) { change(d => ({ ...d, objects: d.objects.filter(q => q.id !== o.id) }), true); setSel([]); } commit(); };
  const box = (r: Rect, cls: string, key?: string) => <rect key={key} className={cls} x={r.x * zoom} y={r.y * zoom} width={Math.max(0, r.w * zoom)} height={Math.max(0, r.h * zoom)} />;
  const cursorObj = doc.objects.find(o => o.cursor), W = doc.w * zoom, H = doc.h * zoom;
  const cur = cropping;
  return <div className="editor">
    <header className="bar">
      <Btn icon={ArrowLeft} kind="ghost" title={t('Volver', 'Back')} onClick={back} />
      <input className="title" aria-label={t('Título', 'Title')} placeholder={item.source || t('Sin título', 'Untitled')} value={title} onChange={e => setTitle(e.target.value)} onBlur={() => { if (title !== item.title) void call('lib:patch', item.id, { title }); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <span className="grow" />
      <Btn icon={Undo2} kind="ghost" title={t('Deshacer (Ctrl+Z)', 'Undo (Ctrl+Z)')} disabled={!marks.undo} onClick={() => { undo(); setSel([]); }} /><Btn icon={Redo2} kind="ghost" title={t('Rehacer (Ctrl+Y)', 'Redo (Ctrl+Y)')} disabled={!marks.redo} onClick={() => { redo(); setSel([]); }} />
      <span className="grow" />
      <Menu icon={ScanText} right kind="ghost" items={[
        { label: t('Copiar todo el texto', 'Copy all the text'), run: () => setDialog('text') }, { label: t('Editar texto de la imagen', 'Edit text in the image'), hint: 'W', run: () => setTool('words') },
        { label: t('Ocultar datos sensibles', 'Hide sensitive data'), run: () => setDialog('redact') }, { label: t('Simplificar', 'Simplify'), run: simplify }]}>{t('Texto', 'Text')}</Menu>
      <Menu icon={ImageDown} right kind="ghost" items={[
        { label: t('Cambiar tamaño', 'Resize'), run: () => setDialog('resize') }, { label: t('Ajustar color y nitidez', 'Adjust colour and sharpness'), run: () => setDialog('adjust') }, '-',
        { label: t('Girar a la derecha', 'Rotate right'), run: () => rotate('cw') }, { label: t('Girar a la izquierda', 'Rotate left'), run: () => rotate('ccw') }, { label: t('Voltear horizontal', 'Flip horizontally'), run: () => rotate('h') }, { label: t('Voltear vertical', 'Flip vertically'), run: () => rotate('v') }, '-',
        { label: t('Quitar fondo', 'Remove background'), run: () => pixels(b => px.withoutBackground(b, 14)) }, { label: t('Añadir datos de la captura', 'Add capture details'), run: caption },
        { label: t('Fijar objetos en la imagen', 'Flatten objects into the image'), off: !doc.objects.length, run: () => { const c = document.createElement('canvas'); renderFlat(c, doc, assets); const n = assets.add(c); change(d => ({ ...d, base: n, bg: '', objects: [] })); setSel([]); } },
        ...(cursorObj ? [{ label: t('Mostrar el puntero', 'Show the pointer'), on: cursorObj.style.opacity > 0, run: () => change(update([cursorObj.id], o => ({ style: { ...o.style, opacity: o.style.opacity ? 0 : 1 } }))) }] : []),
      ]}>{t('Imagen', 'Image')}</Menu>
      <Btn onClick={() => run(copyImage(final()))}>{t('Copiar', 'Copy')}</Btn>
      <Menu icon={Share2} right kind="primary" items={() => shareEntries({ item: { ...item, title }, settings, clouds, get: final, project: async () => { commit(); await save(); return { doc: now.current!, assets }; } })}>{t('Compartir', 'Share')}</Menu>
    </header>
    <nav className="tools" aria-label={t('Herramientas', 'Tools')}>{TOOLS.map((x, i) => x ? <Btn key={x[0]} icon={x[1]} kind="ghost" on={tool === x[0]} title={`${t(...NAMES[x[0]])} (${x[2]})`} onClick={() => setTool(x[0])} /> : <hr key={i} />)}</nav>
    <div className={`board tool-${tool}`} ref={board} tabIndex={-1} onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={e => { const p = at(e), o = [...doc.objects].reverse().find(q => hit(q, p, 4 / zoom)); if (o && (o.type === 'text' || o.type === 'callout')) { setTool('select'); setSel([o.id]); setEditing(o.id); } }}
      onDragOver={e => e.preventDefault()} onDrop={e => { const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); e.stopPropagation(); run(f.arrayBuffer().then(b => insert(new Uint8Array(b), f.type))); } }}>
      <div className="pad" style={{ minWidth: W + 72, minHeight: H + 72 }}>
        <div className="stage" ref={stage} style={{ width: W, height: H }}>
          <canvas ref={flat} style={{ width: W, height: H, imageRendering: zoom >= 3 ? 'pixelated' : 'auto', borderRadius: doc.fx.radius * zoom, outline: doc.fx.border ? `${doc.fx.border * zoom}px solid ${doc.fx.borderColor}` : undefined }} />
          <svg width={W} height={H}>
            {tool === 'words' && lines?.map((l, i) => box(l, 'word', String(i)))}
            {area && box(area, 'marquee')}{spot && (tool === 'erase' ? <circle className="spot" cx={(spot.x + spot.w / 2) * zoom} cy={(spot.y + spot.h / 2) * zoom} r={spot.w / 2 * zoom} /> : box(spot, 'spot'))}
            {band && box(extra.axis === 'y' ? { x: 0, y: band.y, w: doc.w, h: band.h } : { x: band.x, y: 0, w: band.w, h: doc.h }, 'band')}
            {cur && <><path className="shade" fillRule="evenodd" d={`M-4000 -4000H${W + 4000}V${H + 4000}H-4000Z M${cur.x * zoom} ${cur.y * zoom}h${cur.w * zoom}v${cur.h * zoom}h${-cur.w * zoom}Z`} />{box(cur, 'cropbox')}{BOX.map(([h, x, y]) => <rect key={h} className="knob" x={(cur.x + cur.w * x) * zoom - 5} y={(cur.y + cur.h * y) * zoom - 5} width={10} height={10} rx={2} />)}</>}
            {!editing && picked.map(o => LINES.has(o.type) ? null : <rect key={o.id} className="sel" x={norm(o).x * zoom} y={norm(o).y * zoom} width={norm(o).w * zoom} height={norm(o).h * zoom} transform={o.rot ? `rotate(${o.rot * 180 / Math.PI} ${center(o).x * zoom} ${center(o).y * zoom})` : undefined} />)}
            {!editing && one && handles(one).map(({ h, p }) => h === 'mid' || h === 'tail' || h === 'rot' ? <circle key={h} className={`knob ${h}`} data-h={h} cx={p.x * zoom} cy={p.y * zoom} r={5.5} /> : <rect key={h} className="knob" data-h={h} x={p.x * zoom - 5} y={p.y * zoom - 5} width={10} height={10} rx={LINES.has(one.type) ? 5 : 2} />)}
          </svg>
          {edit && <TextBox key={edit.id} o={edit} zoom={zoom} set={text => change(update([edit.id], () => ({ text })), true)} end={endEdit} />}
        </div>
      </div>
    </div>
    <Panel tool={tool} doc={doc} sel={picked} settings={settings} style={st[tool as ObjType] ?? st.rect} extra={extra} setStyle={setStyle} setExtra={setExtra} setObj={setObj} done={commit}
      fx={(f, live) => change(d => ({ ...d, fx: { ...d.fx, ...f } }), live)} remove={remove} copy={() => paste(picked)}
      order={u => change(d => { const s = d.objects.filter(o => sel.includes(o.id)), r = d.objects.filter(o => !sel.includes(o.id)); return { ...d, objects: u ? [...r, ...s] : [...s, ...r] }; })}
      renumber={() => change(d => { let n = 0; return { ...d, objects: d.objects.map(o => o.type === 'step' && !o.text ? { ...o, n: ++n } : o) }; })}
      saveStyle={() => { const type = one?.type ?? tool as ObjType, s = one?.style ?? st[type]; setSettings({ styles: [...settings.styles, { id: uid(), name: t(...NAMES[type]), type, style: structuredClone(s), kind: one?.kind }] }); toast(t('Estilo guardado', 'Style saved')); }}
      useStyle={(q: QuickStyle) => setStyle(q.style)} dropStyle={id => setSettings({ styles: settings.styles.filter(q => q.id !== id) })}>
      {cur && <><div className="line"><label className="field"><span>{t('Ancho', 'Width')}</span><input type="number" value={cur.w} onChange={e => setCropping({ ...cur, w: Math.max(1, +e.target.value) })} /></label><label className="field"><span>{t('Alto', 'Height')}</span><input type="number" value={cur.h} onChange={e => setCropping({ ...cur, h: Math.max(1, +e.target.value) })} /></label></div>
        <label className="field"><span>{t('Proporción', 'Ratio')}</span><select value={extra.ratio} onChange={e => { const ratio = +e.target.value; setExtra({ ratio }); if (ratio) { const w = Math.min(cur.w, cur.h * ratio); setCropping({ ...cur, w: Math.round(w), h: Math.round(w / ratio) }); } }}><option value={0}>{t('Libre', 'Free')}</option><option value={1}>1:1</option><option value={16 / 9}>16:9</option><option value={4 / 3}>4:3</option><option value={4 / 5}>4:5</option><option value={9 / 16}>9:16</option></select></label>
        <p className="note">{t('Arrastra hacia afuera para agrandar el lienzo.', 'Drag outwards to enlarge the canvas.')}</p>
        <div className="line"><Btn kind="primary" onClick={() => applyCrop(cur)}>{t('Recortar', 'Crop')}</Btn><Btn onClick={() => setTool('select')}>{t('Cancelar', 'Cancel')}</Btn></div></>}
    </Panel>
    <footer className="status"><span>{doc.w} × {doc.h} px</span>{busy && <span className="busy" role="status">{busy}</span>}<span className="grow" /><Btn icon={ZoomOut} kind="ghost" title={t('Alejar', 'Zoom out')} onClick={() => zoomTo(zoom * 0.8)} /><button type="button" className="zoom" title={t('Ajustar a la ventana', 'Fit to window')} onClick={fitView}>{Math.round(zoom * 100)}%</button><Btn icon={ZoomIn} kind="ghost" title={t('Acercar', 'Zoom in')} onClick={() => zoomTo(zoom * 1.25)} /></footer>
    {dialog === 'resize' && <Resize w={doc.w} h={doc.h} close={() => setDialog(null)} apply={(w, h) => { const kx = w / doc.w, ky = h / doc.h, k = Math.sqrt(kx * ky); pixels(b => px.resized(b, w, h), o => ({ ...o, x: o.x * kx, y: o.y * ky, w: o.w * kx, h: o.h * ky, pts: o.type === 'pen' || o.type === 'highlight' ? o.pts : o.pts?.map(p => ({ x: p.x * kx, y: p.y * ky })), style: { ...o.style, width: o.style.width * k, size: o.style.size && o.style.size * k } })); setDialog(null); requestAnimationFrame(fitView); }} />}
    {dialog === 'adjust' && <Adjust pixels={base()} close={() => setDialog(null)} apply={f => { pixels(b => px.adjusted(b, f)); setDialog(null); }} />}
    {dialog === 'redact' && <Redact read={read} close={() => setDialog(null)} apply={(rects, mode) => { change(d => ({ ...d, objects: [...d.objects, ...rects.map((r): Obj => ({ id: uid(), type: 'blur', mode, strength: 12, x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6, style: { ...st.blur, fill: '#1c2024' } }))] })); setDialog(null); }} />}
    {dialog === 'text' && <TextResult read={read} close={() => setDialog(null)} />}
    <Strip current={item.id} open={open} />
  </div>;
}
function TextBox({ o, zoom, set, end }: { o: Obj; zoom: number; set: (s: string) => void; end: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null), s = o.style, size = s.size ?? 24, pad = o.type === 'callout' ? size * PAD : 0;
  useEffect(() => { const e = ref.current!; e.focus(); e.select(); }, []);
  const h = textHeight(o), top = o.type === 'callout' ? (o.h - h) / 2 : 0;
  return <textarea ref={ref} className={`textbox ${o.type}`} aria-label={t('Texto', 'Text')} value={o.text ?? ''} onChange={e => set(e.target.value)} onBlur={end} onPointerDown={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.currentTarget.blur(); }}
    style={{ left: o.x * zoom, top: o.y * zoom, width: o.w * zoom, height: Math.max(o.h, h) * zoom, padding: `${(pad + top) * zoom}px ${pad * zoom}px`, font: `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 500} ${size * zoom}px/${LEADING} ${s.font ? `"${s.font}", ` : ''}${FONT}`, textAlign: s.align ?? (o.type === 'callout' ? 'center' : 'left'), color: s.color ?? (o.type === 'callout' ? undefined : s.stroke), background: o.type === 'callout' ? s.fill : s.fill || undefined, borderRadius: o.type === 'callout' ? (s.radius ?? 12) * zoom : 0, transform: o.rot ? `rotate(${o.rot}rad)` : undefined }} />;
}
