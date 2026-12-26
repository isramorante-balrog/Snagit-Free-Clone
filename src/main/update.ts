import { app, net } from 'electron';
import { newer } from '../shared/version';
import type { Update } from '../shared/types';

// This is the first name of the repository. GitHub sends it to the current one, so it answers before and after the change of name.
// Only a copy that runs from the source code can be pointed at another address, for the tests.
const FEED = (!app.isPackaged && process.env.ZARPA_UPDATE_URL) || 'https://api.github.com/repos/isramorante-balrog/Snagit-Free-Clone/releases/latest';
const FILES = { win32: /\.exe$/, darwin: /\.dmg$/, linux: /\.(AppImage|deb)$/ } as Record<string, RegExp | undefined>;
/** Asks GitHub for the latest release. Nothing about the person or the computer is sent. */
export async function check(): Promise<Update | null> {
  const r = await net.fetch(FEED, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = await r.json() as { tag_name: string; html_url: string; assets?: { name: string }[] };
  // A release exists some minutes before its installers do.
  const ready = j.assets?.some(a => FILES[process.platform]?.test(a.name));
  return ready && newer(j.tag_name, app.getVersion()) ? { version: j.tag_name.replace(/^v/, ''), url: j.html_url } : null;
}
const HOUR = 3600_000;
/** Looks shortly after the start and then once a day. Without internet it tries again an hour later, in silence. */
export function watchUpdates(wanted: () => boolean, found: (u: Update) => void) {
  let last = 0, busy = false;
  const look = async () => {
    if (busy || !wanted() || Date.now() - last < 24 * HOUR) return;
    busy = true;
    try { const u = await check(); last = Date.now(); if (u) found(u); } catch { /* the next hour */ } finally { busy = false; }
  };
  setTimeout(() => void look(), app.isPackaged ? 8000 : 1500);
  setInterval(() => void look(), HOUR);
  return look;
}
