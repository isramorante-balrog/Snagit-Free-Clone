// Records the real screen, without the browser's test devices, and looks at the pixels of the video.
process.env.REAL = '1';
const { call, failed, launch, sleep, step, until, windowOf } = await import('./driver.mjs');
const { app, page, errors } = await launch();
const list = () => call(page, 'lib:list');
await app.evaluate(async ({ BrowserWindow, screen }) => { const a = screen.getPrimaryDisplay().workArea, w = globalThis.probe = new BrowserWindow({ x: a.x + 40, y: a.y + 40, width: 700, height: 500, alwaysOnTop: true }); await w.loadURL('data:text/html,<body style="margin:0;background:%23134e6f">'); });
await sleep(800);
const area = await app.evaluate(({ screen }) => { const b = globalThis.probe.getContentBounds(), d = screen.getPrimaryDisplay().bounds; return { x: b.x - d.x, y: b.y - d.y }; });
const record = async missing => {
  await app.evaluate(() => globalThis.probe.webContents.executeJavaScript("document.body.style.background='#134e6f'")); await sleep(300);
  const s = await call(page, 'settings:get'), n = (await list()).length;
  await call(page, 'settings:set', { recorder: { ...s.recorder, mic: missing, cam: missing, system: process.platform === 'win32', countdown: 0, fps: 30 } });
  void call(page, 'capture', { mode: 'video' });
  const o = await windowOf(app, 'overlay.html'); await until('overlay', () => o.evaluate(() => !!document.querySelector('.tip'))); await sleep(400);
  await o.mouse.move(area.x + 20, area.y + 20); await o.mouse.down(); await o.mouse.move(area.x + 200, area.y + 200); await o.mouse.move(area.x + 500, area.y + 320); await o.mouse.up();
  await o.locator('.bar .go').click().catch(() => {});
  const r = await windowOf(app, 'recorder.html'); await until('ready', () => r.evaluate(() => !document.querySelector('.setup footer .primary').disabled)); await sleep(500);
  await r.locator('footer .primary').click(); await r.waitForSelector('.strip .time'); await sleep(1500);
  await app.evaluate(() => globalThis.probe.webContents.executeJavaScript("document.body.style.background='#f0a010'")); await sleep(1800);
  await r.locator('.strip .primary').click().catch(() => {});
  const i = await until('video', async () => { const l = await list(); return l.length > n && l[0].type === 'video' && l[0]; }, 40000);
  const seen = await page.evaluate(async id => {
    const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.src = `zarpa://lib/${id}/video.mp4`; await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('unreadable')); });
    const c = document.createElement('canvas'), q = c.getContext('2d'), out = []; c.width = v.videoWidth; c.height = v.videoHeight;
    for (const at of [0.4, v.duration - 0.3]) { v.currentTime = at; await new Promise(ok => { v.onseeked = ok; }); q.drawImage(v, 0, 0); out.push([...q.getImageData(30, 30, 1, 1).data].slice(0, 3)); }
    return out;
  }, i.id);
  console.log('     colours:', JSON.stringify(seen), 'seconds:', i.duration);
  const near = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k]))) < 30;
  if (!near(seen[0], [0x13, 0x4e, 0x6f]) || !near(seen[1], [0xf0, 0xa0, 0x10])) throw new Error(`unexpected colours ${JSON.stringify(seen)}`);
};
await step('record the real screen', () => record(false));
// The machines that run this have neither, or nobody to answer the question of macOS.
if (process.platform !== 'darwin') await step('record without the microphone and camera that were chosen', () => record(true));
const real = errors.filter(e => !/Autofill|dbus|ResizeObserver|Error in (box|pix)/.test(e));
if (real.length) { console.log('ERRORS\n' + real.join('\n')); process.exitCode = 1; }
await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
await Promise.race([app.waitForEvent('close').catch(() => {}), sleep(8000)]);
console.log(failed() ? 'failed' : 'passed'); process.exit();
