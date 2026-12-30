import { DEVICE_CATALOG_MAP, resolveDeviceTemplate } from '../data/catalog';
import {
  type CablePaletteKey,
  type CustomFloorplanDeviceSpec,
  useWorkspacePrefsStore,
} from '../store/useWorkspacePrefsStore';
import {
  CableConnection,
  DeviceTemplate,
  PlacedDevice,
  PortSpec,
  RackConfig,
  RackIncomingLine,
  TrunkLineCategory,
} from '../types/rack';

export const TRUNK_CATEGORY_META: Record<
  TrunkLineCategory,
  { label: string; shortLabel: string; color: string; medium: 'utp' | 'fiber' }
> = {
  lan: { label: 'Розетки RJ-45 (LAN)', shortLabel: 'LAN', color: '#ffffff', medium: 'utp' },
  cctv: { label: 'IP-камеры (Видеонабл.)', shortLabel: 'Камеры', color: '#2563eb', medium: 'utp' },
  wifi: { label: 'Точки доступа Wi-Fi', shortLabel: 'Wi-Fi', color: '#16a34a', medium: 'utp' },
  skud: { label: 'СКУД и прочие линии', shortLabel: 'СКУД', color: '#0f172a', medium: 'utp' },
  intercom: { label: 'Домофония', shortLabel: 'Домоф.', color: '#9333ea', medium: 'utp' },
  custom: { label: 'Кастомные устройства', shortLabel: 'Свои', color: '#ec4899', medium: 'utp' },
  fiber: { label: 'Оптика (Магистраль)', shortLabel: 'Оптика', color: '#f97316', medium: 'fiber' },
};

/** Resolves live color for a trunk line using the user's Cable Palette & Custom Devices settings */
export function resolveLiveTrunkLineColor(
  line: Pick<RackIncomingLine, 'category' | 'color' | 'customTypeId'>,
  paletteOverride?: Record<CablePaletteKey, string>,
  customDevicesOverride?: CustomFloorplanDeviceSpec[]
): string {
  const prefs = useWorkspacePrefsStore.getState();
  const palette = paletteOverride ?? prefs.cablePalette;
  const customDevs = customDevicesOverride ?? prefs.customFloorplanDevices;
  if (line.category === 'custom') {
    const spec = line.customTypeId
      ? customDevs.find((d) => d.id === line.customTypeId)
      : undefined;
    return spec?.color ?? line.color ?? '#ec4899';
  }
  return palette[line.category as CablePaletteKey] ?? line.color ?? TRUNK_CATEGORY_META[line.category].color;
}

export function isPatchPanelTemplate(tpl: DeviceTemplate | null | undefined): boolean {
  if (!tpl) return false;
  return tpl.visualStyle === 'patch-panel' || tpl.visualStyle === 'odf';
}

export function isPortCompatibleWithIncomingLine(
  port: PortSpec,
  line: RackIncomingLine
): boolean {
  if (line.medium === 'fiber') {
    return port.kind === 'fiber-lc' || port.kind === 'sfp';
  }
  return port.kind === 'rj45';
}

export function getPatchPortTermination(
  incomingLines: RackIncomingLine[],
  deviceId: string,
  portId: string
): RackIncomingLine | null {
  return (
    incomingLines.find(
      (ln) => ln.patchPanelId === deviceId && ln.patchPortId === portId
    ) ?? null
  );
}

export function getPatchPortFrontCable(
  cables: CableConnection[],
  deviceId: string,
  portId: string
): CableConnection | null {
  return (
    cables.find(
      (c) =>
        (c.fromDeviceId === deviceId && c.fromPortId === portId) ||
        (c.toDeviceId === deviceId && c.toPortId === portId)
    ) ?? null
  );
}

export type PatchPortChainStatus =
  | 'complete'
  | 'unpatched-front'
  | 'empty-rear'
  | 'free';

