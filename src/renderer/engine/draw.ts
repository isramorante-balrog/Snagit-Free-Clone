import type { Doc, Edge, Obj, Point, Rect, Style } from '../../shared/types';
import { canvas, context, type Assets } from './assets';

type Ctx = CanvasRenderingContext2D;
export const FONT = '"Hanken Grotesk Variable", "Segoe UI", system-ui, sans-serif';
export const LINES = new Set<Obj['type']>(['arrow', 'line']);
export const norm = (o: Rect): Rect => ({ x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) });
const fontOf = (s: Style) => `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 500} ${s.size ?? 24}px ${s.font ? `"${s.font}", ` : ''}${FONT}`;
export const textOn = (hex: string) => {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 165 ? '#1c2024' : '#ffffff';
};

const probe = context(canvas(1, 1));
export function wrap(text: string, s: Style, width: number): string[] {
  probe.font = fontOf(s);
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (line && probe.measureText((line + word).trimEnd()).width > width) { out.push(line.trimEnd()); line = ''; }
      // A word wider than the box breaks between letters.
      if (probe.measureText(word.trimEnd()).width > width) for (const ch of word) { if (line && probe.measureText(line + ch).width > width) { out.push(line); line = ''; } line += ch; }
      else line += word;
    }
    out.push(line.trimEnd());
  }
  return out;
}
export const LEADING = 1.25;
export const PAD = 0.5;
export const textHeight = (o: Obj) => { const size = o.style.size ?? 24, pad = o.type === 'callout' ? size * PAD : 0; return Math.ceil(wrap(o.text || ' ', o.style, Math.max(8, o.w - pad * 2)).length * size * LEADING + pad * 2); };
export function textWidth(text: string, s: Style) { probe.font = fontOf(s); return Math.ceil(Math.max(...text.split('\n').map(l => probe.measureText(l).width)) + 2); }

function drawText(c: Ctx, o: Obj, pad: number, color: string) {
  const s = o.style, size = s.size ?? 24, align = s.align ?? (o.type === 'callout' ? 'center' : 'left');
  const lines = wrap(o.text ?? '', s, Math.max(8, o.w - pad * 2));
  c.font = fontOf(s); c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
  const x = align === 'left' ? o.x + pad : align === 'right' ? o.x + o.w - pad : o.x + o.w / 2;
  let y = o.y + (o.h - lines.length * size * LEADING) / 2 + size * 0.98;
  for (const l of lines) { c.fillText(l, x, y); y += size * LEADING; }
}

/** Points of a line: start, control and end. The control is stored as an offset from the middle. */
export const lineOf = (o: Obj) => {
  const a = { x: o.x, y: o.y }, b = { x: o.x + o.w, y: o.y + o.h }, d = o.pts?.[0] ?? { x: 0, y: 0 };
  const mid = { x: (a.x + b.x) / 2 + d.x, y: (a.y + b.y) / 2 + d.y };
  return { a, b, mid, ctrl: { x: 2 * mid.x - (a.x + b.x) / 2, y: 2 * mid.y - (a.y + b.y) / 2 } };
};
export const onCurve = (o: Obj, t: number): Point => { const { a, b, ctrl } = lineOf(o), u = 1 - t; return { x: u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x, y: u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y }; };
function drawLine(c: Ctx, o: Obj) {
  const s = o.style, { a, b, ctrl } = lineOf(o), head = o.type === 'line' ? s.head ?? 'none' : s.head ?? 'end', size = s.width * 2.4 + 7;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1) return;
  const cap = (tip: Point, from: Point) => {
    const ang = Math.atan2(tip.y - from.y, tip.x - from.x), k = Math.min(size, len * 0.6);
    return { path: () => { c.beginPath(); c.moveTo(tip.x, tip.y); c.lineTo(tip.x - k * Math.cos(ang - 0.48), tip.y - k * Math.sin(ang - 0.48)); c.lineTo(tip.x - k * 0.72 * Math.cos(ang), tip.y - k * 0.72 * Math.sin(ang)); c.lineTo(tip.x - k * Math.cos(ang + 0.48), tip.y - k * Math.sin(ang + 0.48)); c.closePath(); }, back: { x: tip.x - k * 0.6 * Math.cos(ang), y: tip.y - k * 0.6 * Math.sin(ang) } };
  };
  const end = head === 'end' || head === 'both' ? cap(b, ctrl) : null, start = head === 'both' ? cap(a, ctrl) : null;
  const from = start?.back ?? a, to = end?.back ?? b;
  c.strokeStyle = s.stroke; c.fillStyle = s.stroke; c.lineWidth = s.width; c.lineCap = s.dash ? 'butt' : 'round'; c.lineJoin = 'round';
  c.setLineDash(s.dash ? [s.width * 2.5, s.width * 1.6] : []);
  c.beginPath(); c.moveTo(from.x, from.y); c.quadraticCurveTo(ctrl.x, ctrl.y, to.x, to.y); c.stroke();
  c.setLineDash([]);
  for (const h of [end, start]) if (h) { h.path(); c.fill(); }
  if (head === 'dot') for (const p of [a, b]) { c.beginPath(); c.arc(p.x, p.y, s.width * 1.5 + 2, 0, 7); c.fill(); }
}

