import { resolveDeviceTemplate } from '../data/catalog';
import { CableConnection, PlacedDevice, RackConfig, RackProjectFile } from '../types/rack';
import { runProjectAudit } from './audit';
import {
  buildCableCurve,
  computeRackStats,
  estimateCableLengthMeters,
  getPortWorldTransform,
} from './geometry';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function safeFileSlug(name: string): string {
  const slug = name
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return slug || 'rackforge_project';
}

export function exportProjectJson(project: RackProjectFile) {
  const json = JSON.stringify(project, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `${date}_${safeFileSlug(project.rack.name)}.rackforge.json`);
}

export function exportScreenshotPng(dataUrl: string, rackName: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  const date = new Date().toISOString().slice(0, 10);
  a.download = `${date}_${safeFileSlug(rackName)}_3D.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports a combined BOM + Cable Schedule CSV with UTF-8 BOM and semicolon delimiter
 * so Microsoft Excel (Russian locale) opens columns cleanly without garbled Cyrillic.
 */
export function exportSpecCsv(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[]
) {
  const lines: string[] = [];

  lines.push(['Спецификация стойки', rack.name].map(escapeCsvCell).join(';'));
  lines.push(
    [
      'Высота (U)',
      rack.units,
      'Ширина (мм)',
      rack.widthMm,
      'Глубина (мм)',
      rack.depthMm,
      'Тип',
      rack.structure === 'wall-cabinet'
        ? 'Настенный шкаф'
        : rack.structure === 'cabinet'
          ? 'Напольный шкаф'
          : 'Открытая рама',
    ]
      .map(escapeCsvCell)
      .join(';')
  );
  lines.push('');

  lines.push('1. СОСТАВ ОБОРУДОВАНИЯ (BOM)');
  lines.push(
    ['Юниты', 'Сторона', 'Метка', 'Модель', 'Высота (U)', 'Глубина (мм)', 'Мощность (Вт)', 'Вес (кг)']
      .map(escapeCsvCell)
      .join(';')
  );

  const sortedDevices = [...devices].sort((a, b) => b.startUnit - a.startUnit);

  for (const dev of sortedDevices) {
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) continue;
    const endU = dev.startUnit + tpl.uHeight - 1;
    const unitRange = dev.shelfId
      ? `На полке (${dev.startUnit}U)`
      : tpl.uHeight > 1
        ? `${dev.startUnit}-${endU}U`
        : `${dev.startUnit}U`;

    lines.push(
      [
        unitRange,
        dev.shelfId ? 'На полке' : dev.mountSide === 'front' ? 'Перед' : 'Тыл',
        dev.label,
        tpl.name,
        dev.shelfId ? 0 : tpl.uHeight,
        tpl.depthMm,
        tpl.powerW,
        tpl.weightKg.toFixed(1),
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }

  const stats = computeRackStats(devices, resolveDeviceTemplate);
  lines.push(
    [
      'ИТОГО',
      '',
      '',
      `Позиций: ${sortedDevices.length} (На полках: ${stats.shelfDeviceCount})`,
      `Фронт: ${stats.frontUsedU}U / Тыл: ${stats.rearUsedU}U`,
      '',
      stats.totalPowerW,
      stats.totalWeightKg.toFixed(1),
    ]
      .map(escapeCsvCell)
      .join(';')
  );
  lines.push('');

  lines.push('2. КАБЕЛЬНЫЙ ЖУРНАЛ');
  lines.push(
    [
      '№',
      'Тип',
      'Цвет',
      'Устройство А',
      'Порт А',
      'Устройство Б',
      'Порт Б',
      'Реком. длина (м)',
      'Маркировка',
      'VLAN',
      'IP-адрес',
      'Конечное устройство',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  const typeLabel: Record<CableConnection['type'], string> = {
    utp: 'Витая пара (UTP)',
    fiber: 'Оптика (LC/SFP)',
    power: 'Питание 220В',
  };

  cables.forEach((cab, idx) => {
    const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
    const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
    const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);

    let lengthStr = '—';
    if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
      const curve = buildCableCurve(
        getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices),
        getPortWorldTransform(toDev, toTpl, toPort, rack, devices),
        rack,
        devices,
        cab,
        idx
      );
      lengthStr = estimateCableLengthMeters(curve).toFixed(1);
    }

    lines.push(
      [
        idx + 1,
        typeLabel[cab.type],
        cab.color,
        fromDev?.label ?? cab.fromDeviceId,
        fromPort?.label ?? cab.fromPortId,
        toDev?.label ?? cab.toDeviceId,
        toPort?.label ?? cab.toPortId,
        lengthStr,
        cab.label,
        cab.vlan ?? '',
        cab.ipAddress ?? '',
        cab.endpoint ?? '',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  });

  const audit = runProjectAudit(rack, devices, cables);
  lines.push('');
  lines.push('3. ЗАВОДСКИЕ ПАТЧ-КОРДЫ (ПО СТАНДАРТНЫМ ДЛИНАМ)');
  lines.push(['Тип кабеля', 'Цвет', 'Стандарт. длина (м)', 'Количество (шт.)'].map(escapeCsvCell).join(';'));
  for (const row of audit.patchCords) {
    lines.push(
      [row.typeLabel, row.color, row.standardLengthM.toFixed(1), row.quantity]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  lines.push('');
  lines.push('4. КРЕПЁЖ 19" (ВИНТ M6 + ШАЙБА + ЗАКЛАДНАЯ ГАЙКА)');
  lines.push(
    ['Стоечных модулей', 'Точная потребность (компл.)', 'С запасом +10% (компл.)', 'Упаковок по 50 шт.']
      .map(escapeCsvCell)
      .join(';')
  );
  lines.push(
    [
      audit.mountingHardware.rackDevicesCount,
      audit.mountingHardware.m6SetsRequired,
      audit.mountingHardware.m6SetsWithSpare,
      audit.mountingHardware.packsOf50,
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `${date}_${safeFileSlug(rack.name)}_BOM_Cables.csv`);
}

function loadTemplateViaXhr(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.onload = () => {
        if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText)) {
          resolve(xhr.responseText);
        } else {
          resolve(null);
        }
      };
      xhr.onerror = () => resolve(null);
      xhr.send();
    } catch {
      resolve(null);
    }
  });
}

async function fetchViewerTemplateHtml(): Promise<string | null> {
  // 1. Preferred path inside Electron desktop app (reads directly from active hot-update or dist/)
  if (window.rackforgeDesktop?.readViewerTemplate) {
    try {
      const html = await window.rackforgeDesktop.readViewerTemplate();
      if (html && html.includes('<!--RACKFORGE_EMBED_DATA-->')) return html;
    } catch {
      // fall through to relative URL fetch
    }
  }

  // 2. Standard HTTP fetch (works in Vite dev server and web builds)
  try {
    const res = await fetch('./viewer-template.html', { cache: 'no-store' });
    if (res.ok) {
      const html = await res.text();
      if (html.includes('<!--RACKFORGE_EMBED_DATA-->')) return html;
    }
  } catch {
    // fall through to XHR (handles file:// in older Electron shells)
  }

  // 3. XHR fallback for file:// protocol when running hot-updated UI inside an older EXE shell
  const viaXhr = await loadTemplateViaXhr('./viewer-template.html');
  if (viaXhr && viaXhr.includes('<!--RACKFORGE_EMBED_DATA-->')) return viaXhr;

  return null;
}

/**
 * Exports a 100% self-contained single-file offline HTML presentation for clients:
 * includes interactive 3D, X-Ray cable tracing, 2D Front/Rear, GOST drawing & specs
 * in read-only mode, requiring zero internet access or installation.
 */
export async function exportStandaloneHtml(
  project: RackProjectFile,
  theme: 'dark' | 'light',
  canvasBgColor: string | null
): Promise<{ ok: boolean; filename?: string; error?: string }> {
  const template = await fetchViewerTemplateHtml();
  if (!template) {
    return {
      ok: false,
      error: 'Шаблон HTML-просмотрщика не найден. Пересоберите проект (npm run build).',
    };
  }

  const payload = {
    project,
    theme,
    canvasBgColor,
    exportedAt: new Date().toISOString(),
  };

  // Escape "<" so embedded JSON can never prematurely close the <script> tag
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const escapedTitle = project.rack.name
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const embedScript = `<script>window.__RACKFORGE_VIEWER_DATA__ = ${safeJson};</script>`;
  const finalHtml = template
    .replace('<!--RACKFORGE_EMBED_DATA-->', embedScript)
    .replace(
      /<title>.*?<\/title>/,
      `<title>${escapedTitle} — RackForge 3D (Просмотр)</title>`
    );

  const date = new Date().toISOString().slice(0, 10);
  const filename = `${date}_${safeFileSlug(project.rack.name)}_3D_Viewer.html`;
  const blob = new Blob([finalHtml], { type: 'text/html;charset=utf-8' });
  downloadBlob(blob, filename);
  return { ok: true, filename };
}
