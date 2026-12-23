// npm only installs the native part for this computer. The installers for the other processor need theirs too.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const other = { win32: 'win32-arm64', darwin: process.arch === 'arm64' ? 'darwin-x64' : 'darwin-arm64' }[process.platform];
if (other && !existsSync(`node_modules/@koromix/koffi-${other}`)) {
  const { version } = JSON.parse(readFileSync('node_modules/koffi/package.json', 'utf8'));
  execFileSync('npm', ['install', '--no-save', '--force', '--ignore-scripts', `@koromix/koffi-${other}@${version}`], { stdio: 'inherit', shell: process.platform === 'win32' });
}