const poly = (n: number, inner = 1, turn = -Math.PI / 2) => (r: Rect) => {
  const p = new Path2D(), m = inner < 1 ? n * 2 : n;
  for (let i = 0; i < m; i++) { const a = turn + i * 2 * Math.PI / m, k = inner < 1 && i % 2 ? inner : 1; p.lineTo(r.x + r.w / 2 + Math.cos(a) * k * r.w / 2, r.y + r.h / 2 + Math.sin(a) * k * r.h / 2); }
  p.closePath();
  return p;
};
const pts = (list: number[][]) => (r: Rect) => { const p = new Path2D(); for (const [x, y] of list) p.lineTo(r.x + x * r.w, r.y + y * r.h); p.closePath(); return p; };
export const SHAPES: Record<string, (r: Rect) => Path2D> = {
  triangle: pts([[0.5, 0], [1, 1], [0, 1]]), diamond: pts([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]), hexagon: poly(6, 1, 0), star: poly(5, 0.42), burst: poly(12, 0.78),
  chevron: pts([[0, 0], [0.7, 0], [1, 0.5], [0.7, 1], [0, 1], [0.3, 0.5]]), bigarrow: pts([[0, 0.28], [0.58, 0.28], [0.58, 0], [1, 0.5], [0.58, 1], [0.58, 0.72], [0, 0.72]]),
  bracket: r => { const p = new Path2D(), k = Math.min(r.w, 14); p.moveTo(r.x + k, r.y); p.lineTo(r.x, r.y); p.lineTo(r.x, r.y + r.h); p.lineTo(r.x + k, r.y + r.h); p.moveTo(r.x + r.w - k, r.y); p.lineTo(r.x + r.w, r.y); p.lineTo(r.x + r.w, r.y + r.h); p.lineTo(r.x + r.w - k, r.y + r.h); return p; },
};
/** Drawn on a 24 by 24 grid; `d` is a white mark over a coloured badge. */
export const STAMPS: Record<string, { color: string; badge: 'circle' | 'square' | 'triangle' | 'none'; d: string; fill?: boolean }> = {
  check: { color: '#1f9d61', badge: 'circle', d: 'M7 12.5 L10.6 16 L17.2 8.6' },
  cross: { color: '#d6332a', badge: 'circle', d: 'M8.2 8.2 L15.8 15.8 M15.8 8.2 L8.2 15.8' },
  warn: { color: '#e39a00', badge: 'triangle', d: 'M12 9.4 L12 14.4 M12 17.6 L12 17.7' },
  question: { color: '#1b76d2', badge: 'circle', d: 'M9.2 9.6 C9.2 5.8 15 6 15 9.6 C15 12 12 11.8 12 14 M12 17.2 L12 17.3' },
  info: { color: '#1b76d2', badge: 'square', d: 'M12 11 L12 17 M12 7.4 L12 7.5' },
  plus: { color: '#1f9d61', badge: 'square', d: 'M12 7 L12 17 M7 12 L17 12' },
  minus: { color: '#d6332a', badge: 'square', d: 'M7 12 L17 12' },
  star: { color: '#f2a007', badge: 'none', fill: true, d: 'M12 2 L15 8.7 L22 9.4 L16.8 14.2 L18.3 21.4 L12 17.7 L5.7 21.4 L7.2 14.2 L2 9.4 L9 8.7 Z' },
  heart: { color: '#d6336c', badge: 'none', fill: true, d: 'M12 21 C2 14 1.5 9 3.4 6.2 C5.6 3 10 3.4 12 7 C14 3.4 18.4 3 20.6 6.2 C22.5 9 22 14 12 21 Z' },
  bolt: { color: '#7a4fd0', badge: 'none', fill: true, d: 'M13.5 1.5 L4 13.6 L11 13.6 L9.6 22.5 L20 9.6 L12.6 9.6 Z' },
  pin: { color: '#d6332a', badge: 'none', fill: true, d: 'M12 1.5 C7 1.5 3.8 5 3.8 9.4 C3.8 14.8 12 22.5 12 22.5 C12 22.5 20.2 14.8 20.2 9.4 C20.2 5 17 1.5 12 1.5 Z M12 6.4 A3.1 3.1 0 1 0 12 12.6 A3.1 3.1 0 1 0 12 6.4 Z' },
  target: { color: '#d6332a', badge: 'none', d: 'M12 2.6 A9.4 9.4 0 1 0 12.01 2.6 M12 8 A4 4 0 1 0 12.01 8 M12 0.8 L12 5.6 M12 18.4 L12 23.2 M0.8 12 L5.6 12 M18.4 12 L23.2 12' },
};
export const WORDS: Record<string, { es: string; en: string; color: string }> = {
  approved: { es: 'APROBADO', en: 'APPROVED', color: '#1f9d61' }, rejected: { es: 'RECHAZADO', en: 'REJECTED', color: '#d6332a' }, draft: { es: 'BORRADOR', en: 'DRAFT', color: '#5b6670' }, secret: { es: 'CONFIDENCIAL', en: 'CONFIDENTIAL', color: '#d6332a' },
};
export const EMOJI = ['👍', '👎', '😀', '😂', '😮', '😡', '💀', '🔥', '💪', '🎯', '💡', '👀', '🎉', '🚀', '🐛', '🔒'];
export function drawStamp(c: Ctx, kind: string, r: Rect, text?: string) {
  const st = STAMPS[kind], word = WORDS[kind];
  c.save();
  if (st) {
    c.translate(r.x, r.y); c.scale(r.w / 24, r.h / 24);
    c.fillStyle = st.color; c.strokeStyle = st.badge === 'none' ? st.color : '#fff'; c.lineCap = c.lineJoin = 'round';
    if (st.badge === 'circle') { c.beginPath(); c.arc(12, 12, 11, 0, 7); c.fill(); }
    if (st.badge === 'square') { c.beginPath(); c.roundRect(1.5, 1.5, 21, 21, 5); c.fill(); }
    if (st.badge === 'triangle') { c.beginPath(); c.moveTo(12, 3); c.lineTo(22, 20.6); c.lineTo(2, 20.6); c.closePath(); c.fill(); c.lineWidth = 2.4; c.save(); c.strokeStyle = st.color; c.stroke(); c.restore(); }
    const p = new Path2D(st.d);
    if (st.fill) c.fill(p, 'evenodd'); else { c.lineWidth = 2.4; c.stroke(p); }
  } else if (word) {
    c.strokeStyle = c.fillStyle = word.color;
    c.lineWidth = r.h * 0.07; c.beginPath(); c.roundRect(r.x + c.lineWidth, r.y + c.lineWidth, r.w - c.lineWidth * 2, r.h - c.lineWidth * 2, r.h * 0.16); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${r.h * 0.5}px ${FONT}`;
    c.fillText(text || word.es, r.x + r.w / 2, r.y + r.h * 0.53, r.w * 0.86);
  } else { c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${Math.min(r.w, r.h) * 0.82}px ${FONT}`; c.fillText(kind, r.x + r.w / 2, r.y + r.h * 0.54); }
  c.restore();
}