export interface EndToEndPortTrace {
  patchPanelId: string;
  patchPanelLabel: string;
  patchPortId: string;
  patchPortLabel: string;
  incomingLine: RackIncomingLine | null;
  frontCable: CableConnection | null;
  peerDevice: PlacedDevice | null;
  peerTemplate: DeviceTemplate | null;
  peerPort: PortSpec | null;
  status: PatchPortChainStatus;
  poeWarning?: string;
  lengthWarning?: string;
  /** Estimated total channel length (horizontal + 1m patch cord + 3m workstation cord) */
  totalChannelM?: number;
}

/**
 * Traces the complete end-to-end physical channel through a patch panel / ODF port:
 * Active Switch/Router Port <-> Front Patch Cord <-> Patch Panel Port <-> Rear IDC/Splice <-> 2D-Plan Endpoint.
 */
export function tracePatchPortEndToEnd(
  patchPanel: PlacedDevice,
  port: PortSpec,
  devices: PlacedDevice[],
  cables: CableConnection[],
  incomingLines: RackIncomingLine[]
): EndToEndPortTrace {
  const incomingLine = getPatchPortTermination(incomingLines, patchPanel.instanceId, port.id);
  const frontCable = getPatchPortFrontCable(cables, patchPanel.instanceId, port.id);

  let peerDevice: PlacedDevice | null = null;
  let peerTemplate: DeviceTemplate | null = null;
  let peerPort: PortSpec | null = null;

  if (frontCable) {
    const isFrom =
      frontCable.fromDeviceId === patchPanel.instanceId && frontCable.fromPortId === port.id;
    const peerId = isFrom ? frontCable.toDeviceId : frontCable.fromDeviceId;
    const peerPortId = isFrom ? frontCable.toPortId : frontCable.fromPortId;
    peerDevice = devices.find((d) => d.instanceId === peerId) ?? null;
    peerTemplate = peerDevice ? resolveDeviceTemplate(peerDevice) ?? null : null;
    peerPort = peerTemplate?.ports.find((p) => p.id === peerPortId) ?? null;
  }

  let status: PatchPortChainStatus = 'free';
  if (incomingLine && frontCable) status = 'complete';
  else if (incomingLine && !frontCable) status = 'unpatched-front';
  else if (!incomingLine && frontCable) status = 'empty-rear';

  let poeWarning: string | undefined;
  if (incomingLine && (incomingLine.poeW ?? 0) > 0 && peerDevice && peerTemplate) {
    const isPeerSwitchOrRouter =
      peerTemplate.category === 'switches' || peerTemplate.category === 'routers';
    if (isPeerSwitchOrRouter && !peerTemplate.hasPoe) {
      poeWarning = `Требуется PoE (${incomingLine.poeW} Вт), но «${peerDevice.label}» без PoE`;
    }
  }

  let totalChannelM: number | undefined;
  let lengthWarning: string | undefined;
  if (incomingLine) {
    // Standard TIA-568 permanent link (<=90m) + patch cords (~5m) <= 100m for copper UTP
    const patchAllowance = frontCable ? 5 : 3;
    totalChannelM = Number((incomingLine.lengthM + patchAllowance).toFixed(1));
    if (incomingLine.medium === 'utp' && totalChannelM > 100) {
      lengthWarning = `Превышен лимит TIA-568 (100 м для UTP): ${totalChannelM} м`;
    } else if (incomingLine.medium === 'utp' && incomingLine.lengthM > 90) {
      lengthWarning = `Стационарная линия > 90 м (${incomingLine.lengthM} м)`;
    }
  }

  return {
    patchPanelId: patchPanel.instanceId,
    patchPanelLabel: patchPanel.label,
    patchPortId: port.id,
    patchPortLabel: port.label,
    incomingLine,
    frontCable,
    peerDevice,
    peerTemplate,
    peerPort,
    status,
    poeWarning,
    lengthWarning,
    totalChannelM,
  };
}

/**
 * Reverse lookup: given an active device port (e.g. SW-POE-01 / poe-5), resolves whether it goes
 * through a patch panel to a real 2D-plan endpoint.
 */
