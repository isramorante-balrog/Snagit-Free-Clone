const pad = (n: number, l = 2) => String(n).padStart(l, '0');
// Characters that Windows refuses in a file name.
 
const BAD = /[<>:"/\\|?*\u0000-\u001f]/g;
export const cleanName = (s: string) => {
  const name = s.replace(BAD, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '') || 'captura';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
};
/** Fills {date}, {time}, {app}, {title}, {w}, {h}. */
export function fileName(template: string, v: { created: number; app?: string; title?: string; w?: number; h?: number }) {
  const d = new Date(v.created);
  const map: Record<string, string> = {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`,
    app: v.app ?? '', title: v.title ?? '', w: String(v.w ?? ''), h: String(v.h ?? ''),
  };
  return cleanName(template.replace(/\{(\w+)\}/g, (m, k: string) => map[k] ?? m));
}
export const newId = (now = Date.now()) => {
  const d = new Date(now);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
};
export const isId = (s: unknown): s is string => typeof s === 'string' && /^\d{8}-\d{6}-[a-z0-9]{6}$/.test(s);
export const clock = (s: number) => {
  const v = Math.max(0, Math.floor(s)), h = Math.floor(v / 3600);
  return `${h ? `${h}:` : ''}${h ? pad(Math.floor(v / 60) % 60) : Math.floor(v / 60)}:${pad(v % 60)}`;
};
