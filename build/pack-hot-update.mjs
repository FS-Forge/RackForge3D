import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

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

/** Recursively collects dist/ files using strictly POSIX forward-slash keys (macOS / Linux / Windows safe) */
function collectFiles(dir, baseDir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, baseDir, out);
    } else if (entry.isFile()) {
      const relPosix = path.relative(baseDir, fullPath).split(path.sep).join('/');
      out[relPosix] = new Uint8Array(fs.readFileSync(fullPath));
    }
  }
}

const filesMap = {};
collectFiles(distDir, distDir, filesMap);

const zipped = zipSync(filesMap, { level: 6 });
const zipPath = path.join(releaseDir, 'RackForge3D-app-dist.zip');
fs.writeFileSync(zipPath, zipped);

const fileCount = Object.keys(filesMap).length;
console.log(
  `Packed cross-platform hot-update bundle: release/RackForge3D-app-dist.zip (${fileCount} files, ${Math.round(zipped.byteLength / 1024)} KB)`
);
