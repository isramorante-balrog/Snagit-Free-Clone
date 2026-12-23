import { _electron } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const call = (page, name, ...args) => page.evaluate(([n, a]) => window.zarpa.call(n, ...a), [name, args]);
export async function until(what, f, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) { const v = await f().catch(e => { if (Date.now() > end) throw e; return null; }); if (v) return v; if (Date.now() > end) throw new Error(`timeout: ${what}`); await sleep(120); }
}
let failures = 0;
const only = process.env.ONLY?.split(',');
let rescue = async () => {};
export const onFail = f => { rescue = f; };
export async function step(name, f) {
  if (only && !only.some(o => name.includes(o))) return;
  const t = Date.now();
  try { await Promise.race([f(), sleep(120000).then(() => { throw new Error('step took too long'); })]); console.log(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failures++; process.exitCode = 1; console.log(`FAIL ${name}\n     ${String(e.stack ?? e).split('\n').slice(0, 18).join('\n     ')}`); await rescue().catch(() => {}); }
}
export const failed = () => failures;
export async function launch(dir = mkdtempSync(path.join(os.tmpdir(), 'zarpa-'))) {
  const env = { ...process.env, ZARPA_DATA_DIR: dir };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ args: ['.', '--lang=es', ...(process.env.APP_ARGS?.split(' ') ?? []), ...(process.env.REAL ? [] : ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  // Tesseract writes its notices (/ocr/) as console errors; a failed recognition is caught by the steps.
  const errors = [];
  app.on('window', w => { w.on('pageerror', e => errors.push(`${w.url()}: ${e.stack ?? e}`)); w.on('response', r => { if (r.status() >= 400 && !/thumb\.jpg|video\.json/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); }); w.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|Estimating resolution|Detected \d+ diacritics|^Error in (box|pix)/.test(m.text()) && !m.location().url.includes('/ocr/')) errors.push(`${w.url()}: ${m.text()}`); }); });
  app.process().stderr.on('data', d => { const s = String(d); if (/TypeError|ReferenceError|native \w+:/.test(s)) errors.push(s); if (process.env.VERBOSE) process.stderr.write(s); });
  const page = await until('main window', async () => app.windows().find(w => w.url().includes('app.html')));
  page.setDefaultTimeout(15000);
  await page.waitForSelector('.rail');
  await call(page, 'settings:set', { lang: 'es', theme: process.env.THEME ?? 'light' });
  return { app, page, errors, dir };
}
export const windowOf = (app, part) => until(`window ${part}`, async () => app.windows().find(w => !w.isClosed() && w.url().includes(part)));
