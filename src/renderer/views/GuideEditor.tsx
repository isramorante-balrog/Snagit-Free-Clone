import { ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Plus, Share2, Target, Trash2, FileText, FileCode, FileImage, FileType, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t, getLang } from '../../shared/i18n';
import type { Guide, GuideStep, Item, Settings } from '../../shared/types';
import { call, libUrl } from '../bridge';
import { bytes, canvas, context, decode, toBlob } from '../engine/assets';
import { FONT, LEADING, wrap } from '../engine/draw';
import { thumbOf, uid } from '../editor/doc';
import { nameOf, saved } from '../editor/share';
import { Btn, failed, Menu, run } from '../ui/kit';
import { Add } from './VideoEditor';
import { Strip } from './Strip';

const RING = '#e5341d';
async function picture(id: string, s: GuideStep, max = 1600): Promise<HTMLCanvasElement | null> {
  if (!s.image) return null;
  const b = await decode(await (await fetch(libUrl(id, s.image))).blob()), k = Math.min(1, max / b.width), c = canvas(b.width * k, b.height * k), q = context(c);
  q.imageSmoothingQuality = 'high'; q.drawImage(b, 0, 0, c.width, c.height);
  if (s.click) { const r = Math.max(18, c.width * 0.02); for (const [w, col] of [[r * 0.34, '#fff'], [r * 0.2, RING]] as const) { q.lineWidth = w; q.strokeStyle = col; q.beginPath(); q.arc(s.click.x * k, s.click.y * k, r, 0, 7); q.stroke(); } }
  b.close();
  return c;
}
const jpg = async (c: HTMLCanvasElement) => bytes(await toBlob(c, 'image/jpeg', 0.88));
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
async function html(id: string, g: Guide) {
  let body = '';
  for (const [i, s] of g.steps.entries()) { const c = await picture(id, s); body += `<section><h2><i>${i + 1}</i>${esc(s.title)}</h2>${s.note ? `<p>${esc(s.note).replace(/\n/g, '<br>')}</p>` : ''}${c ? `<img alt="${esc(s.title)}" src="${c.toDataURL('image/jpeg', 0.88)}">` : ''}</section>`; }
  return `<!doctype html><html lang="${getLang()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(g.title)}</title><style>@page{size:A4;margin:16mm}body{font:16px/1.5 system-ui,"Segoe UI",sans-serif;color:#1a2024;max-width:860px;margin:0 auto;padding:32px 20px}@media print{body{padding:0;font-size:11pt}}h1{font-size:2em;line-height:1.15;margin:0 0 .3em}section{break-inside:avoid;margin:28px 0}h2{display:flex;gap:12px;align-items:center;font-size:1.15em;margin:0 0 8px}h2 i{flex:none;width:30px;height:30px;border-radius:50%;background:${RING};color:#fff;font-style:normal;display:grid;place-items:center;font-size:.85em}p{margin:0 0 10px}img{display:block;max-width:100%;max-height:200mm;border:1px solid #d9dfe2;border-radius:8px}</style><h1>${esc(g.title)}</h1>${g.intro ? `<p>${esc(g.intro).replace(/\n/g, '<br>')}</p>` : ''}${body}</html>`;
}
async function word(id: string, g: Guide) {
  const { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } = await import('docx');
  const children = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(g.title)] }), ...(g.intro ? [new Paragraph(g.intro)] : [])];
  for (const [i, s] of g.steps.entries()) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 320 }, children: [new TextRun(`${i + 1}. ${s.title}`)] }));
    if (s.note) children.push(new Paragraph({ text: s.note, keepNext: true }));
    const c = await picture(id, s);
    if (c) { const k = Math.min(1, 600 / c.width, 760 / c.height); children.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data: await jpg(c), transformation: { width: Math.round(c.width * k), height: Math.round(c.height * k) }, altText: { name: `${i + 1}`, title: s.title, description: s.title } })] })); }
  }
  return bytes(await Packer.toBlob(new Document({ title: g.title, sections: [{ children }] })));
}
/** One tall picture with every step. */
async function poster(id: string, g: Guide) {
  const W = 1200, M = 48, pics = await Promise.all(g.steps.map(s => picture(id, s, W - M * 2))), head = { stroke: '', fill: '', width: 0, opacity: 1, shadow: false, size: 40, bold: true }, st = { ...head, size: 24 }, no = { ...head, size: 19, bold: false };
  const rows = g.steps.map((s, i) => ({ s, c: pics[i], title: wrap(s.title, st, W - M * 2 - 54), note: s.note ? wrap(s.note, no, W - M * 2) : [] })), title = wrap(g.title, head, W - M * 2), intro = g.intro ? wrap(g.intro, no, W - M * 2) : [];
  const H = M * 2 + title.length * 50 + intro.length * 24 + rows.reduce((a, r) => a + 40 + r.title.length * 30 + 14 + r.note.length * 24 + (r.c ? r.c.height + 10 : 0), 0), out = canvas(W, H), q = context(out);
  q.fillStyle = '#fff'; q.fillRect(0, 0, W, H); q.textBaseline = 'top';
  let y = M;
  const text = (l: string[], size: number, weight: number, x: number, step: number, color = '#1a2024') => { q.font = `${weight} ${size}px ${FONT}`; q.fillStyle = color; for (const s of l) { q.fillText(s, x, y + (step - size * LEADING) / 2); y += step; } };
  text(title, 40, 700, M, 50); text(intro, 19, 500, M, 24, '#5a666e');
  rows.forEach((r, i) => {
    y += 40; q.fillStyle = RING; q.beginPath(); q.arc(M + 19, y + 15, 19, 0, 7); q.fill(); q.fillStyle = '#fff'; q.font = `700 20px ${FONT}`; q.textAlign = 'center'; q.fillText(String(i + 1), M + 19, y + 5); q.textAlign = 'left';
    text(r.title, 24, 700, M + 54, 30); y += 14; text(r.note, 19, 500, M, 24, '#5a666e');
    if (r.c) { q.drawImage(r.c, M, y); q.strokeStyle = '#d9dfe2'; q.strokeRect(M + .5, y + .5, r.c.width - 1, r.c.height - 1); y += r.c.height + 10; }
  });
  return out;
}
export function GuideEditor({ item, settings, back, open, created }: { item: Item; settings: Settings; back: () => void; open: (id: string) => void; created: (i: Item) => void }) {
  const [g, setG] = useState<Guide | null>(null), [adding, setAdding] = useState(false), [busy, setBusy] = useState(false), timer = useRef(0), last = useRef<Guide | null>(null), first = useRef('');
  useEffect(() => {
    call<Guide>('lib:json', item.id, 'guide.json').then(x => { last.current = x; setG(x); }, failed);
    return () => { if (timer.current && last.current) { clearTimeout(timer.current); void call('lib:write', item.id, 'guide.json', JSON.stringify(last.current)); } };
  }, [item.id]);
  useEffect(() => { const s = g?.steps.find(x => x.image); if (!s || first.current === s.id + s.image) return; first.current = s.id + s.image; void picture(item.id, s).then(async c => { if (c) { await call('lib:write', item.id, 'thumb.jpg', await thumbOf(c)); await call('lib:patch', item.id, { updated: Date.now() }); } }).catch(() => {}); }, [g, item.id]);
  const set = (n: Guide) => { last.current = n; setG(n); clearTimeout(timer.current); timer.current = window.setTimeout(() => { timer.current = 0; run((async () => { await call('lib:write', item.id, 'guide.json', JSON.stringify(n)); await call('lib:patch', item.id, { title: n.title, ocr: n.steps.map(s => `${s.title} ${s.note}`).join('\n'), updated: Date.now() }); })()); }, 600); };
  if (!g) return <div className="loading">{t('Abriendo…', 'Opening…')}</div>;
  const step = (id: string, p: Partial<GuideStep>) => set({ ...g, steps: g.steps.map(s => s.id === id ? { ...s, ...p } : s) });
  const move = (i: number, d: number) => { const l = [...g.steps], [s] = l.splice(i, 1); l.splice(i + d, 0, s); set({ ...g, steps: l }); };
  const out = (ext: string, make: () => Promise<Uint8Array | string>) => () => { setBusy(true); run((async () => { const p = await call<string | null>('save', nameOf({ ...item, title: g.title }, settings), [ext], await make(), 'ask'); if (p) saved(p); })().finally(() => setBusy(false))); };
  const md = async () => { let s = `# ${g.title}\n\n${g.intro ? `${g.intro}\n\n` : ''}`; for (const [i, x] of g.steps.entries()) { const c = await picture(item.id, x, 1200); s += `## ${i + 1}. ${x.title}\n\n${x.note ? `${x.note}\n\n` : ''}${c ? `![${x.title.replace(/[[\]]/g, '')}](${c.toDataURL('image/jpeg', 0.85)})\n\n` : ''}`; } return s; };
  return <div className="editor guide">
    <header className="bar"><Btn icon={ArrowLeft} kind="ghost" title={t('Volver', 'Back')} onClick={back} /><b>{t('Guía paso a paso', 'Step-by-step guide')}</b><span className="grow" />
      <Menu icon={Share2} right kind="primary" items={[{ label: 'PDF', icon: FileType, run: out('pdf', async () => (await call<Uint8Array>('paper', await html(item.id, g), false))) }, { label: 'Word (.docx)', icon: FileText, run: out('docx', () => word(item.id, g)) }, { label: t('Página web (.html)', 'Web page (.html)'), icon: FileCode, run: out('html', () => html(item.id, g)) }, { label: 'Markdown', icon: FileCode, run: out('md', md) }, '-', { label: t('Convertir en una sola imagen', 'Turn into one image'), icon: FileImage, run: () => { setBusy(true); run((async () => { const c = await poster(item.id, g); created(await call<Item>('lib:image', await bytes(await toBlob(c)), c.width, c.height, { title: g.title, mode: 'guide' })); })().finally(() => setBusy(false))); } }, { label: t('Imprimir', 'Print'), icon: Printer, run: () => run((async () => { await call('paper', await html(item.id, g), true); })()) }]}>{busy ? t('Preparando…', 'Preparing…') : t('Exportar', 'Export')}</Menu></header>
    <div className="scroll"><article>
      <input className="h1" aria-label={t('Título', 'Title')} value={g.title} onChange={e => set({ ...g, title: e.target.value })} />
      <textarea rows={2} aria-label={t('Introducción', 'Introduction')} placeholder={t('Explica para qué sirve esta guía', 'Explain what this guide is for')} value={g.intro} onChange={e => set({ ...g, intro: e.target.value })} />
      {g.steps.map((s, i) => <section key={s.id}><div className="head"><i>{i + 1}</i><input aria-label={t(`Título del paso ${i + 1}`, `Title of step ${i + 1}`)} value={s.title} onChange={e => step(s.id, { title: e.target.value })} />
        {s.click && <Btn icon={Target} kind="ghost" title={t('Quitar la marca del clic', 'Remove the click mark')} onClick={() => step(s.id, { click: null })} />}<Btn icon={ArrowUp} kind="ghost" title={t('Subir', 'Move up')} disabled={!i} onClick={() => move(i, -1)} /><Btn icon={ArrowDown} kind="ghost" title={t('Bajar', 'Move down')} disabled={i === g.steps.length - 1} onClick={() => move(i, 1)} /><Btn icon={Trash2} kind="ghost" title={t('Eliminar paso', 'Delete step')} onClick={() => set({ ...g, steps: g.steps.filter(x => x.id !== s.id) })} /></div>
        <textarea rows={1} aria-label={t('Nota', 'Note')} placeholder={t('Nota opcional', 'Optional note')} value={s.note} onChange={e => step(s.id, { note: e.target.value })} />
        {s.image && <div className="shot" title={t('Haz clic para mover la marca', 'Click to move the mark')} onClick={e => { const b = e.currentTarget.getBoundingClientRect(); step(s.id, { click: { x: (e.clientX - b.left) / b.width * s.w, y: (e.clientY - b.top) / b.height * s.h } }); }}><img src={libUrl(item.id, s.image)} alt="" style={{ aspectRatio: `${s.w}/${s.h}` }} />{s.click && <u style={{ left: `${s.click.x / s.w * 100}%`, top: `${s.click.y / s.h * 100}%` }} />}</div>}</section>)}
      <div className="line"><Btn icon={ImagePlus} onClick={() => setAdding(true)}>{t('Añadir capturas', 'Add captures')}</Btn><Btn icon={Plus} onClick={() => set({ ...g, steps: [...g.steps, { id: uid(), image: null, w: 0, h: 0, click: null, title: t('Nuevo paso', 'New step'), note: '' }] })}>{t('Paso de texto', 'Text step')}</Btn></div>
    </article></div>
    <Strip current={item.id} open={open} />
    {adding && <Add only="image" close={() => setAdding(false)} add={l => { setAdding(false); run((async () => { const steps: GuideStep[] = []; for (const i of l) { const name = `s${uid()}.png`; await call('lib:write', item.id, name, new Uint8Array(await (await fetch(libUrl(i.id, 'preview.png'))).arrayBuffer())); steps.push({ id: uid(), image: name, w: i.w, h: i.h, click: null, title: i.title || t('Nuevo paso', 'New step'), note: '' }); } set({ ...last.current!, steps: [...last.current!.steps, ...steps] }); })()); }} />}
  </div>;
}
