import { resolveDeviceTemplate } from '../data/catalog';
import { resolveDinTemplate } from '../modules/electrical/catalog';
import { resolveFloorplanTemplate } from '../modules/floorplan/catalog';
import {
  CABLE_TYPE_META,
  computeCableSummary,
  computeRouteLengthMeters,
} from '../modules/floorplan/routing';
import type { FloorplanProjectData } from '../modules/floorplan/types';
import {
  CableConnection,
  DatacenterConfig,
  DatacenterRackEntry,
  InterRackCable,
  PlacedDevice,
  RackConfig,
} from '../types/rack';
import { resolveRoomNameForPoint } from './floorplanBridge';
import { resolveFloorplanLineRackStatus } from './patchPanelLogic';
import { runProjectAudit } from './audit';
import { computeDatacenterLayout, estimateInterRackLengthMeters } from './datacenterGeometry';
import {
  buildCableCurve,
  computeRackStats,
  estimateCableLengthMeters,
  getPortWorldTransform,
} from './geometry';

export interface EstimatePriceMap {
  /** key: 'rack' | `tpl:${templateId}` | `cord:${type}:${len}` | 'm6pack' */
  [key: string]: number;
}

const PRICE_STORAGE_KEY = 'rackforge-estimate-prices-rub';

export function loadSavedEstimatePrices(): EstimatePriceMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PRICE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as EstimatePriceMap) : {};
  } catch {
    return {};
  }
}

export function saveEstimatePrices(prices: EstimatePriceMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRICE_STORAGE_KEY, JSON.stringify(prices));
  } catch {
    // ignore quota errors
  }
}

export interface EstimateLineItem {
  key: string;
  group: 'Шкаф' | 'Оборудование' | 'Патч-корды' | 'Крепёж';
  name: string;
  model: string;
  unit: string;
  qty: number;
  unitPrice: number;
}

export function buildEstimateItems(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[],
  prices: EstimatePriceMap
): EstimateLineItem[] {
  const items: EstimateLineItem[] = [];
  const structLabel =
    rack.structure === 'wall-cabinet'
      ? 'Настенный шкаф 19"'
      : rack.structure === 'open-frame'
        ? 'Открытая стойка 19"'
        : 'Напольный шкаф 19"';

  items.push({
    key: 'rack',
    group: 'Шкаф',
    name: `${structLabel} ${rack.units}U (${rack.widthMm}×${rack.depthMm} мм)`,
    model: `${rack.units}U-${rack.widthMm}x${rack.depthMm} (${rack.color.toUpperCase()})`,
    unit: 'шт.',
    qty: 1,
    unitPrice: prices['rack'] ?? 0,
  });

  // Group identical device templates cleanly
  const grouped = new Map<string, { name: string; model: string; qty: number }>();
  for (const dev of devices) {
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) continue;
    const key = `tpl:${tpl.id}`;
    const prev = grouped.get(key);
    if (prev) {
      prev.qty += 1;
    } else {
      grouped.set(key, {
        name: tpl.name,
        model: tpl.specs?.modelCode ?? tpl.shortName,
        qty: 1,
      });
    }
  }

  for (const [key, g] of grouped.entries()) {
    items.push({
      key,
      group: 'Оборудование',
      name: g.name,
      model: g.model,
      unit: 'шт.',
      qty: g.qty,
      unitPrice: prices[key] ?? 0,
    });
  }

  const audit = runProjectAudit(rack, devices, cables);

  // Patch cords grouped by type + standard length
  const cordAgg = new Map<string, { name: string; model: string; qty: number }>();
  for (const row of audit.patchCords) {
    const key = `cord:${row.type}:${row.standardLengthM.toFixed(1)}`;
    const prev = cordAgg.get(key);
    if (prev) {
      prev.qty += row.quantity;
    } else {
      cordAgg.set(key, {
        name: `${row.typeLabel}, ${row.standardLengthM.toFixed(1)} м`,
        model: `${row.type.toUpperCase()}-${row.standardLengthM.toFixed(1)}M`,
        qty: row.quantity,
      });
    }
  }
  for (const [key, c] of cordAgg.entries()) {
    items.push({
      key,
      group: 'Патч-корды',
      name: c.name,
      model: c.model,
      unit: 'шт.',
      qty: c.qty,
      unitPrice: prices[key] ?? 0,
    });
  }

  if (audit.mountingHardware.packsOf50 > 0) {
    items.push({
      key: 'm6pack',
      group: 'Крепёж',
      name: `Комплект крепежа M6 (винт + шайба + гайка), уп. 50 шт. (нужно ${audit.mountingHardware.m6SetsWithSpare} компл.)`,
      model: 'M6-KIT-50',
      unit: 'уп.',
      qty: audit.mountingHardware.packsOf50,
      unitPrice: prices['m6pack'] ?? 0,
    });
  }

  return items;
}

