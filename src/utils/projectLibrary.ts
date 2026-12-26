import { resolveDeviceTemplate } from '../data/catalog';
import { RackProjectFile } from '../types/rack';
import { computeRackStats } from './geometry';

export interface ProjectFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface StoredProjectRecord {
  id: string;
  name: string;
  folderId: string | null;
  starred?: boolean;
  kind: 'rack' | 'datacenter';
  createdAt: string;
  updatedAt: string;
  /** Compact transparent WebP/PNG or SVG data URL for project card thumbnail */
  thumbnailDataUrl: string | null;
  /** Quick summary metadata displayed on the project card */
  meta: {
    units: number;
    rackCount: number;
    deviceCount: number;
    cableCount: number;
    powerW: number;
  };
  data: RackProjectFile;
}

const DB_NAME = 'RackForge3D_ProjectLibrary';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_FOLDERS = 'folders';

const FALLBACK_PROJECTS_KEY = 'rackforge-lib-projects-v1';
const FALLBACK_FOLDERS_KEY = 'rackforge-lib-folders-v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
          db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function txGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function txPut<T>(db: IDBDatabase, storeName: string, record: T): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function txDelete(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listProjects(): Promise<StoredProjectRecord[]> {
  const db = await openDb();
  if (db) {
    const list = await txGetAll<StoredProjectRecord>(db, STORE_PROJECTS);
    db.close();
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  try {
    const raw = window.localStorage.getItem(FALLBACK_PROJECTS_KEY);
    return raw ? (JSON.parse(raw) as StoredProjectRecord[]) : [];
  } catch {
    return [];
  }
}

export async function saveProjectRecord(record: StoredProjectRecord): Promise<void> {
  const db = await openDb();
  if (db) {
    await txPut(db, STORE_PROJECTS, record);
    db.close();
    return;
  }
  try {
    const list = await listProjects();
    const next = [...list.filter((p) => p.id !== record.id), record];
    window.localStorage.setItem(FALLBACK_PROJECTS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota error in fallback
  }
}

export async function deleteProjectRecord(id: string): Promise<void> {
  const db = await openDb();
  if (db) {
    await txDelete(db, STORE_PROJECTS, id);
    db.close();
    return;
  }
  try {
    const list = await listProjects();
    window.localStorage.setItem(
      FALLBACK_PROJECTS_KEY,
      JSON.stringify(list.filter((p) => p.id !== id))
    );
  } catch {
    // ignore
  }
}

export async function listFolders(): Promise<ProjectFolder[]> {
  const db = await openDb();
  if (db) {
    const list = await txGetAll<ProjectFolder>(db, STORE_FOLDERS);
    db.close();
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
  try {
    const raw = window.localStorage.getItem(FALLBACK_FOLDERS_KEY);
    return raw ? (JSON.parse(raw) as ProjectFolder[]) : [];
  } catch {
    return [];
  }
}

export async function saveFolder(folder: ProjectFolder): Promise<void> {
  const db = await openDb();
  if (db) {
    await txPut(db, STORE_FOLDERS, folder);
    db.close();
    return;
  }
  try {
    const list = await listFolders();
    const next = [...list.filter((f) => f.id !== folder.id), folder];
    window.localStorage.setItem(FALLBACK_FOLDERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export async function deleteFolder(id: string): Promise<void> {
  const db = await openDb();
  if (db) {
    await txDelete(db, STORE_FOLDERS, id);
    db.close();
    return;
  }
  try {
    const list = await listFolders();
    window.localStorage.setItem(
      FALLBACK_FOLDERS_KEY,
      JSON.stringify(list.filter((f) => f.id !== id))
    );
  } catch {
    // ignore
  }
}

export function computeProjectMeta(data: RackProjectFile): {
  kind: 'rack' | 'datacenter';
  meta: StoredProjectRecord['meta'];
} {
  if (data.datacenter && data.datacenter.racks.length > 0) {
    let deviceCount = 0;
    let cableCount = data.datacenter.links.length;
    let powerW = 0;
    for (const r of data.datacenter.racks) {
      if (r.unitKind === 'inrow-cooler' || r.unitKind === 'rolling-ups') continue;
      const st = computeRackStats(r.devices, resolveDeviceTemplate);
      deviceCount += r.devices.length;
      cableCount += r.cables.length;
      powerW += st.totalPowerW;
    }
    return {
      kind: 'datacenter',
      meta: {
        units: data.rack.units,
        rackCount: data.datacenter.racks.length,
        deviceCount,
        cableCount,
        powerW,
      },
    };
  }

  const st = computeRackStats(data.devices, resolveDeviceTemplate);
  return {
    kind: 'rack',
    meta: {
      units: data.rack.units,
      rackCount: 1,
      deviceCount: data.devices.length,
      cableCount: data.cables.length,
      powerW: st.totalPowerW,
    },
  };
}

/**
 * Downscales a transparent live 3D Canvas capture into a lightweight 360x216 alpha WebP/PNG (~15 KB)
 * so the card backdrop adapts seamlessly to dark/light themes via CSS with zero artifacts.
 */
export function compressThumbnailDataUrl(rawDataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        const targetW = 360;
        const targetH = 216;
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, targetW, targetH);

        // Fit whole rack/hall cleanly without clipping top/bottom
        const scale = Math.min(targetW / Math.max(1, img.width), targetH / Math.max(1, img.height));
        const dw = img.width * scale;
        const dh = img.height * scale;
        const dx = (targetW - dw) / 2;
        const dy = (targetH - dh) / 2;
        ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, dw, dh);

        // Prefer compact alpha WebP (supported in Electron & Chrome), fallback to PNG
        const webp = canvas.toDataURL('image/webp', 0.86);
        resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'));
      };
      img.onerror = () => resolve(null);
      img.src = rawDataUrl;
    } catch {
      resolve(null);
    }
  });
}

/**
 * Synthesizes a crisp schematic SVG preview thumbnail for newly created or 2D-only projects
 * before a live 3D screenshot is captured. Adapts colors to active UI theme.
 */
export function generateSchematicThumbnail(
  data: RackProjectFile,
  theme: 'dark' | 'light' = 'dark'
): string {
  const isDc = Boolean(data.datacenter && data.datacenter.racks.length > 0);
  const isLight = theme === 'light';
  const w = 360;
  const h = 216;

  const bgColor = isLight ? '#e8edf3' : '#11161f';
  const rackShellFill = isLight ? '#ffffff' : '#1e2633';
  const rackShellStroke = isLight ? '#94a3b8' : '#64748b';
  const rackInnerFill = isLight ? '#f1f5f9' : '#0f141c';
  const textMuted = isLight ? '#475569' : '#94a3b8';

  if (isDc && data.datacenter) {
    const rowA = data.datacenter.racks.filter((r) => r.row !== 'B').slice(0, 4);
    const rowB = data.datacenter.racks.filter((r) => r.row === 'B').slice(0, 4);
    const maxCols = Math.max(1, rowA.length, rowB.length);
    const gap = 16;
    const cardW = Math.min(82, Math.floor((w - 64 - (maxCols - 1) * gap) / maxCols));

    const renderRow = (list: typeof rowA, y: number) => {
      const totalW = list.length * cardW + Math.max(0, list.length - 1) * gap;
      const startX = (w - totalW) / 2;
      return list
        .map((r, i) => {
          const x = startX + i * (cardW + gap);
          const fill =
            r.unitKind === 'inrow-cooler'
              ? isLight
                ? '#0284c7'
                : '#0284c7'
              : r.unitKind === 'rolling-ups'
                ? '#16a34a'
                : isLight
                  ? '#ffffff'
                  : '#334155';
          const textFill =
            isLight && (!r.unitKind || r.unitKind === 'rack') ? '#1e293b' : '#f8fafc';
          const strokeCol = isLight ? '#94a3b8' : '#64748b';
          return `<g>
            <rect x="${x.toFixed(1)}" y="${y}" width="${cardW}" height="58" rx="4" fill="${fill}" stroke="${strokeCol}" stroke-width="1.5"/>
            <text x="${(x + cardW / 2).toFixed(1)}" y="${y + 33}" text-anchor="middle" fill="${textFill}" font-size="11" font-family="Consolas,monospace" font-weight="700">${r.code}</text>
          </g>`;
        })
        .join('');
    };

    const rects = renderRow(rowA, 34) + renderRow(rowB, 124);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="${bgColor}"/>
      <rect x="34" y="98" width="${w - 68}" height="20" rx="4" fill="#3b82f6" fill-opacity="${isLight ? '0.16' : '0.18'}"/>
      <line x1="36" y1="22" x2="${w - 36}" y2="22" stroke="#0284c7" stroke-width="2.5" stroke-dasharray="6 3"/>
      <line x1="36" y1="194" x2="${w - 36}" y2="194" stroke="#f97316" stroke-width="2.5" stroke-dasharray="6 3"/>
      ${rects}
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  // Single cabinet elevation schematic preview
  const units = Math.max(6, data.rack.units);
  const rackH = 168;
  const rackW = 92;
  const rx = (w - rackW) / 2;
  const ry = 22;
  const uPx = (rackH - 12) / units;

  const hasTower = data.devices.some(
    (d) => d.surface === 'floor-side' || resolveDeviceTemplate(d)?.formFactor === 'tower'
  );

  const devRects = data.devices
    .map((d) => {
      const tpl = resolveDeviceTemplate(d);
      if (!tpl || d.shelfId || (d.surface && d.surface !== 'rack') || tpl.formFactor === 'tower') {
        return '';
      }
      if (d.mountSide === 'rear') return '';
      const dy = ry + 6 + (units - (d.startUnit + tpl.uHeight - 1)) * uPx;
      const dh = Math.max(2.5, tpl.uHeight * uPx - 1);
      return `<rect x="${rx + 8}" y="${dy.toFixed(1)}" width="${rackW - 16}" height="${dh.toFixed(1)}" rx="1" fill="${tpl.accentColor}" fill-opacity="${isLight ? '0.82' : '0.72'}"/>`;
    })
    .join('');

  const towerFill = isLight ? '#e2e8f0' : '#1f2937';
  const towerSvg = hasTower
    ? `<rect x="${rx + rackW + 14}" y="${ry + rackH - 64}" width="26" height="60" rx="2.5" fill="${towerFill}" stroke="#16a34a" stroke-width="1.4"/>
       <rect x="${rx + rackW + 19}" y="${ry + rackH - 54}" width="16" height="9" rx="1" fill="#16a34a"/>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="${bgColor}"/>
    <rect x="${rx}" y="${ry}" width="${rackW}" height="${rackH}" rx="4" fill="${rackShellFill}" stroke="${rackShellStroke}" stroke-width="2"/>
    <rect x="${rx + 6}" y="${ry + 6}" width="${rackW - 12}" height="${rackH - 12}" fill="${rackInnerFill}"/>
    ${devRects}
    ${towerSvg}
    <text x="${w / 2}" y="${h - 8}" text-anchor="middle" fill="${textMuted}" font-size="11" font-family="Consolas,monospace">${data.rack.units}U · ${data.rack.widthMm}×${data.rack.depthMm} мм</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
