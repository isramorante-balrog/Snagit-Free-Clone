// Draws the icons from build/icon.svg with Electron: npx electron scripts/icons.mjs
import { app, BrowserWindow } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }), svg = readFileSync('build/icon.svg', 'utf8');
  await w.loadURL('data:text/html,<body>');
  const png = async size => Buffer.from(await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';i.width=i.height=${size};await i.decode();const c=document.createElement('canvas');c.width=c.height=${size};c.getContext('2d').drawImage(i,0,0,${size},${size});return c.toDataURL().split(',')[1]})()`), 'base64');
  mkdirSync('build/public', { recursive: true });
  writeFileSync('build/icon.png', await png(1024)); writeFileSync('build/public/icon.png', await png(256)); writeFileSync('build/public/tray.png', await png(process.platform === 'darwin' ? 18 : 32));
  const sizes = [16, 24, 32, 48, 64, 128, 256], images = await Promise.all(sizes.map(png)), head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  images.forEach((d, i) => { const o = 6 + i * 16; head[o] = head[o + 1] = sizes[i] % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(d.length, o + 8); head.writeUInt32LE(at, o + 12); at += d.length; });
  const ico = Buffer.concat([head, ...images]);
  writeFileSync('build/icon.ico', ico); writeFileSync('build/public/icon.ico', ico);
  app.exit(0);
});