function callout(o: Obj): Path2D {
  const p = new Path2D(), r = Math.min(o.style.radius ?? 12, o.w / 2, o.h / 2), tail = o.pts?.[0];
  if (!tail) { p.roundRect(o.x, o.y, o.w, o.h, r); return p; }
  const tx = o.x + tail.x, ty = o.y + tail.y, cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  const inside = tail.x > 0 && tail.y > 0 && tail.x < o.w && tail.y < o.h;
  const side = Math.abs(tx - cx) / o.w > Math.abs(ty - cy) / o.h ? (tx > cx ? 'r' : 'l') : (ty > cy ? 'b' : 't');
  const base = Math.min(26, (side === 'l' || side === 'r' ? o.h : o.w) * 0.34), at = (lo: number, len: number, v: number) => Math.max(lo + r, Math.min(lo + len - r - base, v - base / 2));
  const L = o.x, R = o.x + o.w, T = o.y, B = o.y + o.h;
  const bx = at(o.x, o.w, cx + (tx - cx) * 0.4), by = at(o.y, o.h, cy + (ty - cy) * 0.4), hit = (s: string) => side === s && !inside;
  p.moveTo(L + r, T);
  if (hit('t')) { p.lineTo(bx, T); p.lineTo(tx, ty); p.lineTo(bx + base, T); }
  p.arcTo(R, T, R, B, r);
  if (hit('r')) { p.lineTo(R, by); p.lineTo(tx, ty); p.lineTo(R, by + base); }
  p.arcTo(R, B, L, B, r);
  if (hit('b')) { p.lineTo(bx + base, B); p.lineTo(tx, ty); p.lineTo(bx, B); }
  p.arcTo(L, B, L, T, r);
  if (hit('l')) { p.lineTo(L, by + base); p.lineTo(tx, ty); p.lineTo(L, by); }
  p.arcTo(L, T, R, T, r);
  p.closePath();
  return p;
}
const paint = (c: Ctx, p: Path2D, s: Style) => {
  if (s.fill) { c.fillStyle = s.fill; c.fill(p); }
  if (s.stroke && s.width) { c.shadowColor = s.fill ? 'transparent' : c.shadowColor; c.strokeStyle = s.stroke; c.lineWidth = s.width; c.lineJoin = 'round'; c.setLineDash(s.dash ? [s.width * 2.5, s.width * 1.6] : []); c.stroke(p); c.setLineDash([]); }
};
function obscure(c: Ctx, o: Obj) {
  const r = norm(o), x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)), w = Math.min(c.canvas.width, Math.ceil(r.x + r.w)) - x, h = Math.min(c.canvas.height, Math.ceil(r.y + r.h)) - y;
  if (w < 1 || h < 1) return;
  if (o.mode === 'solid') { c.fillStyle = o.style.fill || '#1c2024'; c.fillRect(x, y, w, h); return; }
  const k = Math.max(2, o.strength ?? 12), small = canvas(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))), q = context(small);
  q.imageSmoothingQuality = 'high'; q.drawImage(c.canvas, x, y, w, h, 0, 0, small.width, small.height);
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  if (o.mode === 'pixel') { c.imageSmoothingEnabled = false; c.drawImage(small, x, y, w, h); }
  else {
    // The reduced copy is stretched past the edges first, so that the blur does not turn transparent there.
    const pad = k * 2, soft = canvas(w + pad * 2, h + pad * 2), s = context(soft);
    s.drawImage(small, 0, 0, w + pad * 2, h + pad * 2); s.drawImage(small, pad, pad, w, h);
    c.filter = `blur(${k * 0.7}px)`; c.drawImage(soft, x - pad, y - pad);
  }
  c.restore();
}
function magnify(c: Ctx, o: Obj) {
  const r = norm(o), z = o.zoom ?? 2, src = o.pts?.[0] ?? { x: r.w / 2, y: r.h / 2 }, w = r.w / z, h = r.h / z, copy = canvas(r.w, r.h);
  const q = context(copy);
  q.imageSmoothingQuality = 'high'; q.drawImage(c.canvas, r.x + src.x - w / 2, r.y + src.y - h / 2, w, h, 0, 0, r.w, r.h);
  const p = new Path2D(), round = o.kind !== 'rect';
  if (round) p.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, 7); else p.roundRect(r.x, r.y, r.w, r.h, 10);
  c.save(); c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 18; c.shadowOffsetY = 5; c.fill(p); c.restore();
  c.save(); c.clip(p); c.drawImage(copy, r.x, r.y); c.restore();
  c.strokeStyle = o.style.stroke; c.lineWidth = o.style.width; c.stroke(p);
}
function spotlight(c: Ctx, w: number, h: number, list: Obj[]) {
  const p = new Path2D(); p.rect(0, 0, w, h);
  const holes = canvas(w, h), q = context(holes), s = list[0];
  if (s.mode === 'blur') { q.filter = `blur(${s.strength ?? 6}px)`; q.drawImage(c.canvas, 0, 0); q.filter = 'none'; }
  q.fillStyle = `rgba(12,15,18,${s.style.opacity})`; q.fill(p);
  q.globalCompositeOperation = 'destination-out'; q.fillStyle = '#000';
  for (const o of list) { const r = norm(o); q.beginPath(); if (o.kind === 'ellipse') q.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, 7); else q.roundRect(r.x, r.y, r.w, r.h, 10); q.fill(); }
  c.drawImage(holes, 0, 0);
}
export function penPath(o: Obj) {
  const p = new Path2D(), l = o.pts ?? [];
  if (!l.length) return p;
  p.moveTo(o.x + l[0].x * o.w, o.y + l[0].y * o.h);
  for (let i = 1; i < l.length - 1; i++) p.quadraticCurveTo(o.x + l[i].x * o.w, o.y + l[i].y * o.h, o.x + (l[i].x + l[i + 1].x) / 2 * o.w, o.y + (l[i].y + l[i + 1].y) / 2 * o.h);
  const e = l[l.length - 1];
  p.lineTo(o.x + e.x * o.w + (l.length === 1 ? 0.1 : 0), o.y + e.y * o.h);
  return p;
}
export function drawObj(c: Ctx, o: Obj, assets: Assets) {
  const s = o.style, r = norm(o);
  c.save();
  if (o.type !== 'blur') c.globalAlpha = s.opacity;
  if (s.shadow) { c.shadowColor = 'rgba(0,0,0,.42)'; c.shadowBlur = 9; c.shadowOffsetY = 3; c.shadowOffsetX = 1; }
  if (o.rot && !LINES.has(o.type)) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; c.translate(cx, cy); c.rotate(o.rot); c.translate(-cx, -cy); }
  switch (o.type) {
    case 'arrow': case 'line': drawLine(c, o); break;
    case 'rect': { const p = new Path2D(); p.roundRect(r.x, r.y, r.w, r.h, Math.min(s.radius ?? 0, r.w / 2, r.h / 2)); paint(c, p, s); break; }
    case 'ellipse': { const p = new Path2D(); p.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, 7); paint(c, p, s); break; }
    case 'shape': paint(c, (SHAPES[o.kind ?? ''] ?? SHAPES.diamond)(r), o.kind === 'bracket' ? { ...s, fill: '' } : s); break;
    case 'pen': c.strokeStyle = s.stroke; c.lineWidth = s.width; c.lineCap = c.lineJoin = 'round'; c.stroke(penPath(o)); break;
    case 'highlight':
      c.globalCompositeOperation = 'multiply';
      if (o.pts) { c.strokeStyle = s.stroke; c.lineWidth = s.width; c.lineCap = 'butt'; c.lineJoin = 'round'; c.stroke(penPath(o)); } else { c.fillStyle = s.stroke; c.fillRect(r.x, r.y, r.w, r.h); }
      break;
    case 'text': if (s.fill) { c.fillStyle = s.fill; c.fillRect(o.x, o.y, o.w, o.h); } drawText(c, o, 0, s.color ?? s.stroke); break;
    case 'callout': paint(c, callout(o), s); c.shadowColor = 'transparent'; drawText(c, o, (s.size ?? 24) * PAD, s.color ?? textOn(s.fill || '#ffffff')); break;
    case 'step': {
      const k = Math.min(r.w, r.h), cx = r.x + r.w / 2, cy = r.y + r.h / 2, label = o.text || String(o.n ?? 1), p = new Path2D();
      if (o.kind === 'square') p.roundRect(cx - k / 2, cy - k / 2, k, k, k * 0.2); else p.arc(cx, cy, k / 2, 0, 7);
      paint(c, p, { ...s, fill: s.fill || s.stroke }); c.shadowColor = 'transparent';
      c.fillStyle = s.color ?? textOn(s.fill || s.stroke); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      const f = k * (label.length > 2 ? 0.4 : 0.56); c.font = `700 ${f}px ${FONT}`; c.fillText(label, cx, cy + f * 0.355);
      break;
    }
    case 'stamp': drawStamp(c, o.kind ?? 'check', r, o.text); break;
    case 'blur': obscure(c, o); break;
    case 'magnify': magnify(c, o); break;
    case 'image': { const img = assets.get(o.asset); if (img) { c.imageSmoothingQuality = 'high'; c.drawImage(img, r.x, r.y, r.w, r.h); } break; }
    case 'spotlight': break;
  }
  c.restore();
}
/** Pixels and objects, without the outer effects. */
export function renderFlat(target: HTMLCanvasElement, doc: Doc, assets: Assets, skip?: string) {
  if (target.width !== doc.w || target.height !== doc.h) { target.width = doc.w; target.height = doc.h; }
  const c = context(target);
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, doc.w, doc.h);
  if (doc.bg) { c.fillStyle = doc.bg; c.fillRect(0, 0, doc.w, doc.h); }
  const base = assets.get(doc.base);
  if (base) c.drawImage(base, 0, 0);
  const lights = doc.objects.filter(o => o.type === 'spotlight');
  let lit = false;
  for (const o of doc.objects) {
    if (o.id === skip) continue;
    if (o.type === 'spotlight') { if (!lit) spotlight(c, doc.w, doc.h, lights); lit = true; continue; }
    drawObj(c, o, assets);
  }
}

