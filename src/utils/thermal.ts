import { resolveDeviceTemplate } from '../data/catalog';
import { DeviceTemplate, PlacedDevice, RackConfig } from '../types/rack';

export interface UnitThermalSample {
  unit: number;
  localHeatW: number;
  tempC: number;
  color: string;
}

export interface DeviceThermalSample {
  deviceId: string;
  label: string;
  unit: number;
  heatW: number;
  tempC: number;
  color: string;
  status: 'ok' | 'warn' | 'hot';
}

export interface ThermalRecommendation {
  severity: 'info' | 'warn' | 'critical';
  text: string;
}

export interface RackThermalAnalysis {
  ambientTempC: number;
  roofFansEnabled: boolean;
  tMaxC: number;
  tAvgC: number;
  tExhaustC: number;
  hotspotUnit: number;
  totalElectricalW: number;
  totalHeatW: number;
  heatKw: number;
  heatBtuH: number;
  requiredAirflowM3h: number;
  openEmptyFrontUnits: number;
  airflowRestrictionFactor: number;
  status: 'normal' | 'warning' | 'critical';
  units: UnitThermalSample[];
  devices: Record<string, DeviceThermalSample>;
  recommendations: ThermalRecommendation[];
}

interface ColorStop {
  t: number;
  r: number;
  g: number;
  b: number;
}

