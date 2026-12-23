/** Finds sensitive data in recognized text. Works on the words of one line. */
export interface Word { text: string; x: number; y: number; w: number; h: number; conf: number }
export type Sensitive = 'email' | 'phone' | 'card' | 'ip' | 'id' | 'key' | 'url' | 'money';
const luhn = (s: string) => {
  let sum = 0;
  for (let i = s.length - 1, dbl = false; i >= 0; i--, dbl = !dbl) { let n = +s[i]; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; }
  return sum % 10 === 0;
};
const RULES: { kind: Sensitive; re: RegExp; ok?: (m: string) => boolean }[] = [
  { kind: 'email', re: /[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/g },
  { kind: 'url', re: /\b(?:https?:\/\/|www\.)\S+/gi },
  { kind: 'card', re: /\b(?:\d[ -]?){13,19}\b/g, ok: m => luhn(m.replace(/\D/g, '')) },
  // IBAN, CURP, RFC and CLABE.
  { kind: 'id', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b|\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{5}[A-Z0-9]\d\b|\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b|\b\d{18}\b/g },
  { kind: 'ip', re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b|\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi },
  { kind: 'key', re: /\b(?=\w*\d)(?=\w*[a-zA-Z])[A-Za-z0-9_-]{24,}\b|\b(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}\b/g },
  { kind: 'phone', re: /(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?|\b\d{2,4}[ .-])\d{3,4}[ .-]?\d{4}\b|\+\d{10,14}\b|\b\d{10}\b/g },
  { kind: 'money', re: /(?:[$€£]|\b(?:MXN|USD|EUR))\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:MXN|USD|EUR|€)/g },
];
export const KINDS: Sensitive[] = RULES.map(r => r.kind);
export function findSensitive(line: Word[], kinds: Sensitive[] = KINDS) {
  let text = '';
  const at: { from: number; to: number; word: Word }[] = [];
  for (const word of line) { if (text) text += ' '; at.push({ from: text.length, to: text.length + word.text.length, word }); text += word.text; }
  const hits: { kind: Sensitive; text: string; x: number; y: number; w: number; h: number }[] = [];
  const taken: [number, number][] = [];
  for (const { kind, re, ok } of RULES) {
    if (!kinds.includes(kind)) continue;
    for (const m of text.matchAll(re)) {
      const from = m.index, to = from + m[0].length;
      if ((ok && !ok(m[0])) || taken.some(([a, b]) => from < b && to > a)) continue;
      const words = at.filter(w => w.from < to && w.to > from).map(w => w.word);
      if (!words.length) continue;
      taken.push([from, to]);
      const x = Math.min(...words.map(w => w.x)), y = Math.min(...words.map(w => w.y));
      hits.push({ kind, text: m[0], x, y, w: Math.max(...words.map(w => w.x + w.w)) - x, h: Math.max(...words.map(w => w.y + w.h)) - y });
    }
  }
  return hits;
}
