import { resolveDeviceTemplate } from '../data/catalog';
import { CableConnection, PlacedDevice, RackConfig, RackProjectFile } from '../types/rack';
import { buildCableCurve, estimateCableLengthMeters, getPortWorldTransform } from './geometry';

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
      rack.structure === 'cabinet' ? 'Шкаф' : 'Открытая рама',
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
  let totalPower = 0;
  let totalWeight = 0;
  let totalU = 0;

  for (const dev of sortedDevices) {
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) continue;
    const endU = dev.startUnit + tpl.uHeight - 1;
    const unitRange = dev.shelfId
      ? `На полке (${dev.startUnit}U)`
      : tpl.uHeight > 1
        ? `${dev.startUnit}-${endU}U`
        : `${dev.startUnit}U`;
    totalPower += tpl.powerW;
    totalWeight += tpl.weightKg;
    if (!dev.shelfId) totalU += tpl.uHeight;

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

  lines.push(
    ['ИТОГО', '', '', `Позиций: ${sortedDevices.length}`, totalU, '', totalPower, totalWeight.toFixed(1)]
      .map(escapeCsvCell)
      .join(';')
  );
  lines.push('');

  lines.push('2. КАБЕЛЬНЫЙ ЖУРНАЛ');
  lines.push(
    ['№', 'Тип', 'Цвет', 'Устройство А', 'Порт А', 'Устройство Б', 'Порт Б', 'Реком. длина (м)', 'Маркировка']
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
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  });

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `${date}_${safeFileSlug(rack.name)}_BOM_Cables.csv`);
}
