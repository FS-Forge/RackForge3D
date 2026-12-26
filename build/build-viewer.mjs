import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.viewer.config.ts'], {
  cwd: rootDir,
  stdio: 'inherit',
});

const srcHtml = path.join(rootDir, 'dist-viewer', 'viewer.html');
const publicDir = path.join(rootDir, 'public');
const destHtml = path.join(publicDir, 'viewer-template.html');

if (!fs.existsSync(srcHtml)) {
  console.error('dist-viewer/viewer.html was not produced.');
  process.exit(1);
}

fs.mkdirSync(publicDir, { recursive: true });
fs.copyFileSync(srcHtml, destHtml);
fs.rmSync(path.join(rootDir, 'dist-viewer'), { recursive: true, force: true });

const stat = fs.statSync(destHtml);
console.log(`Built standalone viewer template: public/viewer-template.html (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
