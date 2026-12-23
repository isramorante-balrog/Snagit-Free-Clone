const { call, launch, sleep, until, windowOf } = await import('./driver.mjs');
const { app, page } = await launch();
await app.evaluate(async ({ BrowserWindow }) => { const w = globalThis.probe = new BrowserWindow({ x: 40, y: 40, width: 760, height: 560 }); await w.loadURL('data:text/html,<body style="margin:0;background:%23134e6f">'); });
await sleep(800);
const px = () => app.evaluate(async ({ desktopCapturer }) => { const [s] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1440, height: 900 } }); const b = s.thumbnail.toBitmap(); return [[100, 100], [300, 300], [1000, 500]].map(([x, y]) => b.subarray((y * 1440 + x) * 4, (y * 1440 + x) * 4 + 3).toString('hex')).join(' '); });
const main = f => app.evaluate(({ BrowserWindow }, f) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('app.html'))[f](); }, f);
console.log('start', await px());
for (let k = 0; k < 2; k++) {
  await app.evaluate(() => { globalThis.probe.show(); globalThis.probe.moveTop(); }); await sleep(700); console.log('raised', await px());
  await main('hide'); const t = Date.now(); for (let i = 0; i < 12; i++) { console.log('hidden', Date.now() - t, await px()); await sleep(150); }
  await main('show'); await sleep(500); console.log('shown', await px());
}
void call(page, 'capture', { mode: 'region' }); const o = await windowOf(app, 'overlay.html'); await sleep(1500); console.log('overlay', await px());
console.log(await o.evaluate(async () => { const c = document.querySelector('canvas'); return c ? [c.width, c.height, ...c.getContext('2d').getImageData(100, 100, 1, 1).data] : document.body.innerHTML.slice(0, 600); }));
await until('x', async () => true); process.exit();