// Calibrated thermal camera palette: 20C blue -> 27C cyan -> 34C green -> 42C yellow -> 52C orange -> 62C+ red
const THERMAL_STOPS: ColorStop[] = [
  { t: 18, r: 30, g: 64, b: 225 },
  { t: 25, r: 14, g: 165, b: 233 },
  { t: 32, r: 34, g: 197, b: 94 },
  { t: 40, r: 234, g: 179, b: 8 },
  { t: 50, r: 249, g: 115, b: 22 },
  { t: 62, r: 239, g: 68, b: 68 },
  { t: 75, r: 185, g: 28, b: 28 },
];

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function tempToThermalColor(tempC: number): string {
  if (tempC <= THERMAL_STOPS[0].t) {
    const s = THERMAL_STOPS[0];
    return `#${toHexByte(s.r)}${toHexByte(s.g)}${toHexByte(s.b)}`;
  }
  const last = THERMAL_STOPS[THERMAL_STOPS.length - 1];
  if (tempC >= last.t) {
    return `#${toHexByte(last.r)}${toHexByte(last.g)}${toHexByte(last.b)}`;
  }

  for (let i = 0; i < THERMAL_STOPS.length - 1; i++) {
    const a = THERMAL_STOPS[i];
    const b = THERMAL_STOPS[i + 1];
    if (tempC >= a.t && tempC <= b.t) {
      const k = (tempC - a.t) / (b.t - a.t);
      const r = a.r + (b.r - a.r) * k;
      const g = a.g + (b.g - a.g) * k;
      const bl = a.b + (b.b - a.b) * k;
      return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(bl)}`;
    }
  }
  return '#22c55e';
}

/**
 * Computes dissipated thermal power inside the rack chassis for a device.
 * PoE switches deliver a large share of electrical budget to external endpoints (cameras/APs),
 * so only chassis base load + ~25% PSU conversion loss heats the rack itself.
 */
export function estimateDeviceHeatW(tpl: DeviceTemplate): number {
  if (tpl.powerW <= 0) return 0;
  if (
    tpl.category === 'power' &&
    (tpl.visualStyle === 'ups-2u' || tpl.visualStyle === 'ups-tower')
  ) {
    // Online UPS wastes ~10-12% of its rated capacity as steady heat + idle draw
    return Math.max(35, Math.round(tpl.powerW * 0.14));
  }
  if (tpl.hasPoe && tpl.poeBudgetW && tpl.poeBudgetW > 0) {
    const baseChassisW = Math.max(18, tpl.powerW - tpl.poeBudgetW);
    const poeConversionLossW = tpl.poeBudgetW * 0.24;
    return Math.round(baseChassisW + poeConversionLossW);
  }
  // Typical operational load (~78% of max nameplate power)
  return Math.round(tpl.powerW * 0.78);
}

export function computeRackThermalAnalysis(
  rack: RackConfig,
  devices: PlacedDevice[],
  ambientTempC: number = 22,
  roofFansEnabled: boolean = true
): RackThermalAnalysis {
  const totalU = rack.units;
  const unitHeat = new Array<number>(totalU + 1).fill(0);
  const frontOccupied = new Array<boolean>(totalU + 1).fill(false);

  let totalElectricalW = 0;
  let totalHeatW = 0;

  const devMeta: Array<{
    device: PlacedDevice;
    tpl: DeviceTemplate;
    heatW: number;
    uMin: number;
    uMax: number;
  }> = [];

  for (const dev of devices) {
    const tpl = resolveDeviceTemplate(dev);
    if (!tpl) continue;

    const heatW = estimateDeviceHeatW(tpl);
    totalElectricalW += tpl.powerW;
    totalHeatW += heatW;

    if (dev.shelfId) {
      const u = Math.max(1, Math.min(totalU, dev.startUnit));
      unitHeat[u] += heatW;
      devMeta.push({ device: dev, tpl, heatW, uMin: u, uMax: u });
    } else {
      const uMin = Math.max(1, Math.min(totalU, dev.startUnit));
      const uMax = Math.max(uMin, Math.min(totalU, dev.startUnit + tpl.uHeight - 1));
      const span = uMax - uMin + 1;
      const perU = heatW / span;
      for (let u = uMin; u <= uMax; u++) {
        unitHeat[u] += perU;
        if (dev.mountSide === 'front') {
          frontOccupied[u] = true;
        }
      }
      devMeta.push({ device: dev, tpl, heatW, uMin, uMax });
    }
  }

  let openEmptyFrontUnits = 0;
  for (let u = 1; u <= totalU; u++) {
    if (!frontOccupied[u]) openEmptyFrontUnits++;
  }

  // Airflow restriction based on enclosure, doors, side panels & roof fans
  const isCabinet = rack.structure === 'cabinet' || rack.structure === 'wall-cabinet';
  let frontFactor = 1.0;
  let rearFactor = 1.0;
  let sideFactor = 0.85;
  let fanFactor = 1.0;

  if (isCabinet) {
    if (rack.frontDoorType === 'mesh') frontFactor = 1.12;
    else if (rack.frontDoorType === 'glass') frontFactor = 1.48;
    else if (rack.frontDoorType === 'solid') frontFactor = 1.66;

    if (rack.rearDoorType === 'mesh') rearFactor = 1.1;
    else if (rack.rearDoorType === 'solid') rearFactor = 1.55;

    sideFactor = rack.showSidePanels ? 1.16 : 0.88;
    fanFactor = roofFansEnabled ? 0.72 : 1.18;
  }

  const airflowRestrictionFactor = Number(
    (frontFactor * rearFactor * sideFactor * fanFactor).toFixed(2)
  );

  // Hot-air recirculation penalty across unblanked empty front U slots
  // Only significant when there is active heat inside a closed cabinet
  const activeHeatPresent = totalHeatW > 120;
  const openRatio = totalU > 0 ? openEmptyFrontUnits / totalU : 0;
  const recirculationPenaltyC =
    isCabinet && activeHeatPresent && openEmptyFrontUnits > 0
      ? Math.min(6.5, openRatio * (totalHeatW / 900) * 5.2 * (rack.frontDoorType !== 'none' ? 1.25 : 0.7))
      : 0;

  // Vertical convection pass (1U -> topU): warm plume rises and compounds upward
  const units: UnitThermalSample[] = [];
  let cumulativeRiseC = 0;
  const decayPerU = isCabinet ? (roofFansEnabled ? 0.91 : 0.955) : 0.84;

  // Smoothing local heat with immediate neighbors (+/- 1U)
  const smoothedHeat = new Array<number>(totalU + 1).fill(0);
  for (let u = 1; u <= totalU; u++) {
    const prev = u > 1 ? unitHeat[u - 1] : 0;
    const next = u < totalU ? unitHeat[u + 1] : 0;
    smoothedHeat[u] = unitHeat[u] * 0.72 + (prev + next) * 0.14;
  }

  let tMaxC = ambientTempC;
  let tSumC = 0;
  let hotspotUnit = 1;

  for (let u = 1; u <= totalU; u++) {
    const localW = unitHeat[u];
    const effW = smoothedHeat[u];

    // Local self-heating delta + rising convective plume from lower units
    const localDeltaC = (effW / 46) * airflowRestrictionFactor;
    cumulativeRiseC =
      cumulativeRiseC * decayPerU + (localW / 185) * airflowRestrictionFactor;

    // Slight vertical stratification even for passive gaps near top
    const heightRatio = u / Math.max(1, totalU);
    const stratificationC =
      totalHeatW > 0 ? heightRatio * Math.min(7.5, (totalHeatW / 1200) * 3.1) * airflowRestrictionFactor : 0;

    // Empty slots allow local recirculation hotspot between active devices
    const gapRecirc = !frontOccupied[u] ? recirculationPenaltyC * 0.75 : recirculationPenaltyC * 0.45;

    const rawTemp = ambientTempC + localDeltaC + cumulativeRiseC + stratificationC + gapRecirc;
    const tempC = Number(Math.min(82, Math.max(ambientTempC, rawTemp)).toFixed(1));

    if (tempC > tMaxC) {
      tMaxC = tempC;
      hotspotUnit = u;
    }
    tSumC += tempC;

    units.push({
      unit: u,
      localHeatW: Math.round(localW),
      tempC,
      color: tempToThermalColor(tempC),
    });
  }

  const tAvgC = Number((tSumC / Math.max(1, totalU)).toFixed(1));
  const tExhaustC = units.length > 0 ? units[units.length - 1].tempC : ambientTempC;

  // Per-device temperatures (peak across device's U span + local chassis self-heating)
  const deviceSamples: Record<string, DeviceThermalSample> = {};
  for (const item of devMeta) {
    let spanMax = ambientTempC;
    for (let u = item.uMin; u <= item.uMax; u++) {
      const sample = units[u - 1];
      if (sample && sample.tempC > spanMax) spanMax = sample.tempC;
    }
    const selfBoost =
      item.heatW > 0
        ? Math.min(9.5, (item.heatW / Math.max(1, item.tpl.uHeight) / 95) * airflowRestrictionFactor)
        : 0;
    const tempC = Number(Math.min(85, spanMax + selfBoost).toFixed(1));
    if (tempC > tMaxC) {
      tMaxC = tempC;
      hotspotUnit = item.uMax;
    }
    const status: DeviceThermalSample['status'] =
      tempC >= 50 ? 'hot' : tempC >= 40 ? 'warn' : 'ok';

    deviceSamples[item.device.instanceId] = {
      deviceId: item.device.instanceId,
      label: item.device.label,
      unit: item.uMin,
      heatW: item.heatW,
      tempC,
      color: tempToThermalColor(tempC),
      status,
    };
  }

  const heatKw = Number((totalHeatW / 1000).toFixed(2));
  const heatBtuH = Math.round(totalHeatW * 3.41214);
  // Standard datacenter airflow formula for deltaT = 10C: Q (m3/h) = 3.1 * P(W) / 10
  const requiredAirflowM3h = Math.round(totalHeatW * 0.31);

  const status: RackThermalAnalysis['status'] =
    tMaxC >= 52 ? 'critical' : tMaxC >= 40 ? 'warning' : 'normal';

  const recommendations: ThermalRecommendation[] = [];

  if (isCabinet && (rack.frontDoorType === 'solid' || rack.frontDoorType === 'glass') && totalHeatW >= 350) {
    recommendations.push({
      severity: tMaxC >= 50 ? 'critical' : 'warn',
      text: `Передняя дверь (${rack.frontDoorType === 'solid' ? 'сплошная' : 'стекло'}) ограничивает приток — замените на перфорированную сетку.`,
    });
  }
  if (isCabinet && rack.rearDoorType === 'solid' && totalHeatW >= 350) {
    recommendations.push({
      severity: tMaxC >= 50 ? 'critical' : 'warn',
      text: 'Сплошная задняя дверь запирает выхлоп — используйте сетчатую заднюю дверь.',
    });
  }
  if (isCabinet && !roofFansEnabled && totalHeatW >= 250) {
    recommendations.push({
      severity: 'warn',
      text: 'Включите крышной вентиляторный модуль для принудительного отвода тепла из верхних юнитов.',
    });
  }
  if (isCabinet && openEmptyFrontUnits >= 3 && totalHeatW >= 300) {
    recommendations.push({
      severity: 'info',
      text: `Установите фальшпанели-заглушки (ФП-1.4..4.4) на ${openEmptyFrontUnits} открытых юнитов для исключения рециркуляции горячего воздуха.`,
    });
  }
  if (ambientTempC > 25) {
    recommendations.push({
      severity: 'warn',
      text: `Повышенная температура в помещении (${ambientTempC}°C) — рекомендуемый диапазон ASHRAE: 18–24°C.`,
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      severity: 'info',
      text:
        totalHeatW === 0
          ? 'В стойке нет активной тепловой нагрузки.'
          : 'Тепловой режим в пределах нормы ASHRAE. Запас по охлаждению достаточный.',
    });
  }

  return {
    ambientTempC,
    roofFansEnabled,
    tMaxC,
    tAvgC,
    tExhaustC,
    hotspotUnit,
    totalElectricalW,
    totalHeatW,
    heatKw,
    heatBtuH,
    requiredAirflowM3h,
    openEmptyFrontUnits,
    airflowRestrictionFactor,
    status,
    units,
    devices: deviceSamples,
    recommendations,
  };
}