export function traceActivePortToEndpoint(
  deviceId: string,
  portId: string,
  devices: PlacedDevice[],
  cables: CableConnection[],
  incomingLines: RackIncomingLine[]
): EndToEndPortTrace | null {
  const cab = getPatchPortFrontCable(cables, deviceId, portId);
  if (!cab) return null;
  const isFrom = cab.fromDeviceId === deviceId && cab.fromPortId === portId;
  const otherDevId = isFrom ? cab.toDeviceId : cab.fromDeviceId;
  const otherPortId = isFrom ? cab.toPortId : cab.fromPortId;
  const otherDev = devices.find((d) => d.instanceId === otherDevId);
  const otherTpl = otherDev ? resolveDeviceTemplate(otherDev) : null;
  if (!otherDev || !isPatchPanelTemplate(otherTpl)) return null;
  const otherPort = otherTpl!.ports.find((p) => p.id === otherPortId);
  if (!otherPort) return null;
  return tracePatchPortEndToEnd(otherDev, otherPort, devices, cables, incomingLines);
}

/** Summarizes termination status for a single FloorplanRoute / FloorplanItem across a nested rack */
export function resolveFloorplanLineRackStatus(
  routeId: string,
  itemId: string,
  nestedDevices: PlacedDevice[],
  nestedCables: CableConnection[],
  nestedIncoming: RackIncomingLine[]
): {
  terminated: boolean;
  patchedToSwitch: boolean;
  summary: string;
} {
  const line =
    nestedIncoming.find((ln) => ln.floorplanRouteId === routeId) ??
    nestedIncoming.find((ln) => ln.floorplanItemId === itemId);
  if (!line || !line.patchPanelId || !line.patchPortId) {
    return {
      terminated: false,
      patchedToSwitch: false,
      summary: 'В косе шкафа (не расшита)',
    };
  }
  const panel = nestedDevices.find((d) => d.instanceId === line.patchPanelId);
  const panelTpl = panel ? resolveDeviceTemplate(panel) : null;
  const port = panelTpl?.ports.find((p) => p.id === line.patchPortId);
  if (!panel || !port) {
    return {
      terminated: false,
      patchedToSwitch: false,
      summary: 'В косе шкафа (не расшита)',
    };
  }
  const trace = tracePatchPortEndToEnd(panel, port, nestedDevices, nestedCables, nestedIncoming);
  if (trace.peerDevice && trace.peerPort) {
    return {
      terminated: true,
      patchedToSwitch: true,
      summary: `${panel.label} (${port.label}) -> ${trace.peerDevice.label} (${trace.peerPort.label})`,
    };
  }
  return {
    terminated: true,
    patchedToSwitch: false,
    summary: `Расшита: ${panel.label} (${port.label}) — без патч-корда`,
  };
}

interface PlannedPatchPanelChunk {
  templateId: 'patch-24' | 'patch-48' | 'odf-1u';
  uHeight: number;
  capacity: number;
  label: string;
  lines: RackIncomingLine[];
}

function splitIntoPatchPanelChunks(
  lines: RackIncomingLine[],
  basePrefix: string
): PlannedPatchPanelChunk[] {
  if (lines.length === 0) return [];
  const chunks: PlannedPatchPanelChunk[] = [];
  let cursor = 0;
  let idx = 1;
  while (cursor < lines.length) {
    const rem = lines.length - cursor;
    const use48 = rem > 24;
    const cap = use48 ? 48 : 24;
    const slice = lines.slice(cursor, cursor + cap);
    chunks.push({
      templateId: use48 ? 'patch-48' : 'patch-24',
      uHeight: use48 ? 2 : 1,
      capacity: cap,
      label: `${basePrefix}-${String(idx).padStart(2, '0')}`,
      lines: slice,
    });
    cursor += slice.length;
    idx++;
  }
  return chunks;
}

