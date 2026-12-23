import { describe, expect, it } from 'vitest';
import { cleanName, clock, fileName, isId, newId } from '../../src/shared/names';
import { findSensitive, type Word } from '../../src/shared/redact';
import { newer } from '../../src/shared/version';
import { crop, Stitcher, transpose, type Frame } from '../../src/shared/stitch';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** A page with lines of "text", blank areas and a repeated table. */
function page(w: number, h: number): Frame {
  const data = new Uint8Array(w * h * 4).fill(255);
  for (let y = 10; y < h - 20; y += 22) {
    if (y % 300 < 70) continue;
    for (let x = 12; x < w - 60; x += 9) if (rnd() > 0.35) for (let j = 0; j < 11; j++) for (let i = 0; i < 6; i++) { const p = ((y + j) * w + x + i) * 4; data[p] = data[p + 1] = data[p + 2] = (rnd() * 120) | 0; }
  }
  return { w, h, data };
}
function view(p: Frame, y: number, h: number, bars = 0): Frame {
  const f = crop(p, { x: 0, y, w: p.w, h });
  for (let j = 0; j < bars; j++) for (let x = 0; x < f.w; x++) for (const row of [j, h - 1 - j]) { const i = (row * f.w + x) * 4; f.data[i] = x % 90; f.data[i + 1] = 60; f.data[i + 2] = 90; }
  return f;
}
const same = (a: Frame, b: Frame) => a.w === b.w && a.h === b.h && Buffer.compare(a.data, b.data) === 0;

describe('scrolling capture', () => {
  it('rebuilds the page exactly', () => {
    const p = page(420, 2600), s = new Stitcher();
    for (let y = 0; ; y = Math.min(y + 170, 2600 - 500)) { const r = s.add(view(p, y, 500)); if (r === 'same') break; expect(r).not.toBe('lost'); }
    expect(same(s.result(), p)).toBe(true);
  });
  it('keeps a fixed header and footer once', () => {
    const p = page(400, 1800), s = new Stitcher();
    for (let y = 0; y <= 1300; y += 130) expect(s.add(view(p, y, 500, 40))).not.toBe('lost');
    const r = s.result();
    expect(r.h).toBe(1800);
    expect(same(crop(r, { x: 0, y: 40, w: 400, h: 1720 }), crop(p, { x: 0, y: 40, w: 400, h: 1720 }))).toBe(true);
  });
  it('reports unrelated frames instead of joining them', () => {
    const s = new Stitcher(); s.add(view(page(400, 900), 0, 500));
    expect(s.add(view(page(400, 900), 0, 500))).toBe('lost');
  });
  it('transposes back and forth', () => { const p = page(90, 60); expect(same(transpose(transpose(p)), p)).toBe(true); });
});

describe('sensitive data', () => {
  const line = (s: string): Word[] => s.split(' ').map((text, i) => ({ text, x: i * 100, y: 5, w: 90, h: 12, conf: 90 }));
  const kinds = (s: string) => findSensitive(line(s)).map(h => h.kind);
  it('finds each kind', () => {
    expect(kinds('Correo: ana@example.com')).toEqual(['email']);
    expect(kinds('Tarjeta 4111 1111 1111 1111')).toEqual(['card']);
    expect(kinds('Servidor 192.168.1.20 listo')).toEqual(['ip']);
    expect(kinds('Tel. 55 1234 5678')).toEqual(['phone']);
    expect(kinds('RFC GODE561231GR8')).toEqual(['id']);
    expect(kinds('Total $1,250.00')).toEqual(['money']);
  });
  it('covers every word of the match', () => expect(findSensitive(line('Tarjeta 4111 1111 1111 1111'))[0]).toMatchObject({ x: 100, w: 390 }));
  it('leaves normal text alone', () => expect(kinds('Versión 10 del 3 de mayo, 2026 a las 10:30')).toEqual([]));
});

describe('names', () => {
  it('are valid on Windows', () => { expect(cleanName('a/b:c*?.')).toBe('a b c'); expect(cleanName('CON')).toBe('_CON'); expect(cleanName('  ')).toBe('captura'); });
  it('fill the template', () => expect(fileName('{app} {w}x{h} {nope}', { created: 0, app: 'Edge', w: 10, h: 20 })).toBe('Edge 10x20 {nope}'));
  it('ids', () => { expect(isId(newId())).toBe(true); expect(isId('../x')).toBe(false); });
  it('clock', () => { expect(clock(65)).toBe('1:05'); expect(clock(3671)).toBe('1:01:11'); });
});

describe('versions', () => {
  it('only announces a later one', () => {
    expect(['v1.0.1', '1.1.0', 'v2.0.0', 'v1.0.10'].every(v => newer(v, '1.0.0'))).toBe(true);
    expect(newer('v1.10.0', '1.9.3')).toBe(true);
    expect(['v1.0.0', 'v0.9.9', 'v1.1.0-beta', 'nightly', ''].some(v => newer(v, '1.0.0'))).toBe(false);
  });
});
