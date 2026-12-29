import { downloadMultiSheetXlsx, XlsxCellSpec } from '../../utils/xlsxExport';
import { resolveDinTemplate } from './catalog';
import { runPueAudit } from './pueEngine';
import { ElectricalPanelEntry } from './types';

export interface ElecPriceMap {
  [key: string]: number;
}

const ELEC_PRICE_STORAGE_KEY = 'rackforge-elec-prices-rub';

export function loadSavedElecPrices(): ElecPriceMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ELEC_PRICE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ElecPriceMap) : {};
  } catch {
    return {};
  }
}

export function saveElecPrices(prices: ElecPriceMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ELEC_PRICE_STORAGE_KEY, JSON.stringify(prices));
  } catch {
    // ignore storage quota errors
  }
}

export interface ElecEstimateLineItem {
  key: string;
  group: 'Корпус' | 'Автоматика' | 'Шины и гребёнки' | 'Расходники';
  name: string;
  model: string;
  unit: string;
  qty: number;
  unitPrice: number;
}

function safeSlug(name: string): string {
  return (
    name
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || 'shield_estimate'
  );
}

export function buildElectricalEstimateItems(
  panels: ElectricalPanelEntry[],
  prices: ElecPriceMap
): ElecEstimateLineItem[] {
  const items: ElecEstimateLineItem[] = [];

  // 1. Enclosures grouped by size + IP + mount type
  const encMap = new Map<string, { name: string; model: string; qty: number }>();
  for (const p of panels) {
    const e = p.enclosure;
    const mountRu = e.mountType === 'recessed' ? 'встраиваемый' : 'навесной';
    const key = `enc:${e.kind}:${e.totalModules}m:${e.mountType}:${e.ipRating}`;
    const prev = encMap.get(key);
    if (prev) prev.qty += 1;
    else {
      encMap.set(key, {
        name: `Корпус электрощита ${e.totalModules}М (${e.railsCount}×${e.modulesPerRail}М), ${mountRu}, ${e.ipRating}`,
        model: `BOX-${e.totalModules}M-${e.ipRating}`,
        qty: 1,
      });
    }
  }
  for (const [key, v] of encMap.entries()) {
    items.push({
      key,
      group: 'Корпус',
      name: v.name,
      model: v.model,
      unit: 'шт.',
      qty: v.qty,
      unitPrice: prices[key] ?? 0,
    });
  }

  // 2. DIN modules & blanks grouped by templateId
  const modMap = new Map<string, { name: string; model: string; qty: number; isAux: boolean }>();
  let totalCombWires = 0;
  let totalWireRuns = 0;
  let maxPuGvMm2 = 6;
  let nBusBarsNeeded = 0;
  let peBusBarsNeeded = 0;

  for (const p of panels) {
    maxPuGvMm2 = Math.max(maxPuGvMm2, p.enclosure.internalWireMm2 || 6);
    if (p.enclosure.earthing !== 'tn-c') peBusBarsNeeded += 1;

    // Count distinct neutral buses (1 base + 1 per RCD with own neutralBusId)
    const nSet = new Set<string>(['N-ввод']);
    for (const m of p.modules) {
      const tpl = resolveDinTemplate(m.templateId);
      if (!tpl) continue;
      if (tpl.kind === 'rcd' && m.neutralBusId) nSet.add(m.neutralBusId);
      const key = `din:${tpl.id}`;
      const prev = modMap.get(key);
      if (prev) prev.qty += 1;
      else {
        modMap.set(key, {
          name: `${tpl.name} (${tpl.widthM}М)`,
          model: `${tpl.vendor} ${tpl.shortName}`,
          qty: 1,
          isAux: tpl.kind === 'blank' || tpl.kind === 'busbar-n' || tpl.kind === 'busbar-pe',
        });
      }
    }
    nBusBarsNeeded += nSet.size;

    for (const w of p.wires) {
      if (w.kind === 'comb') totalCombWires += 1;
      else totalWireRuns += 1;
    }
  }

  for (const [key, v] of modMap.entries()) {
    items.push({
      key,
      group: v.isAux ? 'Шины и гребёнки' : 'Автоматика',
      name: v.name,
      model: v.model,
      unit: 'шт.',
      qty: v.qty,
      unitPrice: prices[key] ?? 0,
    });
  }

  // 3. Busbars N / PE & PIN Comb Busbars
  if (nBusBarsNeeded > 0) {
    const key = 'bus:n-din';
    items.push({
      key,
      group: 'Шины и гребёнки',
      name: 'Шина нулевая N в изоляторе на DIN-рейку (синяя, 8–12 отв.)',
      model: 'SHN-N-10',
      unit: 'шт.',
      qty: nBusBarsNeeded,
      unitPrice: prices[key] ?? 0,
    });
  }
  if (peBusBarsNeeded > 0) {
    const key = 'bus:pe-din';
    items.push({
      key,
      group: 'Шины и гребёнки',
      name: 'Шина заземления PE на DIN-рейку (жёлто-зелёная, 10–14 отв.)',
      model: 'SHN-PE-12',
      unit: 'шт.',
      qty: peBusBarsNeeded,
      unitPrice: prices[key] ?? 0,
    });
  }
  if (totalCombWires > 0) {
    const combSticks = Math.max(1, Math.ceil(totalCombWires / 10));
    const key = 'bus:comb-pin-1p';
    items.push({
      key,
      group: 'Шины и гребёнки',
      name: 'Шина соединительная гребенчатая PIN 1P 63А (12 модулей, обрезная)',
      model: 'PIN-1P-63A-12M',
      unit: 'шт.',
      qty: combSticks,
      unitPrice: prices[key] ?? 0,
    });
  }

  // 4. Internal PuGV wire & NSHVI ferrules
  const pugvMeters = Math.max(3, Math.ceil((totalWireRuns * 0.42 + panels.length * 2) * 1.25));
  const pugvKey = `wire:pugv-${maxPuGvMm2}`;
  items.push({
    key: pugvKey,
    group: 'Расходники',
    name: `Провод установочный гибкий ПуГВ 1×${maxPuGvMm2} мм² (с запасом 25%, цвета по ГОСТ)`,
    model: `PuGV-1x${maxPuGvMm2}`,
    unit: 'м',
    qty: pugvMeters,
    unitPrice: prices[pugvKey] ?? 0,
  });

  const nshviEnds = Math.max(20, totalWireRuns * 2 + panels.length * 10);
  const nshviPacks = Math.max(1, Math.ceil(nshviEnds / 100));
  const nshviKey = `ferrule:nshvi-${maxPuGvMm2}`;
  items.push({
    key: nshviKey,
    group: 'Расходники',
    name: `Наконечники втулочные НШВИ ${maxPuGvMm2} мм² (уп. 100 шт., требуется ~${nshviEnds} шт.)`,
    model: `NSHVI-${maxPuGvMm2}-100`,
    unit: 'уп.',
    qty: nshviPacks,
    unitPrice: prices[nshviKey] ?? 0,
  });

  return items;
}

