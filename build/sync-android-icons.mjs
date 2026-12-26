import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const srcIcon = path.join(rootDir, 'build', 'icon.png');
const androidAppDir = path.join(rootDir, 'android', 'app');
const resDir = path.join(androidAppDir, 'src', 'main', 'res');

if (!fs.existsSync(srcIcon)) {
  console.error('build/icon.png not found. Run npm run build:icon first.');
  process.exit(1);
}

if (!fs.existsSync(resDir)) {
  console.error('android/app/src/main/res not found. Run npx cap add android first.');
  process.exit(1);
}

// 1. Sync launcher icons across all Android mipmap buckets
const densities = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];

let copied = 0;
for (const dirName of densities) {
  const targetDir = path.join(resDir, dirName);
  if (!fs.existsSync(targetDir)) continue;
  for (const fileName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
    fs.copyFileSync(srcIcon, path.join(targetDir, fileName));
    copied++;
  }
}

const bgXml = path.join(resDir, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(bgXml)) {
  fs.writeFileSync(
    bgXml,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">#11151B</color>\n</resources>\n`,
    'utf8'
  );
}

// 2. Sync versionName and monotonically increasing versionCode from package.json
const gradlePath = path.join(androidAppDir, 'build.gradle');
if (fs.existsSync(gradlePath)) {
  const [maj = 1, min = 0, pat = 0] = String(pkg.version || '1.0.0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const versionCode = maj * 10000 + min * 100 + pat;
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${pkg.version}"`);
  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log(`Updated Android versionCode=${versionCode}, versionName="${pkg.version}"`);
}

console.log(`Synced RackForge 3D Android launcher icons (${copied} files).`);
