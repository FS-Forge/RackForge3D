import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const releaseDir = path.join(rootDir, 'release');
fs.mkdirSync(releaseDir, { recursive: true });

const rawTag = (process.env.GITHUB_REF_NAME || `v${pkg.version}`).trim();
const version = rawTag.replace(/^v/i, '');

let notes = `Релиз RackForge 3D v${version}.\n\nПолная история изменений доступна в файле CHANGELOG.md.`;

if (fs.existsSync(changelogPath)) {
  const text = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+v?${escaped}\\b[^\\n]*\\n`, 'm');
  const match = headingRe.exec(text);
  if (match) {
    const startIdx = match.index + match[0].length;
    const rest = text.slice(startIdx);
    const nextHeading = rest.search(/^##\s+v?\d+\.\d+/m);
    const section = (nextHeading >= 0 ? rest.slice(0, nextHeading) : rest)
      .replace(/\n---\s*$/, '')
      .trim();
    if (section.length > 0) {
      notes = section;
    }
  }
}

const outPath = path.join(releaseDir, 'RELEASE_NOTES.md');
fs.writeFileSync(outPath, notes + '\n', 'utf8');
console.log(`Extracted release notes for v${version} -> release/RELEASE_NOTES.md (${notes.length} chars)`);