export function exportElectricalEstimateXlsx(
  panels: ElectricalPanelEntry[],
  prices: ElecPriceMap,
  projectName: string
): string {
  const items = buildElectricalEstimateItems(panels, prices);
  const today = new Date().toISOString().slice(0, 10);

  // Sheet 1: Смета щита
  const sheet1Rows: XlsxCellSpec[][] = [
    [
      {
        type: 'str',
        v: `Смета электрощита (DIN): ${projectName}${panels.length > 1 ? ` (${panels.length} щита)` : ` — ${panels[0]?.code ?? 'ЩР-1'}`}`,
        style: 2,
      },
    ],
    [{ type: 'str', v: `Дата формирования: ${today} · Источник: RackForge 3D` }],
    [],
    [
      { type: 'str', v: 'Поз.', style: 1 },
      { type: 'str', v: 'Раздел', style: 1 },
      { type: 'str', v: 'Наименование', style: 1 },
      { type: 'str', v: 'Модель / Бренд', style: 1 },
      { type: 'str', v: 'Ед.', style: 1 },
      { type: 'str', v: 'Кол-во', style: 1 },
      { type: 'str', v: 'Цена, руб.', style: 1 },
      { type: 'str', v: 'Сумма, руб.', style: 1 },
    ],
  ];

  const firstRow = 5;
  let grandTotal = 0;
  items.forEach((it, idx) => {
    const r = firstRow + idx;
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
      { type: 'formula', f: `F${r}*G${r}`, v: sum, style: 3 },
    ]);
  });

  const lastRow = firstRow + Math.max(0, items.length - 1);
  sheet1Rows.push([]);
  sheet1Rows.push([
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'str', v: 'ИТОГО ПО СМЕТЕ:', style: 2 },
    { type: 'str', v: '' },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(F${firstRow}:F${lastRow})`, style: 2 },
    { type: 'str', v: '' },
    { type: 'formula', f: `SUM(H${firstRow}:H${lastRow})`, v: grandTotal, style: 4 },
  ]);

  // Sheet 2: Отходящие линии и кабели
  const sheet2Rows: XlsxCellSpec[][] = [
    [{ type: 'str', v: `Ведомость отходящих линий и кабелей — ${projectName}`, style: 2 }],
    [],
    [
      { type: 'str', v: '№', style: 1 },
      { type: 'str', v: 'Щит', style: 1 },
      { type: 'str', v: 'Группа / Потребитель', style: 1 },
      { type: 'str', v: 'Аппарат защиты', style: 1 },
      { type: 'str', v: 'Фаза', style: 1 },
      { type: 'str', v: 'Кабель (ВВГнг-LS)', style: 1 },
      { type: 'str', v: 'Влажная зона', style: 1 },
      { type: 'str', v: 'Приборы на линии', style: 1 },
      { type: 'str', v: 'Мощность, Вт', style: 1 },
      { type: 'str', v: 'Расч. ток, А', style: 1 },
    ],
  ];

  let lineNo = 1;
  for (const p of panels) {
    const is3pPanel = p.enclosure.supplyType === '3p-400';
    const sortedMods = [...p.modules].sort((a, b) =>
      a.railIndex !== b.railIndex ? a.railIndex - b.railIndex : a.slotM - b.slotM
    );
    const firstInputId = sortedMods.find((m) => {
      const t = resolveDinTemplate(m.templateId);
      return (t?.kind === 'mcb' || t?.kind === 'load-switch') && m.label.toLowerCase().includes('ввод');
    })?.id;

    for (const m of sortedMods) {
      if (m.id === firstInputId) continue;
      const tpl = resolveDinTemplate(m.templateId);
      if (!tpl || (tpl.kind !== 'mcb' && tpl.kind !== 'rcbo')) continue;
      const linked = p.outgoingCables.find((c) => c.linkedModuleId === m.id);
      const mm2 = linked?.gaugeMm2 ?? m.cableMm2 ?? 2.5;
      const is3p = m.phase === '3P' || linked?.phases === 3;
      const cores = is3p
        ? p.enclosure.earthing === 'tn-c'
          ? 4
          : 5
        : p.enclosure.earthing === 'tn-c' && p.enclosure.cableCoresMode === '2-wire'
          ? 2
          : 3;
      const cableNote =
        p.enclosure.earthing === 'tn-c' && p.enclosure.cableCoresMode === '3-wire-future-pe'
          ? ' (PE изол.)'
          : '';
      const appNames = linked?.appliances.map((a) => `${a.name} (${a.powerW}Вт)`).join(', ') ?? '';
      const appPowerW = linked ? linked.appliances.reduce((s, a) => s + a.powerW, 0) : 0;
      const loadW = Math.max(m.loadW ?? 0, appPowerW);
      const currA =
        loadW > 0
          ? Number((is3p ? loadW / (Math.sqrt(3) * 400 * 0.95) : loadW / (230 * 0.95)).toFixed(1))
          : 0;
      const appSpec = `${tpl.vendor} ${tpl.curve ?? 'C'}${tpl.ratedA ?? 16} ${tpl.poles}P${tpl.diffMa ? ` ${tpl.diffMa}мА` : ''}`;

      sheet2Rows.push([
        { type: 'num', v: lineNo++ },
        { type: 'str', v: p.code },
        { type: 'str', v: linked?.name || m.label },
        { type: 'str', v: appSpec },
        { type: 'str', v: is3pPanel ? m.phase : 'L1' },
        { type: 'str', v: `${cores}×${mm2} мм²${cableNote}` },
        { type: 'str', v: m.isWetZone || linked?.isWetZone ? 'Да' : 'Нет' },
        { type: 'str', v: appNames || '—' },
        { type: 'num', v: loadW },
        { type: 'num', v: currA },
      ]);
    }
  }

  // Sheet 3: Паспорт и аудит ПУЭ
  const sheet3Rows: XlsxCellSpec[][] = [
    [{ type: 'str', v: `Паспорт и аудит ПУЭ «Анти-авось» — ${projectName}`, style: 2 }],
    [],
    [
      { type: 'str', v: 'Щит / Параметр', style: 1 },
      { type: 'str', v: 'Значение / Статус', style: 1 },
      { type: 'str', v: 'Норма / Рекомендация', style: 1 },
    ],
  ];

  for (const p of panels) {
    const audit = runPueAudit(p.enclosure, p.modules);
    sheet3Rows.push([
      { type: 'str', v: `${p.code} — ${p.enclosure.name}`, style: 2 },
      {
        type: 'str',
        v: `${p.enclosure.supplyType === '3p-400' ? '380В 3Ф' : '230В 1Ф'} · ${p.enclosure.earthing.toUpperCase()} · ${p.enclosure.totalModules}М (${p.enclosure.ipRating})`,
      },
      { type: 'str', v: `Оценка ПУЭ: ${audit.score}/100 (ошибок: ${audit.errorCount}, предупр.: ${audit.warningCount})` },
    ]);
    sheet3Rows.push([
      { type: 'str', v: 'Установленная / Расчётная мощность (СП 256)' },
      {
        type: 'str',
        v: `${(audit.totalLoadW / 1000).toFixed(2)} кВт / ${(audit.demandLoadW / 1000).toFixed(2)} кВт (${audit.totalCurrentA.toFixed(1)} А)`,
      },
      { type: 'str', v: `ПуГВ ${p.enclosure.internalWireMm2} мм² (мин. ${audit.minInternalWireMm2} мм²)` },
    ]);
    if (p.enclosure.supplyType === '3p-400') {
      sheet3Rows.push([
        { type: 'str', v: 'Баланс фаз L1 / L2 / L3' },
        {
          type: 'str',
          v: `${(audit.phaseLoadW.L1 / 1000).toFixed(2)} / ${(audit.phaseLoadW.L2 / 1000).toFixed(2)} / ${(audit.phaseLoadW.L3 / 1000).toFixed(2)} кВт`,
        },
        { type: 'str', v: `Перекос: ${audit.phaseImbalancePct}%` },
      ]);
    }
    if (audit.issues.length === 0) {
      sheet3Rows.push([
        { type: 'str', v: 'Проверка ПУЭ' },
        { type: 'str', v: 'Нарушений не выявлено' },
        { type: 'str', v: 'ПУЭ-7, СП 256.1325800.2016, ГОСТ Р 50571' },
      ]);
    } else {
      for (const iss of audit.issues) {
        const sevRu = iss.severity === 'error' ? 'ОШИБКА' : iss.severity === 'warning' ? 'ПРЕДУПР.' : 'ИНФО';
        sheet3Rows.push([
          { type: 'str', v: `[${sevRu}] ${iss.title}` },
          { type: 'str', v: iss.detail },
          { type: 'str', v: `${iss.ruleRef}: ${iss.fixHint}` },
        ]);
      }
    }
    sheet3Rows.push([]);
  }

  const filename = `${today}_${safeSlug(projectName)}_Shield_Smeta.xlsx`;
  return downloadMultiSheetXlsx(filename, [
    { name: 'Смета щита', rows: sheet1Rows, colWidths: [6, 18, 48, 22, 7, 10, 14, 16] },
    { name: 'Отходящие линии', rows: sheet2Rows, colWidths: [5, 10, 26, 22, 8, 18, 13, 30, 14, 13] },
    { name: 'Паспорт и аудит ПУЭ', rows: sheet3Rows, colWidths: [38, 44, 48] },
  ]);
}
