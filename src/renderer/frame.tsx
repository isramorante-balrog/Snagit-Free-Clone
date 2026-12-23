import './tokens.css';
import './frame.css';
import { t, setLang } from '../shared/i18n';
import type { Obj, Point, Settings } from '../shared/types';
import { call, on } from './bridge';
import { Assets, canvas, context } from './engine/assets';
import { drawObj, penPath } from './engine/draw';

// Small windows over the screen: countdown, progress bar, and the border and drawings of a recording.
const root = document.getElementById('root')!, kind = location.hash.slice(1);
root.className = kind.split('-')[0];
void (async () => {
  setLang((await call<Settings>('settings:get')).lang);
  if (kind === 'count') {
    const show = (p: { count: number }) => { root.innerHTML = `<div class="count">${Number(p.count) || ''}</div>`; };
    on('progress', show); show(await call('hud:state'));
  } else if (kind === 'bar') {
    root.innerHTML = '<div class="hud"><i></i><span></span><b></b><button></button></div>';
    const show = (p: { text: string; count: number }) => { root.querySelector('span')!.textContent = p.text; root.querySelector('b')!.textContent = p.count ? String(p.count) : ''; };
    const b = root.querySelector('button')!; b.textContent = t('Terminar', 'Finish'); b.onclick = () => void call('hud:stop');
    on('progress', show); show(await call('hud:state'));
  } else {
    if (kind === 'draw') root.classList.add('edge');
    const c = canvas(innerWidth * devicePixelRatio, innerHeight * devicePixelRatio), q = context(c); root.append(c);
    const none = new Assets(null), list: Obj[] = [];
    let tool: string | null = null, color = '#e5341d', live: Obj | null = null, from: Point = { x: 0, y: 0 }, n = 1;
    const paint = () => { q.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); q.clearRect(0, 0, innerWidth, innerHeight); for (const o of live ? [...list, live] : list) { if (o.type === 'pen') { q.save(); q.translate(o.x, o.y); q.strokeStyle = o.style.stroke; q.lineWidth = o.style.width; q.lineCap = q.lineJoin = 'round'; q.stroke(penPath({ ...o, x: 0, y: 0, w: 1, h: 1 })); q.restore(); } else drawObj(q, o, none); } };
    on('tool', (name: string | null, col: string) => { tool = name; color = col; root.style.cursor = name ? 'crosshair' : 'default'; });
    on('clear', () => { list.length = 0; n = 1; paint(); });
    on('undo', () => { if (list.pop()?.type === 'step') n--; paint(); });
    on('recording', (state: string) => { root.dataset.state = state; });
    root.addEventListener('pointerdown', e => {
      if (!tool) return;
      root.setPointerCapture(e.pointerId);
      from = { x: e.clientX, y: e.clientY };
      const o: Obj = { id: String(Math.random()), type: tool as Obj['type'], x: from.x, y: from.y, w: 0, h: 0, style: { stroke: color, fill: '', width: 5, opacity: 1, shadow: true, radius: 6 } };
      if (tool === 'step') { list.push({ ...o, x: from.x - 20, y: from.y - 20, w: 40, h: 40, n: n++, style: { ...o.style, fill: color, width: 0 } }); paint(); return; }
      if (tool === 'pen') o.pts = [{ x: 0, y: 0 }];
      live = o;
    });
    root.addEventListener('pointermove', e => {
      if (!live) return;
      if (live.type === 'pen') live.pts!.push({ x: e.clientX - from.x, y: e.clientY - from.y }); else { live.w = e.clientX - from.x; live.h = e.clientY - from.y; }
      paint();
    });
    root.addEventListener('pointerup', () => { if (live && (live.type === 'pen' || Math.hypot(live.w, live.h) > 4)) list.push(live); live = null; paint(); });
  }
})();