const noise = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
function outline(w: number, h: number, e: Doc['fx']['edges'], radius: number): Path2D {
  const p = new Path2D(), depth = Math.max(8, Math.min(26, Math.min(w, h) * 0.035));
  if (Object.values(e).every(v => v === 'none' || v === 'fade')) { p.roundRect(0, 0, w, h, Math.min(radius, w / 2, h / 2)); return p; }
  const side = (kind: Edge, len: number, seed: number, put: (along: number, inset: number) => void) => {
    if (kind === 'none' || kind === 'fade') { put(0, 0); return; }
    const step = kind === 'torn' ? 9 : kind === 'saw' ? depth : 3, n = Math.max(2, Math.round(len / step));
    for (let i = 0; i < n; i++) {
      const at = i * len / n;
      put(at, kind === 'torn' ? depth * (0.15 + 0.5 * noise(Math.floor(i / 4) + seed) + 0.35 * noise(i + seed * 3)) : kind === 'saw' ? (i % 2 ? depth * 0.7 : 0) : depth * 0.35 * (1 + Math.sin(at / depth * 1.7)));
    }
  };
  side(e.t, w, 11, (a, i) => p.lineTo(a, i)); side(e.r, h, 23, (a, i) => p.lineTo(w - i, a)); side(e.b, w, 37, (a, i) => p.lineTo(w - a, h - i)); side(e.l, h, 51, (a, i) => p.lineTo(i, h - a));
  p.closePath();
  return p;
}
/** The finished picture: this is what gets copied, shared and exported. */
export function renderFinal(doc: Doc, assets: Assets, scale = 1): HTMLCanvasElement {
  const flat = canvas(doc.w, doc.h), fx = doc.fx;
  renderFlat(flat, doc, assets);
  const plain = !fx.border && !fx.radius && !fx.shadow && !fx.padding && Object.values(fx.edges).every(v => v === 'none');
  let out = flat;
  if (!plain) {
    for (const [k, v] of Object.entries(fx.edges)) if (v === 'fade') {
      const c = context(flat), d = Math.min(80, Math.min(doc.w, doc.h) * 0.15), g = k === 't' ? c.createLinearGradient(0, 0, 0, d) : k === 'b' ? c.createLinearGradient(0, doc.h, 0, doc.h - d) : k === 'l' ? c.createLinearGradient(0, 0, d, 0) : c.createLinearGradient(doc.w, 0, doc.w - d, 0);
      g.addColorStop(0, '#000'); g.addColorStop(1, 'transparent');
      c.save(); c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(0, 0, doc.w, doc.h); c.restore();
    }
    const m = fx.padding + (fx.shadow ? Math.ceil(fx.shadow * 1.6) : 0) + Math.ceil(fx.border / 2);
    out = canvas(doc.w + m * 2, doc.h + m * 2);
    const c = context(out), p = outline(doc.w, doc.h, fx.edges, fx.radius);
    if (fx.background) {
      const [a, b] = fx.background.split(',');
      if (b) { const g = c.createLinearGradient(0, 0, out.width, out.height); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; } else c.fillStyle = a;
      c.fillRect(0, 0, out.width, out.height);
    }
    c.translate(m, m);
    const cut = canvas(doc.w, doc.h), q = context(cut);
    q.clip(p); q.drawImage(flat, 0, 0);
    c.save();
    if (fx.shadow) { c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = fx.shadow; c.shadowOffsetY = fx.shadow * 0.35; }
    c.drawImage(cut, 0, 0); c.restore();
    if (fx.border) { c.strokeStyle = fx.borderColor; c.lineWidth = fx.border; c.lineJoin = 'round'; c.stroke(p); }
  }
  if (scale === 1) return out;
  const small = canvas(out.width * scale, out.height * scale), c = context(small);
  c.imageSmoothingQuality = 'high'; c.drawImage(out, 0, 0, small.width, small.height);
  return small;
}

