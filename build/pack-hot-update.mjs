import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const distDir = path.join(rootDir, 'dist');
const releaseDir = path.join(rootDir, 'release');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('dist/index.html not found. Run npm run build first.');
  process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });

// Embed hot-update manifest inside dist/ before archiving
const manifest = {
  version: pkg.version,
  shellVersion: 2,
  builtAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(distDir, 'hot-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

const zipPath = path.join(releaseDir, 'RackForge3D-app-dist.zip');
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    `Compress-Archive -Path "${distDir}\\*" -DestinationPath "${zipPath}" -Force`,
  ],
  { stdio: 'inherit' }
);

const stat = fs.statSync(zipPath);
console.log(`Packed hot-update bundle: release/RackForge3D-app-dist.zip (${Math.round(stat.size / 1024)} KB)`);
