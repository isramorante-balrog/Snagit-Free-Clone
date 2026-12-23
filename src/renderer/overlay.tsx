import './tokens.css';
import './overlay.css';
import { t, setLang } from '../shared/i18n';
import type { OverlayInit, OverlayResult, Point, Rect } from '../shared/types';
import { call } from './bridge';
import { bytes, canvas, context, toBlob } from './engine/assets';
import { detect } from './engine/pixels';

// No framework here: this window has to appear at once and follow the pointer without delay.
const root = document.getElementById('root')!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent: HTMLElement = root) => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
void (async () => {
  const init = await call<OverlayInit | null>('overlay:init');
  if (!init) return;
  setLang(init.lang);
  const { w: W, h: H, mode } = init, view = { w: innerWidth, h: innerHeight };
  const shot = canvas(W, H), sc = context(shot, true);
  {
    const src = new Uint8Array(init.pixels), img = sc.createImageData(W, H), a = new Uint32Array(src.buffer, src.byteOffset, W * H), b = new Uint32Array(img.data.buffer);
    for (let i = 0; i < a.length; i++) { const v = a[i]; b[i] = 0xff000000 | (v & 0xff) << 16 | v & 0xff00 | v >>> 16 & 0xff; }
    sc.putImageData(img, 0, 0);
  }
  shot.className = 'shot'; root.append(shot);
  const top = el('canvas', 'top'); const dpr = devicePixelRatio;
  const g = context(top);
  const fit = () => { view.w = innerWidth; view.h = innerHeight; top.width = Math.round(view.w * dpr); top.height = Math.round(view.h * dpr); };
  fit();
  const k = () => W / view.w; // From window units to pixels of the picture.
  const px = (r: Rect): Rect => { const s = k(), x = Math.round(Math.max(0, r.x) * s), y = Math.round(Math.max(0, r.y) * s); return { x, y, w: Math.max(1, Math.min(W, Math.round((r.x + r.w) * s)) - x), h: Math.max(1, Math.min(H, Math.round((r.y + r.h) * s)) - y) }; };
  const clip = (r: Rect): Rect => { const x = Math.max(0, r.x), y = Math.max(0, r.y); return { x, y, w: Math.min(view.w, r.x + r.w) - x, h: Math.min(view.h, r.y + r.h) - y }; };

  let at: Point = { x: -1, y: -1 }, from: Point | null = null, sel: Rect | null = null, done = false, picked: { title: string; app: string } | null = null;
  let grab: string | null = null, start: { p: Point; r: Rect } | null = null, element: Rect | null = null, ctrl = false;
  const many: Rect[] = [], path: Point[] = [];
  const adjustable = mode === 'video' || mode === 'scroll' || mode === 'panoramic' || mode === 'timelapse';
  const windowsOnly = mode === 'window', regionOnly = mode === 'region' || mode === 'freehand' || mode === 'multi';
  const loupe = el('div', 'loupe'), lens = el('canvas', '', loupe), info = el('div', 'info', loupe); lens.width = lens.height = 121;
  const size = el('div', 'size'), tip = el('div', 'tip'), bar = el('div', 'bar');
  size.hidden = loupe.hidden = bar.hidden = true;
  const HINT: Partial<Record<typeof mode, string>> = {
    all: t('Arrastra una región, haz clic en una ventana o pulsa Enter para toda la pantalla', 'Drag a region, click a window or press Enter for the whole screen'),
    region: t('Arrastra la región que quieres capturar', 'Drag the region you want to capture'), window: t('Haz clic en la ventana', 'Click the window'),
    multi: t('Arrastra varias regiones y pulsa Enter', 'Drag several regions and press Enter'), freehand: t('Dibuja el contorno', 'Draw the outline'),
    text: t('Arrastra sobre el texto que quieres copiar', 'Drag over the text you want to copy'), color: t('Haz clic para copiar el color', 'Click to copy the colour'),
    scroll: t('Elige la zona que se desplaza', 'Choose the area that scrolls'), panoramic: t('Elige la zona que vas a desplazar', 'Choose the area you will scroll'), video: t('Elige qué grabar: región, ventana o Enter para toda la pantalla', 'Choose what to record: region, window or Enter for the whole screen'),
    timelapse: t('Elige la región que se va a repetir', 'Choose the region to repeat'),
  };
  tip.innerHTML = `<span></span><kbd>Ctrl</kbd><i>${t('elemento', 'element')}</i><kbd>Esc</kbd><i>${t('salir', 'exit')}</i>`;
  tip.querySelector('span')!.textContent = HINT[mode] ?? HINT.region!;
  if (mode === 'color') { tip.children[1].remove(); tip.children[1].remove(); }

  const send = async (r: OverlayResult | null) => { if (done) return; done = true; root.classList.add('done'); await call('overlay:done', r); };
  const picture = async (draw: (c: CanvasRenderingContext2D) => void, w: number, h: number) => { const c = canvas(w, h); draw(context(c)); return bytes(await toBlob(c)); };
  const accept = async (r: Rect) => {
    const q = px(clip(r));
    if (adjustable) { await send({ action: mode, rect: q, ...picked }); return; }
    const png = await picture(c => c.drawImage(shot, -q.x, -q.y), q.w, q.h);
    await send({ action: mode === 'text' ? 'text' : 'image', rect: q, png, w: q.w, h: q.h, ...picked });
  };
  const acceptMany = async () => {
    if (!many.length) return;
    const rs = many.map(r => px(clip(r))), x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)), w = Math.max(...rs.map(r => r.x + r.w)) - x, h = Math.max(...rs.map(r => r.y + r.h)) - y;
    const png = await picture(c => { for (const r of rs) c.drawImage(shot, r.x, r.y, r.w, r.h, r.x - x, r.y - y, r.w, r.h); }, w, h);
    await send({ action: 'image', rect: { x, y, w, h }, png, w, h });
  };
  const acceptPath = async () => {
    const s = k(), x = Math.min(...path.map(p => p.x)) * s, y = Math.min(...path.map(p => p.y)) * s, w = Math.max(...path.map(p => p.x)) * s - x, h = Math.max(...path.map(p => p.y)) * s - y;
    if (w < 4 || h < 4) { path.length = 0; paint(); return; }
    const q = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    const png = await picture(c => { c.beginPath(); path.forEach(p => c.lineTo(p.x * s - q.x, p.y * s - q.y)); c.closePath(); c.clip(); c.drawImage(shot, -q.x, -q.y); }, q.w, q.h);
    await send({ action: 'image', rect: q, png, w: q.w, h: q.h });
  };
  const full = (): Rect => ({ x: 0, y: 0, w: view.w, h: view.h });
  const hovered = () => {
    if (ctrl && element) return { r: element, w: null };
    if (regionOnly || mode === 'color' || mode === 'text' || init.size) return null;
    const w = init.windows.find(v => at.x >= v.x && at.y >= v.y && at.x < v.x + v.w && at.y < v.y + v.h);
    return w ? { r: clip(w), w } : { r: full(), w: null };
  };
  const fixed = (): Rect | null => {
    if (!init.size) return null;
    const w = Math.min(init.size.w / k(), view.w), h = Math.min(init.size.h / k(), view.h);
    return { x: Math.max(0, Math.min(view.w - w, at.x - w / 2)), y: Math.max(0, Math.min(view.h - h, at.y - h / 2)), w, h };
  };
  const HANDLES: [string, number, number][] = [['nw', 0, 0], ['n', .5, 0], ['ne', 1, 0], ['e', 1, .5], ['se', 1, 1], ['s', .5, 1], ['sw', 0, 1], ['w', 0, .5]];
  const handleAt = (p: Point) => sel && !from ? HANDLES.find(([, x, y]) => Math.abs(sel!.x + sel!.w * x - p.x) < 9 && Math.abs(sel!.y + sel!.h * y - p.y) < 9)?.[0] ?? (p.x > sel.x && p.y > sel.y && p.x < sel.x + sel.w && p.y < sel.y + sel.h ? 'move' : null) : null;

  function paint() {
    if (done) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, view.w, view.h);
    const h = sel || from ? null : hovered(), f = !sel && !from ? fixed() : null, live = sel ?? f ?? h?.r ?? null;
    if (mode !== 'color') { g.fillStyle = 'rgba(10,14,17,.46)'; g.fillRect(0, 0, view.w, view.h); }
    const show = (r: Rect, strong: boolean) => { g.clearRect(r.x, r.y, r.w, r.h); g.lineWidth = strong ? 2 : 1.5; g.strokeStyle = '#fff'; g.strokeRect(r.x, r.y, r.w, r.h); g.strokeStyle = '#ff6a48'; g.setLineDash(strong ? [] : [7, 5]); g.strokeRect(r.x, r.y, r.w, r.h); g.setLineDash([]); };
    many.forEach(r => show(r, true));
    if (path.length) { g.save(); g.beginPath(); path.forEach(p => g.lineTo(p.x, p.y)); g.closePath(); g.save(); g.clip(); g.clearRect(0, 0, view.w, view.h); g.restore(); g.strokeStyle = '#ff6a48'; g.lineWidth = 2; g.stroke(); g.restore(); }
    else if (live && mode !== 'color') show(live, !!sel || !!f);
    if (sel && !from && adjustable) for (const [, x, y] of HANDLES) { g.fillStyle = '#fff'; g.strokeStyle = '#ff6a48'; g.lineWidth = 2; g.beginPath(); g.arc(sel.x + sel.w * x, sel.y + sel.h * y, 5, 0, 7); g.fill(); g.stroke(); }
    if (!sel && !path.length && !h && !f && at.x >= 0) { g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(at.x + .5, 0); g.lineTo(at.x + .5, view.h); g.moveTo(0, at.y + .5); g.lineTo(view.w, at.y + .5); g.stroke(); }
    size.hidden = !live || mode === 'color';
    if (live) { const q = px(clip(live)); size.textContent = `${q.w} × ${q.h}`; size.style.left = `${Math.max(4, live.x)}px`; size.style.top = `${live.y > 32 ? live.y - 30 : live.y + 8}px`; }
    zoom();
    bar.hidden = !(sel && !from && adjustable) && !(mode === 'multi' && many.length && !from);
    if (!bar.hidden) { const r = sel ?? many[many.length - 1], b = bar.getBoundingClientRect(); bar.style.left = `${Math.max(8, Math.min(view.w - b.width - 8, r.x + r.w / 2 - b.width / 2))}px`; const y = r.y + r.h + 14; bar.style.top = `${y + b.height > view.h - 8 ? Math.max(8, r.y + r.h - b.height - 16) : y}px`; }
    tip.classList.toggle('away', !!from || !!sel || (at.y < 90 && Math.abs(at.x - view.w / 2) < 420));
  }
  let color = '';
  function zoom() {
    const wanted = at.x >= 0 && (mode === 'color' || !!from || (!sel && !windowsOnly && !many.length)) && !grab;
    loupe.hidden = !wanted;
    if (!wanted) return;
    const c = context(lens), s = k(), x = Math.floor(at.x * s), y = Math.floor(at.y * s), n = 5;
    c.imageSmoothingEnabled = false; c.fillStyle = '#111'; c.fillRect(0, 0, 121, 121); c.drawImage(shot, x - n, y - n, 11, 11, 0, 0, 121, 121);
    c.strokeStyle = '#fff'; c.lineWidth = 1; c.strokeRect(55.5, 55.5, 10, 10); c.strokeStyle = '#111'; c.strokeRect(54.5, 54.5, 12, 12);
    const d = sc.getImageData(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)), 1, 1).data;
    color = `#${[d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    info.innerHTML = `<b style="background:${color}"></b>${color}<br>${x}, ${y}`;
    loupe.style.left = `${at.x + 170 > view.w ? at.x - 150 : at.x + 26}px`; loupe.style.top = `${at.y + 200 > view.h ? at.y - 190 : at.y + 26}px`;
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
  const between = (a: Point, b: Point, square: boolean): Rect => { let w = b.x - a.x, h = b.y - a.y; if (square) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; } return { x: Math.min(a.x, a.x + w), y: Math.min(a.y, a.y + h), w: Math.abs(w), h: Math.abs(h) }; };

  addEventListener('pointermove', e => {
    at = { x: e.clientX, y: e.clientY }; ctrl = e.ctrlKey || e.metaKey;
    if (grab && start) {
      const dx = at.x - start.p.x, dy = at.y - start.p.y, r = { ...start.r };
      if (grab === 'move') { r.x = Math.max(0, Math.min(view.w - r.w, r.x + dx)); r.y = Math.max(0, Math.min(view.h - r.h, r.y + dy)); }
      else { if (grab.includes('w')) { r.x += dx; r.w -= dx; } if (grab.includes('e')) r.w += dx; if (grab.includes('n')) { r.y += dy; r.h -= dy; } if (grab.includes('s')) r.h += dy; }
      if (r.w > 15 && r.h > 15) { sel = clip(r); sync(); }
    } else if (from) { if (mode === 'freehand') path.push(at); else sel = clip(between(from, at, e.shiftKey)); }
    else if (ctrl && !sel) { const s = k(), r = detect(shot, at.x * s, at.y * s, 10); element = r && { x: r.x / s, y: r.y / s, w: r.w / s, h: r.h / s }; }
    const cur = handleAt(at);
    root.style.cursor = grab || cur ? (cur === 'move' ? 'move' : `${grab && grab !== 'move' ? grab : cur ?? 'move'}-resize`.replace('move-resize', 'move')) : windowsOnly ? 'pointer' : 'crosshair';
    later();
  });
  root.addEventListener('pointerdown', e => {
    if ((e.target as HTMLElement).closest('.bar')) return;
    if (e.button === 2) { if (sel || many.length || path.length) { sel = null; many.length = path.length = 0; later(); } else void send(null); return; }
    if (e.button !== 0) return;
    at = { x: e.clientX, y: e.clientY };
    if (mode === 'color') { zoom(); void send({ action: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color }); return; }
    const h = adjustable ? handleAt(at) : null;
    if (h && sel) { grab = h; start = { p: at, r: { ...sel } }; return; }
    from = at; sel = null; picked = null; path.length = 0;
    root.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointerup', e => {
    if (e.button !== 0) return;
    if (grab) { grab = start = null; later(); return; }
    if (!from) return;
    const small = !sel || sel.w < 5 || sel.h < 5;
    from = null;
    if (mode === 'freehand') { void acceptPath(); return; }
    let r = sel;
    if (small) {
      sel = null;
      const f = fixed(), h = hovered();
      r = f ?? h?.r ?? null;
      if (!f && h?.w) picked = { title: h.w.title, app: h.w.app };
      if (!r) { later(); return; }
    } else if (windowsOnly) { sel = null; later(); return; }
    if (mode === 'multi') { many.push(r!); sel = null; later(); return; }
    if (adjustable) { sel = clip(r!); sync(); later(); return; }
    void accept(r!);
  });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keyup', e => { if (e.key === 'Control' || e.key === 'Meta') { ctrl = false; element = null; later(); } });
  addEventListener('keydown', e => {
    if ((e.target as HTMLElement).tagName === 'INPUT' && e.key !== 'Escape' && e.key !== 'Enter') return;
    if (e.key === 'Escape') void send(null);
    else if (e.key === 'Enter') { if (mode === 'multi') void acceptMany(); else if (sel) void accept(sel); else if (adjustable) { sel = full(); sync(); later(); } else void accept(full()); }
    else if (e.key.startsWith('Arrow') && sel && adjustable) {
      const d = e.ctrlKey ? 10 : 1, x = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, y = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
      sel = clip(e.shiftKey ? { ...sel, w: Math.max(16, sel.w + x), h: Math.max(16, sel.h + y) } : { ...sel, x: sel.x + x, y: sel.y + y }); sync(); later();
    }
  });

  let sync = () => {};
  if (adjustable) {
    const wi = el('input', '', bar), by = el('span', '', bar), hi = el('input', '', bar); by.textContent = '×';
    wi.setAttribute('aria-label', t('Ancho', 'Width')); hi.setAttribute('aria-label', t('Alto', 'Height'));
    sync = () => { if (sel) { const q = px(sel); if (document.activeElement !== wi) wi.value = String(q.w); if (document.activeElement !== hi) hi.value = String(q.h); } };
    const set = () => { if (!sel) return; const s = k(), w = Math.max(16, +wi.value || 16) / s, h = Math.max(16, +hi.value || 16) / s; sel = { x: Math.max(0, Math.min(sel.x, view.w - w)), y: Math.max(0, Math.min(sel.y, view.h - h)), w: Math.min(w, view.w), h: Math.min(h, view.h) }; later(); };
    wi.onchange = hi.onchange = set;
    if (mode === 'video') for (const [n, w, h] of [['1080p', 1920, 1080], ['720p', 1280, 720], ['9:16', 1080, 1920], ['1:1', 1080, 1080]] as const) {
      const b = el('button', 'ghost', bar); b.textContent = n;
      b.onclick = () => { if (!sel) return; const s = k(), z = Math.min(1, view.w * s / w, view.h * s / h), rw = w * z / s, rh = h * z / s; sel = { x: Math.max(0, Math.min(view.w - rw, sel.x + sel.w / 2 - rw / 2)), y: Math.max(0, Math.min(view.h - rh, sel.y + sel.h / 2 - rh / 2)), w: rw, h: rh }; sync(); later(); };
    }
  }
  if (adjustable || mode === 'multi') {
    const ok = el('button', 'go', bar);
    ok.textContent = mode === 'video' ? t('Continuar', 'Continue') : mode === 'multi' ? t('Capturar', 'Capture') : t('Empezar', 'Start');
    ok.onclick = () => { if (mode === 'multi') void acceptMany(); else if (sel) void accept(sel); };
    const no = el('button', 'ghost', bar); no.textContent = t('Cancelar', 'Cancel'); no.onclick = () => void send(null);
  }
  addEventListener('resize', () => { fit(); later(); });
  paint();
  requestAnimationFrame(() => requestAnimationFrame(() => void call('overlay:ready')));
  setTimeout(() => void call('overlay:ready'), 250);
})();