/**
 * Automatically selects, places (top-down in free rack units), and terminates Patch Panels (24p / 48p)
 * and ODFs for all unterminated incoming lines from the 2D floorplan:
 * - Does NOT auto-place switches, routers, servers, or UPS — patch panels / ODFs only!
 * - Keeps subsystems separated by panel (LAN / Wi-Fi / CCTV / SKUD+Intercom).
 * - Smart consolidation rule: if SKUD + Intercom lines fit completely into the remaining free ports
 *   of the last CCTV patch panel, they share that panel instead of wasting an extra panel!
 */
export function buildRackPatchPanelsFromIncoming(
  rack: RackConfig,
  existingDevices: PlacedDevice[],
  incomingLines: RackIncomingLine[]
): {
  addedDevices: PlacedDevice[];
  updatedIncomingLines: RackIncomingLine[];
  placedPanelCount: number;
  terminatedCount: number;
  totalCandidates: number;
  skippedPanels: number;
} {
  const candidates = incomingLines.filter((ln) => !ln.patchPanelId);
  if (candidates.length === 0) {
    return {
      addedDevices: [],
      updatedIncomingLines: incomingLines,
      placedPanelCount: 0,
      terminatedCount: 0,
      totalCandidates: 0,
      skippedPanels: 0,
    };
  }

  const sortByLabelKeepingPairs = (a: RackIncomingLine, b: RackIncomingLine) => {
    const ga = a.splitPairGroupId ?? a.id;
    const gb = b.splitPairGroupId ?? b.id;
    if (ga === gb) {
      return (a.splitMode === 'split-B' ? 1 : 0) - (b.splitMode === 'split-B' ? 1 : 0);
    }
    return a.label.localeCompare(b.label, 'ru', { numeric: true });
  };

  const fiberLines = candidates
    .filter((ln) => ln.medium === 'fiber' || ln.category === 'fiber')
    .sort(sortByLabelKeepingPairs);
  const lanLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'lan')
    .sort(sortByLabelKeepingPairs);
  const wifiLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'wifi')
    .sort(sortByLabelKeepingPairs);
  const cctvLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'cctv')
    .sort(sortByLabelKeepingPairs);
  const skudLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'skud')
    .sort(sortByLabelKeepingPairs);
  const intercomLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'intercom')
    .sort(sortByLabelKeepingPairs);
  const customLines = candidates
    .filter((ln) => ln.medium !== 'fiber' && ln.category === 'custom')
    .sort(sortByLabelKeepingPairs);
  const accessLines = [...skudLines, ...intercomLines];

  // ODF chunks (24 LC ports each, 1U)
  const odfChunks: PlannedPatchPanelChunk[] = [];
  for (let i = 0, idx = 1; i < fiberLines.length; i += 24, idx++) {
    odfChunks.push({
      templateId: 'odf-1u',
      uHeight: 1,
      capacity: 24,
      label: `ODF-${String(idx).padStart(2, '0')}`,
      lines: fiberLines.slice(i, i + 24),
    });
  }

  const lanChunks = splitIntoPatchPanelChunks(lanLines, 'PP-LAN');
  const wifiChunks = splitIntoPatchPanelChunks(wifiLines, 'PP-WIFI');
  const cctvChunks = splitIntoPatchPanelChunks(cctvLines, 'PP-CCTV');
  let accessChunks: PlannedPatchPanelChunk[] = [];

  if (accessLines.length > 0) {
    const hasSkud = skudLines.length > 0;
    const hasIntercom = intercomLines.length > 0;
    const accessSuffix =
      hasSkud && hasIntercom ? 'СКУД/ДОМ' : hasIntercom ? 'ДОМ' : 'СКУД';

    // Consolidate SKUD + Intercom into the tail of the last CCTV patch panel if they fit completely!
    const lastCctv = cctvChunks.length > 0 ? cctvChunks[cctvChunks.length - 1] : null;
    const freeInLastCctv = lastCctv ? lastCctv.capacity - lastCctv.lines.length : 0;

    if (lastCctv && accessLines.length <= freeInLastCctv) {
      lastCctv.lines = [...lastCctv.lines, ...accessLines];
      lastCctv.label = `${lastCctv.label}/${accessSuffix}`;
    } else {
      accessChunks = splitIntoPatchPanelChunks(accessLines, `PP-${accessSuffix}`);
    }
  }

  // Group custom device lines by customTypePrefix (consolidating into last access/CCTV panel if small & fits)
  const customChunks: PlannedPatchPanelChunk[] = [];
  if (customLines.length > 0) {
    const byPrefix = new Map<string, RackIncomingLine[]>();
    for (const ln of customLines) {
      const pfx = (ln.customTypePrefix || 'УСТ').toUpperCase();
      const arr = byPrefix.get(pfx) ?? [];
      arr.push(ln);
      byPrefix.set(pfx, arr);
    }
    for (const [pfx, group] of byPrefix.entries()) {
      const tailHost =
        accessChunks[accessChunks.length - 1] ?? cctvChunks[cctvChunks.length - 1] ?? null;
      if (tailHost && group.length <= tailHost.capacity - tailHost.lines.length) {
        tailHost.lines = [...tailHost.lines, ...group];
        tailHost.label = `${tailHost.label}/${pfx}`;
      } else {
        customChunks.push(...splitIntoPatchPanelChunks(group, `PP-${pfx}`));
      }
    }
  }

  const allPlanned = [
    ...odfChunks,
    ...lanChunks,
    ...wifiChunks,
    ...cctvChunks,
    ...accessChunks,
    ...customChunks,
  ];

  // Track occupied front rack units (1..rack.units)
  const occupiedFrontU = new Set<number>();
  for (const d of existingDevices) {
    if (d.mountSide === 'rear' || d.shelfId || d.surface) continue;
    const tpl = resolveDeviceTemplate(d);
    const h = tpl?.uHeight ?? 1;
    for (let u = d.startUnit; u < d.startUnit + h; u++) {
      occupiedFrontU.add(u);
    }
  }

  const findTopFreeUnit = (uHeight: number): number | null => {
    for (let topU = rack.units; topU >= uHeight; topU--) {
      const startU = topU - uHeight + 1;
      let free = true;
      for (let u = startU; u <= topU; u++) {
        if (occupiedFrontU.has(u)) {
          free = false;
          break;
        }
      }
      if (free) return startU;
    }
    return null;
  };

  const addedDevices: PlacedDevice[] = [];
  const assignments = new Map<string, { panelId: string; portId: string }>();
  let skippedPanels = 0;
  const stamp = Date.now().toString(36);

  allPlanned.forEach((chunk, cIdx) => {
    const startUnit = findTopFreeUnit(chunk.uHeight);
    if (startUnit === null) {
      skippedPanels++;
      return;
    }
    for (let u = startUnit; u < startUnit + chunk.uHeight; u++) {
      occupiedFrontU.add(u);
    }
    const devId = `auto-pp-${stamp}-${cIdx}`;
    addedDevices.push({
      instanceId: devId,
      templateId: chunk.templateId,
      label: chunk.label,
      startUnit,
      mountSide: 'front',
      patchBundleSide: 'split',
    });

    const tpl = DEVICE_CATALOG_MAP[chunk.templateId];
    const ports = tpl?.ports ?? [];
    chunk.lines.forEach((ln, pIdx) => {
      const port = ports[pIdx];
      if (!port) return;
      assignments.set(ln.id, { panelId: devId, portId: port.id });
    });
  });

  const updatedIncomingLines = incomingLines.map((ln) => {
    const asg = assignments.get(ln.id);
    return asg ? { ...ln, patchPanelId: asg.panelId, patchPortId: asg.portId } : ln;
  });

  return {
    addedDevices,
    updatedIncomingLines,
    placedPanelCount: addedDevices.length,
    terminatedCount: assignments.size,
    totalCandidates: candidates.length,
    skippedPanels,
  };
}