// ================= Minimal Dependency-Free OOXML (.xlsx) Builder =================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipStore(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const entries = files.map((f) => {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = encoder.encode(f.content);
    return { nameBytes, dataBytes, crc: crc32(dataBytes) };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const e of entries) {
    localTotal += 30 + e.nameBytes.length + e.dataBytes.length;
    centralTotal += 46 + e.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let offset = 0;
  const localOffsets: number[] = [];

  for (const e of entries) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 8, 0, true); // Compression: Store (0)
    view.setUint16(offset + 10, 0, true); // Time
    view.setUint16(offset + 12, 0x5421, true); // Date
    view.setUint32(offset + 14, e.crc, true);
    view.setUint32(offset + 18, e.dataBytes.length, true);
    view.setUint32(offset + 22, e.dataBytes.length, true);
    view.setUint16(offset + 26, e.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(e.nameBytes, offset + 30);
    offset += 30 + e.nameBytes.length;
    out.set(e.dataBytes, offset);
    offset += e.dataBytes.length;
  }

  const centralStart = offset;
  entries.forEach((e, idx) => {
    view.setUint32(offset, 0x02014b50, true); // Central dir signature
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, 0x5421, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.dataBytes.length, true);
    view.setUint32(offset + 24, e.dataBytes.length, true);
    view.setUint16(offset + 28, e.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, localOffsets[idx], true);
    out.set(e.nameBytes, offset + 46);
    offset += 46 + e.nameBytes.length;
  });

  const centralSize = offset - centralStart;
  view.setUint32(offset, 0x06054b50, true); // EOCD signature
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, centralSize, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}

