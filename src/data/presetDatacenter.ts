import {
  CableConnection,
  DatacenterProjectData,
  DatacenterRackEntry,
  GostSettings,
  InterRackCable,
  PlacedDevice,
  RackConfig,
} from '../types/rack';

function makeDcRackConfig(name: string, color = '#46505e'): RackConfig {
  return {
    name,
    units: 42,
    widthMm: 800,
    depthMm: 1000,
    color,
    structure: 'cabinet',
    cableRoutingMode: 'tia-942',
    showVerticalManagers: true,
    frontDoorType: 'mesh',
    rearDoorType: 'mesh',
    showSidePanels: true,
    showUnitLabels: true,
    showCables: true,
  };
}

function makeDcGost(rackName: string, docCode: string): GostSettings {
  return {
    format: 'A3-landscape',
    customScale: null,
    docCode,
    objectName: 'Машинный зал ЦОД (2×2)',
    drawingTitle: `Компоновка шкафа ${rackName}`,
    organization: 'RackForge Engineering',
    stage: 'Р',
    sheetNumber: '1',
    sheetCount: '2',
    designer: 'Инженер СКС',
    checker: 'ГИП',
    normControl: 'Н.контр.',
    approver: 'Рук. проекта',
    dateStr: new Date().toISOString().slice(0, 10),
    showFrontView: true,
    showSideView: true,
    showRearView: true,
    showDimensions: true,
    showCallouts: true,
    showSpecTable: true,
    showCables: true,
    colorCables: true,
  };
}

