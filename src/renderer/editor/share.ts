import { ClipboardCopy, Cloud, ExternalLink, FileDown, FileText, FolderDown, Mail, Printer, Presentation } from 'lucide-react';
import { t } from '../../shared/i18n';
import { fileName } from '../../shared/names';
import type { Doc, Item, Settings } from '../../shared/types';
import { call } from '../bridge';
import { bytes, canvas, context, pngOf, toBlob, type Assets } from '../engine/assets';
import { run, toast, type Entry } from '../ui/kit';

export const nameOf = (item: Item, s: Settings) => item.title ? fileName(item.title.replace(/[{}]/g, ''), item) : fileName(s.nameTemplate, { ...item, title: item.source });
export async function encode(c: HTMLCanvasElement, ext: string, q: number): Promise<Uint8Array> {
  if (ext === 'pdf') {
    const { jsPDF } = await import('jspdf'), w = c.width * 0.75, h = c.height * 0.75;
    const pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'l' : 'p', compress: true });
    pdf.addImage(new Uint8Array(await flat(c, 0.95)), 'JPEG', 0, 0, w, h);
    return new Uint8Array(pdf.output('arraybuffer'));
  }
  return ext === 'jpg' ? flat(c, q / 100) : ext === 'webp' ? bytes(await toBlob(c, 'image/webp', q / 100)) : pngOf(c);
}
/** JPEG has no transparency: it goes on white. */
async function flat(c: HTMLCanvasElement, q: number) { const o = canvas(c.width, c.height), g = context(o); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); return bytes(await toBlob(o, 'image/jpeg', q)); }
export const saved = (p: string) => toast(t('Guardado', 'Saved'), { label: t('Ver en la carpeta', 'Show in folder'), run: () => void call('show', p) });

/** Everything that can be done with a finished picture. */
export function shareEntries(o: { item: Item; settings: Settings; get: () => Promise<HTMLCanvasElement>; clouds: { name: string; dir: string }[]; project?: () => Promise<{ doc: Doc; assets: Assets }> }): Entry[] {
  const { item, settings: s } = o, name = nameOf(item, s);
  const data = async (ext: string) => encode(await o.get(), ext, s.jpgQuality);
  const save = (ext: string) => run((async () => { const d = await data(ext), p = await call<string | null>('save', name, [ext], d, 'ask'); if (p) saved(p); })());
  const office = (target: string) => run((async () => { await call('share:open', `${name}.png`, await data('png'), target); toast(t('La imagen va en el portapapeles: pégala con Ctrl+V', 'The image is in the clipboard: paste it with Ctrl+V')); })());
  return [
    { label: t('Copiar imagen', 'Copy image'), icon: ClipboardCopy, hint: 'Ctrl+C', run: () => run(copyImage(o.get())) },
    { label: t(`Guardar en ${s.exportDir.split(/[\\/]/).pop()}`, `Save to ${s.exportDir.split(/[\\/]/).pop()}`), icon: FolderDown, hint: 'Ctrl+S', run: () => run(quickSave(o.get(), item, s)) },
    { head: t('Guardar como', 'Save as') },
    ...(['png', 'jpg', 'webp', 'pdf'] as const).map(e => ({ label: e.toUpperCase(), icon: FileDown, run: () => save(e) })),
    ...(o.project ? [{ label: t('Proyecto editable (.zarpa)', 'Editable project (.zarpa)'), icon: FileDown, run: () => run((async () => { const { doc, assets } = await o.project!(), p = await call<string | null>('save', name, ['zarpa'], await pack(item, doc, assets), 'ask'); if (p) saved(p); })()) }] : []),
    { head: t('Enviar a', 'Send to') },
    { label: 'Word', icon: FileText, run: () => office('word') }, { label: 'PowerPoint', icon: Presentation, run: () => office('powerpoint') },
    { label: t('Correo', 'Email'), icon: Mail, run: () => run((async () => { await call('share:email', await data('png'), name); toast(t('Pega la imagen en el correo con Ctrl+V', 'Paste the image into the email with Ctrl+V')); })()) },
    { label: t('Imprimir', 'Print'), icon: Printer, run: () => run((async () => { const c = await o.get(); await call('paper', `<!doctype html><meta charset=utf-8><style>@page{margin:12mm}body{margin:0}img{max-width:100%;max-height:96vh}</style><img src="${c.toDataURL()}">`, true); })()) },
    ...o.clouds.map(c => ({ label: c.name, icon: Cloud, run: () => run((async () => { const p = await call<string>('save:in', c.dir, `${name}.png`, await data('png')); toast(t(`Copiado a ${c.name}`, `Copied to ${c.name}`), { label: t('Ver', 'Show'), run: () => void call('show', p) }); })()) })),
    { label: t('Abrir con otro programa', 'Open with another program'), icon: ExternalLink, run: () => run((async () => { await call('share:open', `${name}.png`, await data('png'), 'other'); })()) },
  ];
}
export async function copyImage(c: Promise<HTMLCanvasElement>, quiet = false) { await call('clip:image', await pngOf(await c)); if (!quiet) toast(t('Imagen copiada', 'Image copied')); }
export async function quickSave(c: Promise<HTMLCanvasElement>, item: Item, s: Settings) { const p = await call<string | null>('save', nameOf(item, s), [s.format], await encode(await c, s.format, s.jpgQuality), 'auto'); if (p) saved(p); return p; }

const b64 = (d: Uint8Array) => { let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000)); return btoa(s); };
/** One file with the document and its pictures, to continue on another computer. */
async function pack(item: Item, doc: Doc, assets: Assets) {
  const files: Record<string, string> = {};
  for (const n of [doc.base, ...doc.objects.map(o => o.asset)]) if (n && !n.startsWith('builtin:') && !files[n]) { const d = await assets.png(n); if (d) files[n] = b64(d); }
  return JSON.stringify({ zarpa: 1, title: item.title, source: item.source, app: item.app, tags: item.tags, doc, files });
}
export async function unpack(text: string): Promise<Item> {
  const p = JSON.parse(text) as { zarpa: number; title?: string; source?: string; app?: string; tags?: string[]; doc: Doc; files: Record<string, string> };
  if (p.zarpa !== 1 || !p.doc || typeof p.files !== 'object') throw new Error(t('El archivo no es un proyecto de WaterMirror Capture.', 'The file is not a WaterMirror Capture project.'));
  const files = Object.fromEntries(Object.entries(p.files).filter(([n]) => /^[\w-]+\.png$/.test(n)).map(([n, d]) => [n, Uint8Array.from(atob(d), c => c.charCodeAt(0))]));
  const str = (v: unknown) => typeof v === 'string' ? v : undefined;
  return call<Item>('lib:blank', 'image', { title: str(p.title) ?? '', source: str(p.source), app: str(p.app), tags: Array.isArray(p.tags) ? p.tags.filter(x => typeof x === 'string') : [], w: p.doc.w, h: p.doc.h }, { ...files, 'doc.json': JSON.stringify(p.doc) });
}