function xmlEscape(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx1: number): string {
  let n = colIdx1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export type XlsxCellSpec =
  | { type: 'str'; v: string; style?: number }
  | { type: 'num'; v: number; style?: number }
  | { type: 'formula'; f: string; v?: number; style?: number };

type CellSpec = XlsxCellSpec;

export interface XlsxSheetInput {
  name: string;
  rows: XlsxCellSpec[][];
  colWidths: number[];
}

export function downloadMultiSheetXlsx(filename: string, sheets: XlsxSheetInput[]): string {
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD0D7DE"/></left>
      <right style="thin"><color rgb="FFD0D7DE"/></right>
      <top style="thin"><color rgb="FFD0D7DE"/></top>
      <bottom style="thin"><color rgb="FFD0D7DE"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheetOverrides}
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = sheets
    .map((s, i) => {
      const safeName = xmlEscape(s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
      return `    <sheet name="${safeName}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
    })
    .join('\n');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${workbookSheetsXml}
  </sheets>
</workbook>`;

  const sheetRelsXml = sheets
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n');

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRelsXml}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const files: Array<{ name: string; content: string }> = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildSheetXml(s.rows, s.colWidths),
    })),
  ];

  const zipBytes = buildZipStore(files);
  const blob = new Blob([zipBytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

function buildSheetXml(rows: CellSpec[][], colWidths: number[]): string {
  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx + 1)}${rNum}`;
          const sAttr = cell.style ? ` s="${cell.style}"` : '';
          if (cell.type === 'str') {
            return `<c r="${ref}" t="inlineStr"${sAttr}><is><t>${xmlEscape(cell.v)}</t></is></c>`;
          }
          if (cell.type === 'formula') {
            const valPart = cell.v !== undefined ? `<v>${cell.v}</v>` : '';
            return `<c r="${ref}"${sAttr}><f>${xmlEscape(cell.f)}</f>${valPart}</c>`;
          }
          return `<c r="${ref}"${sAttr}><v>${cell.v}</v></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

function safeFileSlug(name: string): string {
  const slug = name
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return slug || 'rackforge_estimate';
}

export function exportEstimateXlsx(
  rack: RackConfig,
  devices: PlacedDevice[],
  cables: CableConnection[],
  prices: EstimatePriceMap
): string {
  const items = buildEstimateItems(rack, devices, cables, prices);
  const stats = computeRackStats(devices, resolveDeviceTemplate);
  const audit = runProjectAudit(rack, devices, cables);

  // Sheet 1: Смета и BOM
  const sheet1Rows: CellSpec[][] = [
    [{ type: 'str', v: `Смета и спецификация шкафа: ${rack.name}`, style: 2 }],
    [
      {
        type: 'str',
        v: `Формат: ${rack.units}U (${rack.widthMm}×${rack.depthMm} мм) · Дата: ${new Date().toISOString().slice(0, 10)}`,
      },
    ],
    [],
    [
      { type: 'str', v: 'Поз.', style: 1 },
      { type: 'str', v: 'Раздел', style: 1 },
      { type: 'str', v: 'Наименование', style: 1 },
      { type: 'str', v: 'Модель / Артикул', style: 1 },
      { type: 'str', v: 'Ед.', style: 1 },
      { type: 'str', v: 'Кол-во', style: 1 },
      { type: 'str', v: 'Цена, руб.', style: 1 },
      { type: 'str', v: 'Сумма, руб.', style: 1 },
    ],
  ];

  const firstItemRow = 5;
  let grandTotal = 0;
  items.forEach((it, idx) => {
    const rowNum = firstItemRow + idx;
    const sum = it.qty * it.unitPrice;
    grandTotal += sum;
    sheet1Rows.push([
      { type: 'num', v: idx + 1 },
      { type: 'str', v: it.group },
      { type: 'str', v: it.name },
      { type: 'str', v: it.model },
      { type: 'str', v: it.unit },
      { type: 'num', v: it.qty },
      { type: 'num', v: it.unitPrice, style: 3 },
      { type: 'formula', f: `F${rowNum}*G${rowNum}`, v: sum, style: 3 },
    ]);
  });

  const lastItemRow = firstItemRow + Math.max(0, items.length - 1);
  sheet1Rows.push([]);
  sheet1Rows.push([
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'str', v: 'ИТОГО ПО СМЕТЕ:', style: 2 },
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(F${firstItemRow}:F${lastItemRow})`, style: 2 },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(H${firstItemRow}:H${lastItemRow})`, v: grandTotal, style: 4 },
  ]);

  // Sheet 2: Кабельный журнал
  const typeLabel: Record<CableConnection['type'], string> = {
    utp: 'Витая пара (UTP)',
    fiber: 'Оптика (LC/SFP)',
    power: 'Питание 220В',
  };
  const sheet2Rows: CellSpec[][] = [
    [{ type: 'str', v: `Кабельный журнал — ${rack.name}`, style: 2 }],
    [],
    [
      { type: 'str', v: '№', style: 1 },
      { type: 'str', v: 'Маркировка', style: 1 },
      { type: 'str', v: 'Откуда (Устр.)', style: 1 },
      { type: 'str', v: 'Порт А', style: 1 },
      { type: 'str', v: 'Куда (Устр.)', style: 1 },
      { type: 'str', v: 'Порт Б', style: 1 },
      { type: 'str', v: 'Тип', style: 1 },
      { type: 'str', v: 'Длина, м', style: 1 },
      { type: 'str', v: 'VLAN', style: 1 },
      { type: 'str', v: 'IP-адрес', style: 1 },
      { type: 'str', v: 'Назначение / Точка', style: 1 },
    ],
  ];

  cables.forEach((cab, idx) => {
    const fromDev = devices.find((d) => d.instanceId === cab.fromDeviceId);
    const toDev = devices.find((d) => d.instanceId === cab.toDeviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const toTpl = toDev ? resolveDeviceTemplate(toDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === cab.fromPortId);
    const toPort = toTpl?.ports.find((p) => p.id === cab.toPortId);

    let lenNum = 0;
    if (fromDev && toDev && fromTpl && toTpl && fromPort && toPort) {
      const curve = buildCableCurve(
        getPortWorldTransform(fromDev, fromTpl, fromPort, rack, devices),
        getPortWorldTransform(toDev, toTpl, toPort, rack, devices),
        rack,
        devices,
        cab,
        idx
      );
      lenNum = Number(estimateCableLengthMeters(curve).toFixed(1));
    }

    sheet2Rows.push([
      { type: 'num', v: idx + 1 },
      { type: 'str', v: cab.label },
      { type: 'str', v: fromDev?.label ?? cab.fromDeviceId },
      { type: 'str', v: fromPort?.label ?? cab.fromPortId },
      { type: 'str', v: toDev?.label ?? cab.toDeviceId },
      { type: 'str', v: toPort?.label ?? cab.toPortId },
      { type: 'str', v: typeLabel[cab.type] },
      { type: 'num', v: lenNum },
      { type: 'str', v: cab.vlan ?? '' },
      { type: 'str', v: cab.ipAddress ?? '' },
      { type: 'str', v: cab.endpoint ?? '' },
    ]);
  });

  // Sheet 3: Паспорт стойки
  const sheet3Rows: CellSpec[][] = [
    [{ type: 'str', v: 'Инженерный паспорт стойки', style: 2 }],
    [],
    [
      { type: 'str', v: 'Параметр', style: 1 },
      { type: 'str', v: 'Значение', style: 1 },
    ],
    [{ type: 'str', v: 'Название шкафа' }, { type: 'str', v: rack.name }],
    [
      { type: 'str', v: 'Исполнение' },
      {
        type: 'str',
        v:
          rack.structure === 'wall-cabinet'
            ? 'Настенный шкаф 19"'
            : rack.structure === 'open-frame'
              ? 'Открытая рама 19"'
              : 'Напольный шкаф 19"',
      },
    ],
    [{ type: 'str', v: 'Габариты (U / Ш×Г мм)' }, { type: 'str', v: `${rack.units}U / ${rack.widthMm}×${rack.depthMm} мм` }],
    [{ type: 'str', v: 'Занято юнитов (Фронт / Тыл)' }, { type: 'str', v: `Фронт: ${stats.frontUsedU}/${rack.units}U, Тыл: ${stats.rearUsedU}/${rack.units}U` }],
    [{ type: 'str', v: 'Устройств на полках' }, { type: 'num', v: stats.shelfDeviceCount }],
    [{ type: 'str', v: 'Суммарная мощность (Вт)' }, { type: 'num', v: stats.totalPowerW }],
    [{ type: 'str', v: 'Расчётный ток 230В (А)' }, { type: 'num', v: audit.totalCurrentA }],
    [{ type: 'str', v: 'Суммарная масса (кг)' }, { type: 'num', v: Number(stats.totalWeightKg.toFixed(1)) }],
    [{ type: 'str', v: 'Центр тяжести (% высоты)' }, { type: 'num', v: audit.centerOfGravityPct }],
    [{ type: 'str', v: 'Оценка автономии ИБП (мин)' }, { type: 'str', v: audit.ups.estimatedMinutes !== null ? `~${audit.ups.estimatedMinutes} мин` : 'Нет ИБП' }],
    [{ type: 'str', v: 'Комплектов крепежа M6 (+10%)' }, { type: 'num', v: audit.mountingHardware.m6SetsWithSpare }],
    [{ type: 'str', v: 'Инженерная оценка аудита' }, { type: 'str', v: `${audit.score}/100 (ошибок: ${audit.errorCount}, предупр.: ${audit.warningCount})` }],
  ];

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD0D7DE"/></left>
      <right style="thin"><color rgb="FFD0D7DE"/></right>
      <top style="thin"><color rgb="FFD0D7DE"/></top>
      <bottom style="thin"><color rgb="FFD0D7DE"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Смета и BOM" sheetId="1" r:id="rId1"/>
    <sheet name="Кабельный журнал" sheetId="2" r:id="rId2"/>
    <sheet name="Паспорт стойки" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipBytes = buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: buildSheetXml(sheet1Rows, [6, 15, 48, 22, 7, 10, 14, 16]),
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      content: buildSheetXml(sheet2Rows, [5, 16, 18, 12, 18, 12, 18, 10, 14, 16, 26]),
    },
    {
      name: 'xl/worksheets/sheet3.xml',
      content: buildSheetXml(sheet3Rows, [34, 42]),
    },
  ]);

  const blob = new Blob([zipBytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${date}_${safeFileSlug(rack.name)}_Smeta.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

/**
 * Exports a consolidated Datacenter Hall Excel (.xlsx) workbook covering ALL racks,
 * aggregated equipment BOM with formulas, and inter-rack overhead trunk cables.
 */
export function exportDatacenterXlsx(
  dcConfig: DatacenterConfig,
  dcRacks: DatacenterRackEntry[],
  dcLinks: InterRackCable[],
  prices: EstimatePriceMap
): string {
  const layout = computeDatacenterLayout(dcRacks, dcConfig);

  // Sheet 1: Сводная смета ЦОД
  const grouped = new Map<
    string,
    { group: string; name: string; model: string; unit: string; qty: number; price: number }
  >();

  let totalPowerW = 0;
  let totalWeightKg = 0;
  let totalM6Packs = 0;

  for (const entry of dcRacks) {
    const rkKey = `rack:${entry.rack.units}U-${entry.rack.widthMm}x${entry.rack.depthMm}`;
    const prevRk = grouped.get(rkKey);
    if (prevRk) {
      prevRk.qty += 1;
    } else {
      grouped.set(rkKey, {
        group: 'Шкафы',
        name: `Шкаф 19" ${entry.rack.units}U (${entry.rack.widthMm}×${entry.rack.depthMm} мм)`,
        model: `${entry.rack.units}U-${entry.rack.widthMm}x${entry.rack.depthMm}`,
        unit: 'шт.',
        qty: 1,
        price: prices['rack'] ?? 0,
      });
    }

    const st = computeRackStats(entry.devices, resolveDeviceTemplate);
    totalPowerW += st.totalPowerW;
    totalWeightKg += st.totalWeightKg;

    const audit = runProjectAudit(entry.rack, entry.devices, entry.cables);
    totalM6Packs += audit.mountingHardware.packsOf50;

    for (const dev of entry.devices) {
      const tpl = resolveDeviceTemplate(dev);
      if (!tpl) continue;
      const key = `tpl:${tpl.id}`;
      const prev = grouped.get(key);
      if (prev) prev.qty += 1;
      else {
        grouped.set(key, {
          group: 'Оборудование',
          name: tpl.name,
          model: tpl.specs?.modelCode ?? tpl.shortName,
          unit: 'шт.',
          qty: 1,
          price: prices[key] ?? 0,
        });
      }
    }
  }

  if (totalM6Packs > 0) {
    grouped.set('m6pack', {
      group: 'Крепёж',
      name: 'Комплект крепежа M6 (уп. 50 шт.) на весь зал',
      model: 'M6-KIT-50',
      unit: 'уп.',
      qty: totalM6Packs,
      price: prices['m6pack'] ?? 0,
    });
  }

  const sheet1Rows: CellSpec[][] = [
    [{ type: 'str', v: `Сводная смета машинного зала: ${dcConfig.name}`, style: 2 }],
    [
      {
        type: 'str',
        v: `Стоек: ${dcRacks.length} · Суммарная мощность: ${(totalPowerW / 1000).toFixed(2)} кВт · Масса: ${totalWeightKg.toFixed(0)} кг · Дата: ${new Date().toISOString().slice(0, 10)}`,
      },
    ],
    [],
    [
      { type: 'str', v: 'Поз.', style: 1 },
      { type: 'str', v: 'Раздел', style: 1 },
      { type: 'str', v: 'Наименование', style: 1 },
      { type: 'str', v: 'Модель', style: 1 },
      { type: 'str', v: 'Ед.', style: 1 },
      { type: 'str', v: 'Кол-во', style: 1 },
      { type: 'str', v: 'Цена, руб.', style: 1 },
      { type: 'str', v: 'Сумма, руб.', style: 1 },
    ],
  ];

  const items = Array.from(grouped.values());
  const firstRow = 5;
  let grandTotal = 0;
  items.forEach((it, idx) => {
    const r = firstRow + idx;
    const s = it.qty * it.price;
    grandTotal += s;
    sheet1Rows.push([
      { type: 'num', v: idx + 1 },
      { type: 'str', v: it.group },
      { type: 'str', v: it.name },
      { type: 'str', v: it.model },
      { type: 'str', v: it.unit },
      { type: 'num', v: it.qty },
      { type: 'num', v: it.price, style: 3 },
      { type: 'formula', f: `F${r}*G${r}`, v: s, style: 3 },
    ]);
  });
  const lastRow = firstRow + Math.max(0, items.length - 1);
  sheet1Rows.push([]);
  sheet1Rows.push([
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'str', v: 'ИТОГО ПО МАШИННОМУ ЗАЛУ:', style: 2 },
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(F${firstRow}:F${lastRow})`, style: 2 },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(H${firstRow}:H${lastRow})`, v: grandTotal, style: 4 },
  ]);

  // Sheet 2: Сводка по стойкам
  const sheet2Rows: CellSpec[][] = [
    [{ type: 'str', v: 'Ведомость стоек машинного зала', style: 2 }],
    [],
    [
      { type: 'str', v: 'Код', style: 1 },
      { type: 'str', v: 'Ряд', style: 1 },
      { type: 'str', v: 'Название шкафа', style: 1 },
      { type: 'str', v: 'Формат', style: 1 },
      { type: 'str', v: 'Занято (Фронт)', style: 1 },
      { type: 'str', v: 'Устройств', style: 1 },
      { type: 'str', v: 'Мощность, Вт', style: 1 },
      { type: 'str', v: 'Масса, кг', style: 1 },
    ],
  ];
  for (const r of dcRacks) {
    const st = computeRackStats(r.devices, resolveDeviceTemplate);
    sheet2Rows.push([
      { type: 'str', v: r.code },
      { type: 'str', v: `Ряд ${r.row}` },
      { type: 'str', v: r.rack.name },
      { type: 'str', v: `${r.rack.units}U (${r.rack.widthMm}×${r.rack.depthMm})` },
      { type: 'str', v: `${st.frontUsedU}/${r.rack.units}U` },
      { type: 'num', v: r.devices.length },
      { type: 'num', v: st.totalPowerW },
      { type: 'num', v: Number(st.totalWeightKg.toFixed(1)) },
    ]);
  }

  // Sheet 3: Межшкафные магистрали
  const typeRu: Record<string, string> = {
    fiber: 'Оптика (SFP/LC)',
    utp: 'Витая пара (UTP)',
    power: 'Питание 220В',
  };
  const sheet3Rows: CellSpec[][] = [
    [{ type: 'str', v: 'Журнал межшкафных магистралей (верхний кабельрост)', style: 2 }],
    [],
    [
      { type: 'str', v: '№', style: 1 },
      { type: 'str', v: 'Маркировка', style: 1 },
      { type: 'str', v: 'Стойка А', style: 1 },
      { type: 'str', v: 'Стойка Б', style: 1 },
      { type: 'str', v: 'Тип', style: 1 },
      { type: 'str', v: 'Длина, м', style: 1 },
      { type: 'str', v: 'VLAN', style: 1 },
    ],
  ];
  dcLinks.forEach((lnk, idx) => {
    const rA = dcRacks.find((r) => r.id === lnk.fromRackId);
    const rB = dcRacks.find((r) => r.id === lnk.toRackId);
    sheet3Rows.push([
      { type: 'num', v: idx + 1 },
      { type: 'str', v: lnk.label },
      { type: 'str', v: rA ? `${rA.code} (${rA.rack.name})` : lnk.fromRackId },
      { type: 'str', v: rB ? `${rB.code} (${rB.rack.name})` : lnk.toRackId },
      { type: 'str', v: typeRu[lnk.type] ?? lnk.type },
      { type: 'num', v: estimateInterRackLengthMeters(lnk, layout) },
      { type: 'str', v: lnk.vlan ?? '' },
    ]);
  });

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD0D7DE"/></left>
      <right style="thin"><color rgb="FFD0D7DE"/></right>
      <top style="thin"><color rgb="FFD0D7DE"/></top>
      <bottom style="thin"><color rgb="FFD0D7DE"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Смета ЦОД" sheetId="1" r:id="rId1"/>
    <sheet name="Стойки зала" sheetId="2" r:id="rId2"/>
    <sheet name="Межшкафные кабели" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipBytes = buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: buildSheetXml(sheet1Rows, [6, 15, 48, 22, 7, 10, 14, 16]),
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      content: buildSheetXml(sheet2Rows, [9, 10, 28, 18, 14, 12, 14, 12]),
    },
    {
      name: 'xl/worksheets/sheet3.xml',
      content: buildSheetXml(sheet3Rows, [5, 22, 26, 26, 18, 11, 18]),
    },
  ]);

  const blob = new Blob([zipBytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${date}_${safeFileSlug(dcConfig.name)}_DC_Smeta.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

/**
 * Generates a 3-sheet .xlsx estimate & cable schedule for a 2D Floorplan project:
 * - Sheet 1: Equipment BOM + Cable lengths & reels (UTP 305m, Power 100m)
 * - Sheet 2: Full Cable Schedule (rooms, lengths +15%, rack/panel termination status)
 * - Sheet 3: Nested 19" Cabinets & DIN Electrical Panels breakdown
 */
export function exportFloorplanXlsx(plan: FloorplanProjectData): string {
  const { items, routes, rooms, ceilingHeightMm } = plan;
  const cableSummary = computeCableSummary(routes, items, ceilingHeightMm);

  const sheet1Rows: CellSpec[][] = [
    [{ type: 'str', v: `Смета и ведомость по 2D-плану: ${plan.name}`, style: 2 }],
    [
      {
        type: 'str',
        v: `Потолок: ${ceilingHeightMm} мм · Точек: ${items.length} · Трасс: ${routes.length} · Сформировано: ${new Date().toLocaleDateString('ru-RU')}`,
      },
    ],
    [],
    [
      { type: 'str', v: '№', style: 1 },
      { type: 'str', v: 'Раздел', style: 1 },
      { type: 'str', v: 'Наименование / Марка', style: 1 },
      { type: 'str', v: 'Ед.', style: 1 },
      { type: 'str', v: 'Кол-во', style: 1 },
      { type: 'str', v: 'Бухт / Примечание', style: 1 },
    ],
  ];

  const groupedItems = new Map<
    string,
    { section: string; name: string; qty: number; note: string }
  >();
  for (const it of items) {
    const tpl = resolveFloorplanTemplate(it.templateId);
    const section =
      tpl?.isContainer === 'rack'
        ? 'Шкафы 19"'
        : tpl?.isContainer === 'electrical'
          ? 'Электрощиты DIN'
          : tpl?.category === 'network'
            ? 'Слаботочка / СКС'
            : 'Электрика';
    const name = tpl ? tpl.name : it.kind;
    const key = `${section}::${it.templateId}`;
    const prev = groupedItems.get(key);
    if (prev) {
      prev.qty += 1;
    } else {
      groupedItems.set(key, {
        section,
        name,
        qty: 1,
        note: tpl?.wifiSpec
          ? `${tpl.wifiSpec.vendor} ${tpl.wifiSpec.model}`
          : it.poeW > 0
            ? `PoE ${it.poeW} Вт`
            : it.powerW > 0
              ? `${it.powerW} Вт`
              : '',
      });
    }
  }

  let rowIdx = 1;
  for (const row of groupedItems.values()) {
    sheet1Rows.push([
      { type: 'num', v: rowIdx++ },
      { type: 'str', v: row.section },
      { type: 'str', v: row.name },
      { type: 'str', v: 'шт.' },
      { type: 'num', v: row.qty },
      { type: 'str', v: row.note },
    ]);
  }

  const cableStartExcelRow = sheet1Rows.length + 1;
  for (const cs of cableSummary) {
    const reelSize = cs.cableType === 'utp-cat6' ? 305 : cs.cableType === 'power-vvg' ? 100 : 0;
    const reels = reelSize > 0 ? Math.ceil(cs.totalMeters / reelSize) : 0;
    const note =
      reelSize > 0
        ? `${reels} бухт(ы) по ${reelSize} м · ${cs.linesCount} лин.${cs.hasUtpOver90m ? ' · ВНИМАНИЕ >90м!' : ''}`
        : `${cs.linesCount} трасс(ы)`;
    sheet1Rows.push([
      { type: 'num', v: rowIdx++ },
      { type: 'str', v: `Кабель (${CABLE_TYPE_META[cs.cableType].label})` },
      { type: 'str', v: cs.cableSpec },
      { type: 'str', v: 'м' },
      { type: 'num', v: Number(cs.totalMeters.toFixed(1)) },
      { type: 'str', v: note },
    ]);
  }
  const cableEndExcelRow = sheet1Rows.length;
  if (cableSummary.length > 0) {
    sheet1Rows.push([
      { type: 'str', v: '' },
      { type: 'str', v: 'ИТОГО КАБЕЛЯ:', style: 2 },
      { type: 'str', v: 'Суммарный метраж (с опусками +15%)' },
      { type: 'str', v: 'м' },
      {
        type: 'formula',
        f: `SUM(E${cableStartExcelRow}:E${cableEndExcelRow})`,
        style: 4,
      },
      { type: 'str', v: '' },
    ]);
  }

  const sheet2Rows: CellSpec[][] = [
    [{ type: 'str', v: `Кабельный журнал 2D-плана: ${plan.name}`, style: 2 }],
    [],
    [
      { type: 'str', v: '№', style: 1 },
      { type: 'str', v: 'Система', style: 1 },
      { type: 'str', v: 'Линия', style: 1 },
      { type: 'str', v: 'Откуда', style: 1 },
      { type: 'str', v: 'Куда', style: 1 },
      { type: 'str', v: 'Помещение', style: 1 },
      { type: 'str', v: 'Марка кабеля', style: 1 },
      { type: 'str', v: 'Длина, м', style: 1 },
      { type: 'str', v: 'Статус расшивки (Шкаф / Щит)', style: 1 },
    ],
  ];

  routes.forEach((rt, idx) => {
    const a = items.find((i) => i.id === rt.fromItemId);
    const b = items.find((i) => i.id === rt.toItemId);
    const lenM = computeRouteLengthMeters(rt, items, ceilingHeightMm);
    const rackPeer =
      a && (a.kind === 'rack-floor' || a.kind === 'rack-wall')
        ? a
        : b && (b.kind === 'rack-floor' || b.kind === 'rack-wall')
          ? b
          : null;
    const panelPeer =
      a && a.kind === 'elec-panel' ? a : b && b.kind === 'elec-panel' ? b : null;
    const endItem =
      rackPeer?.id === a?.id || panelPeer?.id === a?.id ? b : a;
    const roomName = endItem ? resolveRoomNameForPoint({ x: endItem.x, y: endItem.y }, rooms) ?? '' : '';

    let termStatus = '—';
    if (rt.cableType !== 'power-vvg' && rackPeer && endItem) {
      termStatus = resolveFloorplanLineRackStatus(
        rt.id,
        endItem.id,
        rackPeer.nestedRack?.devices ?? [],
        rackPeer.nestedRack?.cables ?? [],
        rackPeer.nestedRack?.incomingLines ?? []
      ).summary;
    } else if (rt.cableType === 'power-vvg' && panelPeer) {
      const cab = panelPeer.nestedElectrical?.outgoingCables?.find(
        (c) => c.id === `fp-ecab-${rt.id}`
      );
      if (cab?.linkedModuleId) {
        const mod = panelPeer.nestedElectrical?.modules?.find((m) => m.id === cab.linkedModuleId);
        termStatus = mod
          ? `${panelPeer.label}: ${mod.sysCode ? `${mod.sysCode} ` : ''}${mod.label}`
          : `${panelPeer.label}: подключён`;
      } else if (cab) {
        termStatus = `${panelPeer.label}: в сальнике (не привязан к автомату)`;
      } else {
        termStatus = `${panelPeer.label}: ожидает открытия 3D-щита`;
      }
    }

    sheet2Rows.push([
      { type: 'num', v: idx + 1 },
      { type: 'str', v: rt.cableType === 'power-vvg' ? 'Электрика' : 'Слаботочка' },
      { type: 'str', v: rt.label },
      { type: 'str', v: a?.label ?? rt.fromItemId },
      { type: 'str', v: b?.label ?? rt.toItemId },
      { type: 'str', v: roomName },
      { type: 'str', v: rt.cableSpec },
      { type: 'num', v: lenM },
      { type: 'str', v: termStatus },
    ]);
  });

  const sheet3Rows: CellSpec[][] = [
    [{ type: 'str', v: `Состав вложенных шкафов 19" и электрощитов DIN`, style: 2 }],
    [],
    [
      { type: 'str', v: 'Узел на плане', style: 1 },
      { type: 'str', v: 'Тип узла', style: 1 },
      { type: 'str', v: 'Компонент / Модель', style: 1 },
      { type: 'str', v: 'Позиция / Номинал', style: 1 },
      { type: 'str', v: 'Кол-во', style: 1 },
      { type: 'str', v: 'Примечание', style: 1 },
    ],
  ];

  const containers = items.filter(
    (i) => i.kind === 'rack-floor' || i.kind === 'rack-wall' || i.kind === 'elec-panel'
  );
  for (const cont of containers) {
    if (cont.kind === 'elec-panel') {
      const ed = cont.nestedElectrical;
      if (!ed) {
        sheet3Rows.push([
          { type: 'str', v: cont.label },
          { type: 'str', v: 'Электрощит DIN' },
          { type: 'str', v: 'Щит не открывался (конфигурация по умолчанию)' },
          { type: 'str', v: '—' },
          { type: 'num', v: 1 },
          { type: 'str', v: '' },
        ]);
        continue;
      }
      sheet3Rows.push([
        { type: 'str', v: cont.label },
        { type: 'str', v: 'Электрощит DIN' },
        {
          type: 'str',
          v: `Корпус ${ed.enclosure.totalModules}М (${ed.enclosure.railsCount}×${ed.enclosure.modulesPerRail}, ${ed.enclosure.ipRating})`,
        },
        {
          type: 'str',
          v: `${ed.enclosure.supplyType === '3p-400' ? '380В' : '230В'} · Ввод ${ed.enclosure.incomingBreakerA}А`,
        },
        { type: 'num', v: 1 },
        { type: 'str', v: `Отходящих линий: ${(ed.outgoingCables ?? []).length}` },
      ]);
      const modCount = new Map<string, { name: string; pos: string; qty: number }>();
      for (const m of ed.modules ?? []) {
        const tpl = resolveDinTemplate(m.templateId);
        const key = m.templateId;
        const prev = modCount.get(key);
        if (prev) prev.qty += 1;
        else
          modCount.set(key, {
            name: tpl ? `${tpl.vendor} ${tpl.name}` : m.templateId,
            pos: tpl ? `${tpl.widthM}М · ${tpl.shortName}` : '1М',
            qty: 1,
          });
      }
      for (const mc of modCount.values()) {
        sheet3Rows.push([
          { type: 'str', v: cont.label },
          { type: 'str', v: 'Модуль DIN' },
          { type: 'str', v: mc.name },
          { type: 'str', v: mc.pos },
          { type: 'num', v: mc.qty },
          { type: 'str', v: '' },
        ]);
      }
    } else {
      const nr = cont.nestedRack;
      if (!nr) {
        sheet3Rows.push([
          { type: 'str', v: cont.label },
          { type: 'str', v: 'Шкаф 19"' },
          { type: 'str', v: 'Шкаф не открывался (конфигурация по умолчанию)' },
          { type: 'str', v: `${cont.widthMm}×${cont.depthMm} мм` },
          { type: 'num', v: 1 },
          { type: 'str', v: '' },
        ]);
        continue;
      }
      const incTotal = (nr.incomingLines ?? []).length;
      const incTerm = (nr.incomingLines ?? []).filter((l) => Boolean(l.patchPanelId)).length;
      sheet3Rows.push([
        { type: 'str', v: cont.label },
        { type: 'str', v: 'Шкаф 19"' },
        { type: 'str', v: `${nr.rack.name} (${nr.rack.units}U, ${nr.rack.widthMm}×${nr.rack.depthMm} мм)` },
        { type: 'str', v: `${nr.rack.units}U` },
        { type: 'num', v: 1 },
        { type: 'str', v: `Устр.: ${nr.devices.length} · Коса расшита: ${incTerm}/${incTotal}` },
      ]);
      for (const d of nr.devices) {
        const tpl = resolveDeviceTemplate(d);
        sheet3Rows.push([
          { type: 'str', v: cont.label },
          { type: 'str', v: 'Оборудование 19"' },
          { type: 'str', v: `${d.label}${tpl ? ` (${tpl.name})` : ''}` },
          { type: 'str', v: `${d.startUnit}U · ${tpl?.uHeight ?? 1}U` },
          { type: 'num', v: 1 },
          { type: 'str', v: tpl ? `${tpl.powerW} Вт` : '' },
        ]);
      }
    }
  }

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.0"/></numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD0D7DE"/></left>
      <right style="thin"><color rgb="FFD0D7DE"/></right>
      <top style="thin"><color rgb="FFD0D7DE"/></top>
      <bottom style="thin"><color rgb="FFD0D7DE"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Спецификация и бухты" sheetId="1" r:id="rId1"/>
    <sheet name="Кабельный журнал" sheetId="2" r:id="rId2"/>
    <sheet name="Шкафы и щиты" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipBytes = buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: buildSheetXml(sheet1Rows, [5, 24, 44, 7, 10, 32]),
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      content: buildSheetXml(sheet2Rows, [5, 14, 24, 18, 18, 18, 28, 11, 36]),
    },
    {
      name: 'xl/worksheets/sheet3.xml',
      content: buildSheetXml(sheet3Rows, [16, 18, 42, 20, 8, 30]),
    },
  ]);

  const blob = new Blob([zipBytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${date}_${safeFileSlug(plan.name)}_Plan_Smeta.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}
