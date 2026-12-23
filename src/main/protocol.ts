import { protocol } from 'electron';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { filePath } from './library';

const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', wasm: 'application/wasm', woff2: 'font/woff2', mp4: 'video/mp4', webm: 'video/webm' };
const CSP = "default-src 'self' zarpa:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' zarpa: blob: data:; media-src 'self' zarpa: blob:; connect-src 'self' zarpa: blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'";

export const registerScheme = () => protocol.registerSchemesAsPrivileged([{ scheme: 'zarpa', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true } }]);

/** zarpa://app/<file of the interface> and zarpa://lib/<id>/<file of the library>. Nothing else is reachable. */
export function serve() {
  const ui = path.join(import.meta.dirname, '../renderer');
  protocol.handle('zarpa', req => {
    try {
      const url = new URL(req.url), name = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      let file: string;
      if (url.host === 'lib') { const [id, f, more] = name.split('/'); if (more !== undefined) throw new Error('path'); file = filePath(id, f); }
      else {
        file = path.resolve(ui, name || 'app.html');
        if (url.host !== 'app' || !file.startsWith(ui + path.sep)) throw new Error('path');
      }
      const size = statSync(file).size, ext = path.extname(file).slice(1);
      const headers: Record<string, string> = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'access-control-allow-origin': 'zarpa://app', 'cache-control': url.host === 'lib' ? 'no-store' : 'no-cache' };
      if (ext === 'html') headers['content-security-policy'] = CSP;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
      let from = 0, to = size - 1, status = 200;
      if (range && (range[1] || range[2])) {
        if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(to, +range[2]); } else from = Math.max(0, size - +range[2]);
        if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
        status = 206;
        headers['content-range'] = `bytes ${from}-${to}/${size}`;
      }
      headers['content-length'] = String(Math.max(0, to - from + 1));
      if (req.method === 'HEAD' || !size) return new Response(null, { status, headers });
      return new Response(Readable.toWeb(createReadStream(file, { start: from, end: to })) as unknown as BodyInit, { status, headers });
    } catch { return new Response('not found', { status: 404 }); }
  });
}