/** Bounds of an object with its rotation, for selection and alignment. */
export function hit(o: Obj, p: Point, slack: number): boolean {
  if (LINES.has(o.type)) { for (let t = 0; t <= 1; t += 0.04) { const q = onCurve(o, t); if (Math.hypot(q.x - p.x, q.y - p.y) < slack + o.style.width / 2 + 3) return true; } return false; }
  const r = norm(o), q = o.rot ? local(o, p) : p;
  if (q.x < r.x - slack || q.y < r.y - slack || q.x > r.x + r.w + slack || q.y > r.y + r.h + slack) return false;
  if (o.type === 'pen' || (o.type === 'highlight' && o.pts)) return (o.pts ?? []).some(k => Math.hypot(o.x + k.x * o.w - q.x, o.y + k.y * o.h - q.y) < slack + o.style.width / 2 + 5);
  // Empty frames are picked by their border, so that what is inside stays reachable.
  if ((o.type === 'rect' || o.type === 'ellipse' || o.type === 'shape') && !o.style.fill || o.type === 'spotlight') { const m = slack + o.style.width + 4; return q.x < r.x + m || q.y < r.y + m || q.x > r.x + r.w - m || q.y > r.y + r.h - m; }
  return true;
}
export const turn = (p: Point, c: Point, a: number): Point => { const s = Math.sin(a), k = Math.cos(a), x = p.x - c.x, y = p.y - c.y; return { x: c.x + x * k - y * s, y: c.y + x * s + y * k }; };
export const center = (o: Rect): Point => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
export const local = (o: Obj, p: Point) => turn(p, center(o), -(o.rot ?? 0));