export function createDatacenter2x2Preset(): DatacenterProjectData {
  // === RACK 1-A: Сеть, Кросс и Ядро ===
  const r1aDevices: PlacedDevice[] = [
    { instanceId: 'r1a-odf-1', templateId: 'odf-1u', label: 'ODF-CORE-01', startUnit: 42, mountSide: 'front' },
    { instanceId: 'r1a-org-1', templateId: 'organizer-1u', label: 'Орг. 1U #1', startUnit: 41, mountSide: 'front' },
    { instanceId: 'r1a-pp-1', templateId: 'patch-24', label: 'PP-01 (Кросс)', startUnit: 40, mountSide: 'front' },
    { instanceId: 'r1a-org-2', templateId: 'organizer-1u', label: 'Орг. 1U #2', startUnit: 39, mountSide: 'front' },
    { instanceId: 'r1a-rtr-1', templateId: 'mt-ccr2116-12g', label: 'CORE-RTR-01', startUnit: 38, mountSide: 'front', mgmtIp: '10.10.0.1' },
    { instanceId: 'r1a-rtr-2', templateId: 'eltex-esr20', label: 'EDGE-FW-02', startUnit: 37, mountSide: 'front', mgmtIp: '10.10.0.2' },
    { instanceId: 'r1a-org-3', templateId: 'organizer-1u', label: 'Орг. 1U #3', startUnit: 36, mountSide: 'front' },
    { instanceId: 'r1a-sw-1', templateId: 'eltex-mes2324', label: 'CORE-SW-01 (10G)', startUnit: 35, mountSide: 'front', mgmtIp: '10.10.0.11' },
    { instanceId: 'r1a-sw-2', templateId: 'cisco-c2960x-24ts', label: 'MGMT-SW-02', startUnit: 34, mountSide: 'front', mgmtIp: '10.10.0.12' },
    { instanceId: 'r1a-sw-3', templateId: 'dlink-dgs-1510-28x', label: 'AGG-SW-03', startUnit: 33, mountSide: 'front', mgmtIp: '10.10.0.13' },
    { instanceId: 'r1a-blank-1', templateId: 'blank-4u', label: 'ФП-4.4 #1', startUnit: 24, mountSide: 'front' },
    { instanceId: 'r1a-blank-2', templateId: 'blank-4u', label: 'ФП-4.4 #2', startUnit: 20, mountSide: 'front' },
    { instanceId: 'r1a-ups-1', templateId: 'apc-srt-3000-rm', label: 'UPS-R1A', startUnit: 1, mountSide: 'front', mgmtIp: '10.10.0.201' },
    { instanceId: 'r1a-pdu-a', templateId: 'pdu-1u', label: 'PDU-R1A-A', startUnit: 30, mountSide: 'rear' },
    { instanceId: 'r1a-pdu-b', templateId: 'pdu-1u', label: 'PDU-R1A-B', startUnit: 28, mountSide: 'rear' },
  ];

  const r1aCables: CableConnection[] = [
    { id: 'c-r1a-1', fromDeviceId: 'r1a-rtr-1', fromPortId: 'sfp+-1', toDeviceId: 'r1a-sw-1', toPortId: 'te1/0/-1', type: 'fiber', color: '#06b6d4', label: 'CORE-10G-1', sag: 0.1, vlan: 'Trunk 10-99' },
    { id: 'c-r1a-2', fromDeviceId: 'r1a-rtr-2', fromPortId: 'sfp-1', toDeviceId: 'r1a-sw-3', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'WAN-OPT-1', sag: 0.1 },
    { id: 'c-r1a-3', fromDeviceId: 'r1a-pp-1', fromPortId: 'pp-1', toDeviceId: 'r1a-sw-2', toPortId: 'gi1/0/-1', type: 'utp', color: '#38bdf8', label: 'MGMT-01', sag: 0.1, vlan: 'VLAN 10' },
    { id: 'c-r1a-4', fromDeviceId: 'r1a-pp-1', fromPortId: 'pp-2', toDeviceId: 'r1a-sw-2', toPortId: 'gi1/0/-2', type: 'utp', color: '#38bdf8', label: 'MGMT-02', sag: 0.1, vlan: 'VLAN 10' },
    { id: 'c-r1a-p1', fromDeviceId: 'r1a-pdu-a', fromPortId: 'c13-1', toDeviceId: 'r1a-rtr-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-RTR1-A', sag: 0.08 },
    { id: 'c-r1a-p2', fromDeviceId: 'r1a-pdu-b', fromPortId: 'c13-1', toDeviceId: 'r1a-rtr-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-RTR1-B', sag: 0.08 },
    { id: 'c-r1a-p3', fromDeviceId: 'r1a-pdu-a', fromPortId: 'c13-2', toDeviceId: 'r1a-sw-1', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR-SW1', sag: 0.08 },
    { id: 'c-r1a-p4', fromDeviceId: 'r1a-pdu-b', fromPortId: 'c13-2', toDeviceId: 'r1a-sw-2', toPortId: 'pwr-in', type: 'power', color: '#dc2626', label: 'PWR-SW2', sag: 0.08 },
  ];

  // === RACK 2-A: Вычислительный кластер (Серверы Dell / HPE) ===
  const r2aDevices: PlacedDevice[] = [
    { instanceId: 'r2a-sw-tor', templateId: 'tplink-sg3428x', label: 'TOR-R2A (10G)', startUnit: 42, mountSide: 'front', mgmtIp: '10.10.0.21' },
    { instanceId: 'r2a-org-1', templateId: 'organizer-1u', label: 'Орг. 1U', startUnit: 41, mountSide: 'front' },
    { instanceId: 'r2a-srv-1', templateId: 'dell-r650', label: 'VM-NODE-01', startUnit: 30, mountSide: 'front', mgmtIp: '10.10.1.101' },
    { instanceId: 'r2a-srv-2', templateId: 'dell-r650', label: 'VM-NODE-02', startUnit: 29, mountSide: 'front', mgmtIp: '10.10.1.102' },
    { instanceId: 'r2a-srv-3', templateId: 'dell-r650', label: 'VM-NODE-03', startUnit: 28, mountSide: 'front', mgmtIp: '10.10.1.103' },
    { instanceId: 'r2a-srv-4', templateId: 'dell-r650', label: 'VM-NODE-04', startUnit: 27, mountSide: 'front', mgmtIp: '10.10.1.104' },
    { instanceId: 'r2a-hpe-1', templateId: 'hpe-dl380-g11', label: 'DB-SRV-01', startUnit: 20, mountSide: 'front', mgmtIp: '10.10.1.111' },
    { instanceId: 'r2a-hpe-2', templateId: 'hpe-dl380-g11', label: 'DB-SRV-02', startUnit: 18, mountSide: 'front', mgmtIp: '10.10.1.112' },
    { instanceId: 'r2a-hpe-3', templateId: 'hpe-dl380-g11', label: 'APP-SRV-03', startUnit: 16, mountSide: 'front', mgmtIp: '10.10.1.113' },
    { instanceId: 'r2a-ups-1', templateId: 'ippon-innova-rt-3000', label: 'UPS-R2A', startUnit: 1, mountSide: 'front', mgmtIp: '10.10.0.202' },
    { instanceId: 'r2a-pdu-a', templateId: 'pdu-1u', label: 'PDU-R2A-A', startUnit: 25, mountSide: 'rear' },
    { instanceId: 'r2a-pdu-b', templateId: 'pdu-1u', label: 'PDU-R2A-B', startUnit: 23, mountSide: 'rear' },
  ];

  const r2aCables: CableConnection[] = [
    { id: 'c-r2a-p1', fromDeviceId: 'r2a-pdu-a', fromPortId: 'c13-1', toDeviceId: 'r2a-srv-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-VM1-A', sag: 0.08 },
    { id: 'c-r2a-p2', fromDeviceId: 'r2a-pdu-b', fromPortId: 'c13-1', toDeviceId: 'r2a-srv-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-VM1-B', sag: 0.08 },
    { id: 'c-r2a-p3', fromDeviceId: 'r2a-pdu-a', fromPortId: 'c13-2', toDeviceId: 'r2a-hpe-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-DB1-A', sag: 0.08 },
    { id: 'c-r2a-p4', fromDeviceId: 'r2a-pdu-b', fromPortId: 'c13-2', toDeviceId: 'r2a-hpe-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-DB1-B', sag: 0.08 },
    { id: 'c-r2a-p5', fromDeviceId: 'r2a-pdu-a', fromPortId: 'c13-3', toDeviceId: 'r2a-sw-tor', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR-TOR2A', sag: 0.08 },
  ];

  // === RACK 1-B: СХД и Видеонаблюдение (Ряд B, напротив R1-A) ===
  const r1bDevices: PlacedDevice[] = [
    { instanceId: 'r1b-odf-1', templateId: 'odf-1u', label: 'ODF-R1B', startUnit: 42, mountSide: 'front' },
    { instanceId: 'r1b-sw-tor', templateId: 'huawei-s5735-l24p4s', label: 'TOR-R1B (PoE)', startUnit: 41, mountSide: 'front', mgmtIp: '10.10.0.31' },
    { instanceId: 'r1b-org-1', templateId: 'organizer-1u', label: 'Орг. 1U', startUnit: 40, mountSide: 'front' },
    { instanceId: 'r1b-nvr-1', templateId: 'hikvision-ds7732ni', label: 'NVR-HIK-01', startUnit: 26, mountSide: 'front', mgmtIp: '10.10.20.11' },
    { instanceId: 'r1b-nvr-2', templateId: 'hikvision-ds7732ni', label: 'NVR-HIK-02', startUnit: 24, mountSide: 'front', mgmtIp: '10.10.20.12' },
    { instanceId: 'r1b-nvr-3', templateId: 'dahua-nvr5432', label: 'NVR-DAH-03', startUnit: 22, mountSide: 'front', mgmtIp: '10.10.20.13' },
    { instanceId: 'r1b-san-1', templateId: 'server-2u', label: 'SAN-ARCH-01', startUnit: 14, mountSide: 'front', mgmtIp: '10.10.20.51' },
    { instanceId: 'r1b-san-2', templateId: 'server-2u', label: 'SAN-ARCH-02', startUnit: 12, mountSide: 'front', mgmtIp: '10.10.20.52' },
    { instanceId: 'r1b-ups-1', templateId: 'bastion-skat-3000-rack', label: 'UPS-R1B', startUnit: 1, mountSide: 'front', mgmtIp: '10.10.0.203' },
    { instanceId: 'r1b-pdu-a', templateId: 'pdu-1u', label: 'PDU-R1B-A', startUnit: 20, mountSide: 'rear' },
    { instanceId: 'r1b-pdu-b', templateId: 'pdu-1u', label: 'PDU-R1B-B', startUnit: 18, mountSide: 'rear' },
  ];

  const r1bCables: CableConnection[] = [
    { id: 'c-r1b-p1', fromDeviceId: 'r1b-pdu-a', fromPortId: 'c13-1', toDeviceId: 'r1b-san-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-SAN1-A', sag: 0.08 },
    { id: 'c-r1b-p2', fromDeviceId: 'r1b-pdu-b', fromPortId: 'c13-1', toDeviceId: 'r1b-san-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-SAN1-B', sag: 0.08 },
    { id: 'c-r1b-p3', fromDeviceId: 'r1b-pdu-a', fromPortId: 'c13-2', toDeviceId: 'r1b-nvr-1', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'PWR-NVR1', sag: 0.08 },
    { id: 'c-r1b-p4', fromDeviceId: 'r1b-pdu-b', fromPortId: 'c13-2', toDeviceId: 'r1b-sw-tor', toPortId: 'pwr-in', type: 'power', color: '#dc2626', label: 'PWR-TOR1B', sag: 0.08 },
  ];

  // === RACK 2-B: Доступ, Мониторинг и Резерв ИБП (Ряд B, напротив R2-A) ===
  const r2bDevices: PlacedDevice[] = [
    { instanceId: 'r2b-pp-1', templateId: 'patch-24', label: 'PP-R2B-01', startUnit: 42, mountSide: 'front' },
    { instanceId: 'r2b-org-1', templateId: 'organizer-1u', label: 'Орг. 1U', startUnit: 41, mountSide: 'front' },
    { instanceId: 'r2b-sw-1', templateId: 'dlink-dgs-1210-28mp', label: 'ACC-R2B-PoE', startUnit: 40, mountSide: 'front', mgmtIp: '10.10.0.41' },
    { instanceId: 'r2b-srv-1', templateId: 'server-1u', label: 'MON-ZABBIX-01', startUnit: 28, mountSide: 'front', mgmtIp: '10.10.5.10' },
    { instanceId: 'r2b-srv-2', templateId: 'server-1u', label: 'AD-DC-02', startUnit: 27, mountSide: 'front', mgmtIp: '10.10.5.11' },
    { instanceId: 'r2b-blank-1', templateId: 'blank-4u', label: 'ФП-4.4', startUnit: 16, mountSide: 'front' },
    { instanceId: 'r2b-ups-3', templateId: 'bastion-skat-3000-rack', label: 'UPS-BATT-03', startUnit: 5, mountSide: 'front' },
    { instanceId: 'r2b-ups-2', templateId: 'ippon-innova-rt-3000', label: 'UPS-MAIN-02', startUnit: 3, mountSide: 'front' },
    { instanceId: 'r2b-ups-1', templateId: 'apc-srt-3000-rm', label: 'UPS-MAIN-01', startUnit: 1, mountSide: 'front', mgmtIp: '10.10.0.204' },
    { instanceId: 'r2b-pdu-a', templateId: 'pdu-1u', label: 'PDU-R2B-A', startUnit: 22, mountSide: 'rear' },
    { instanceId: 'r2b-pdu-b', templateId: 'pdu-1u', label: 'PDU-R2B-B', startUnit: 20, mountSide: 'rear' },
  ];

  const r2bCables: CableConnection[] = [
    { id: 'c-r2b-1', fromDeviceId: 'r2b-pp-1', fromPortId: 'pp-1', toDeviceId: 'r2b-sw-1', toPortId: 'poe-1', type: 'utp', color: '#22c55e', label: 'POE-CAM-1', sag: 0.1 },
    { id: 'c-r2b-2', fromDeviceId: 'r2b-pp-1', fromPortId: 'pp-2', toDeviceId: 'r2b-sw-1', toPortId: 'poe-2', type: 'utp', color: '#22c55e', label: 'POE-CAM-2', sag: 0.1 },
    { id: 'c-r2b-p1', fromDeviceId: 'r2b-pdu-a', fromPortId: 'c13-1', toDeviceId: 'r2b-srv-1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'PWR-MON-A', sag: 0.08 },
    { id: 'c-r2b-p2', fromDeviceId: 'r2b-pdu-b', fromPortId: 'c13-1', toDeviceId: 'r2b-srv-1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'PWR-MON-B', sag: 0.08 },
  ];

  const racks: DatacenterRackEntry[] = [
    {
      id: 'dc-r1a',
      code: 'R1-A',
      row: 'A',
      rack: makeDcRackConfig('R1-A · Ядро и Оптика'),
      devices: r1aDevices,
      cables: r1aCables,
      gost: makeDcGost('R1-A', 'РФ-ЦОД-R1A'),
    },
    {
      id: 'dc-r2a',
      code: 'R2-A',
      row: 'A',
      rack: makeDcRackConfig('R2-A · Серверы VM / БД'),
      devices: r2aDevices,
      cables: r2aCables,
      gost: makeDcGost('R2-A', 'РФ-ЦОД-R2A'),
    },
    {
      id: 'dc-r1b',
      code: 'R1-B',
      row: 'B',
      rack: makeDcRackConfig('R1-B · СХД и Видео NVR'),
      devices: r1bDevices,
      cables: r1bCables,
      gost: makeDcGost('R1-B', 'РФ-ЦОД-R1B'),
    },
    {
      id: 'dc-r2b',
      code: 'R2-B',
      row: 'B',
      rack: makeDcRackConfig('R2-B · Доступ и ИБП'),
      devices: r2bDevices,
      cables: r2bCables,
      gost: makeDcGost('R2-B', 'РФ-ЦОД-R2B'),
    },
  ];

  // Inter-rack overhead trunk cables (data/fiber over front tray + power over rear tray)
  const links: InterRackCable[] = [
    {
      id: 'dc-lnk-1',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-sw-1',
      fromPortId: 'te1/0/-2',
      toRackId: 'dc-r2a',
      toDeviceId: 'r2a-sw-tor',
      toPortId: 'sfp+-1',
      type: 'fiber',
      color: '#06b6d4',
      label: 'TRUNK-10G-R1A-R2A-1',
      vlan: 'Trunk 10-99',
    },
    {
      id: 'dc-lnk-2',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-sw-1',
      fromPortId: 'te1/0/-3',
      toRackId: 'dc-r2a',
      toDeviceId: 'r2a-sw-tor',
      toPortId: 'sfp+-2',
      type: 'fiber',
      color: '#06b6d4',
      label: 'TRUNK-10G-R1A-R2A-2',
      vlan: 'Trunk 10-99 (LACP)',
    },
    {
      id: 'dc-lnk-3',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-odf-1',
      fromPortId: 'lc-1',
      toRackId: 'dc-r1b',
      toDeviceId: 'r1b-odf-1',
      toPortId: 'lc-1',
      type: 'fiber',
      color: '#facc15',
      label: 'OPT-MAIN-A-TO-B-1',
      vlan: 'OS2 Trunk',
    },
    {
      id: 'dc-lnk-4',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-odf-1',
      fromPortId: 'lc-2',
      toRackId: 'dc-r1b',
      toDeviceId: 'r1b-odf-1',
      toPortId: 'lc-2',
      type: 'fiber',
      color: '#facc15',
      label: 'OPT-MAIN-A-TO-B-2',
      vlan: 'OS2 Backup',
    },
    {
      id: 'dc-lnk-5',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-sw-3',
      fromPortId: 'sfp-2',
      toRackId: 'dc-r2b',
      toDeviceId: 'r2b-sw-1',
      toPortId: 'sfp-1',
      type: 'fiber',
      color: '#ec4899',
      label: 'UPLINK-R1A-R2B',
      vlan: 'VLAN 10,20,30',
    },
    {
      id: 'dc-lnk-6',
      fromRackId: 'dc-r1b',
      fromDeviceId: 'r1b-sw-tor',
      fromPortId: 'sfp-1',
      toRackId: 'dc-r2b',
      toDeviceId: 'r2b-sw-1',
      toPortId: 'sfp-2',
      type: 'fiber',
      color: '#06b6d4',
      label: 'RING-R1B-R2B',
      vlan: 'VLAN 20 (CCTV)',
    },
    {
      id: 'dc-lnk-7',
      fromRackId: 'dc-r1a',
      fromDeviceId: 'r1a-sw-2',
      fromPortId: 'gi1/0/-10',
      toRackId: 'dc-r2a',
      toDeviceId: 'r2a-sw-tor',
      toPortId: 'eth-1',
      type: 'utp',
      color: '#38bdf8',
      label: 'MGMT-OOB-R2A',
      vlan: 'VLAN 10',
    },
    {
      id: 'dc-lnk-8',
      fromRackId: 'dc-r2b',
      fromDeviceId: 'r2b-ups-1',
      fromPortId: 'out-1',
      toRackId: 'dc-r1b',
      toDeviceId: 'r1b-pdu-b',
      toPortId: 'pwr-in',
      type: 'power',
      color: '#dc2626',
      label: 'FEED-B-R2B-R1B',
    },
    {
      id: 'dc-lnk-9',
      fromRackId: 'dc-r2b',
      fromDeviceId: 'r2b-ups-2',
      fromPortId: 'out-1',
      toRackId: 'dc-r2a',
      toDeviceId: 'r2a-pdu-b',
      toPortId: 'pwr-in',
      type: 'power',
      color: '#f59e0b',
      label: 'FEED-B-R2B-R2A',
    },
  ];

  return {
    config: {
      name: 'Машинный зал ЦОД (2×2)',
      layout: 'cold-aisle',
      aisleWidthMm: 1200,
      rackGapMm: 40,
      showOverheadTrays: true,
      showRaisedFloor: true,
    },
    racks,
    links,
    activeRackId: 'dc-r1a',
  };
}
