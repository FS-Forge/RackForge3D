import { CableConnection, PlacedDevice, RackConfig } from '../types/rack';

export const FULL_47U_RACK: RackConfig = {
  name: 'ЦОД-Шкаф 47U (Полная загрузка)',
  units: 47,
  widthMm: 800,
  depthMm: 1000,
  color: '#cfd4d8',
  structure: 'cabinet',
  cableRoutingMode: 'tia-942',
  showVerticalManagers: true,
  frontDoorType: 'none',
  rearDoorType: 'none',
  showSidePanels: false,
  showUnitLabels: true,
  showCables: true,
};

export const FULL_47U_DEVICES: PlacedDevice[] = [
  // Top Optics & Core Routing / Aggregation (47U..41U)
  { instanceId: 'f47-odf', templateId: 'odf-1u', label: 'ODF-01 (Оптика)', startUnit: 47, mountSide: 'front' },
  { instanceId: 'f47-org1', templateId: 'organizer-1u', label: 'Органайзер 1U #1', startUnit: 46, mountSide: 'front' },
  { instanceId: 'f47-core', templateId: 'mt-crs326-24s', label: 'CORE-SW-01 (CRS326)', startUnit: 45, mountSide: 'front' },
  { instanceId: 'f47-org2', templateId: 'organizer-1u', label: 'Органайзер 1U #2', startUnit: 44, mountSide: 'front' },
  { instanceId: 'f47-rtr1', templateId: 'mt-ccr2116-12g', label: 'RTR-CORE-01 (CCR2116)', startUnit: 43, mountSide: 'front' },
  { instanceId: 'f47-rtr2', templateId: 'mt-ccr2004-16g', label: 'RTR-RESV-02 (CCR2004)', startUnit: 42, mountSide: 'front' },
  { instanceId: 'f47-org3', templateId: 'organizer-1u', label: 'Органайзер 1U #3', startUnit: 41, mountSide: 'front' },

  // Access Switching + Patch Panels + Organizers (40U..28U)
  { instanceId: 'f47-pp1', templateId: 'patch-24', label: 'PP-01 (Этаж 1)', startUnit: 40, mountSide: 'front' },
  { instanceId: 'f47-sw1', templateId: 'dlink-dgs-1210-28mp', label: 'SW-DL-01 (PoE 370W)', startUnit: 39, mountSide: 'front' },
  { instanceId: 'f47-org4', templateId: 'organizer-1u', label: 'Органайзер 1U #4', startUnit: 38, mountSide: 'front' },

  { instanceId: 'f47-pp2', templateId: 'patch-24', label: 'PP-02 (Этаж 2)', startUnit: 37, mountSide: 'front' },
  { instanceId: 'f47-sw2', templateId: 'dlink-dgs-1210-28p', label: 'SW-DL-02 (PoE 193W)', startUnit: 36, mountSide: 'front' },
  { instanceId: 'f47-org5', templateId: 'organizer-1u', label: 'Органайзер 1U #5', startUnit: 35, mountSide: 'front' },

  { instanceId: 'f47-pp3', templateId: 'patch-24', label: 'PP-03 (Офис LAN)', startUnit: 34, mountSide: 'front' },
  { instanceId: 'f47-sw3', templateId: 'dlink-dgs-1210-28', label: 'SW-DL-03 (L2 LAN)', startUnit: 33, mountSide: 'front' },
  { instanceId: 'f47-org6', templateId: 'organizer-1u', label: 'Органайзер 1U #6', startUnit: 32, mountSide: 'front' },

  { instanceId: 'f47-pp4', templateId: 'patch-24', label: 'PP-04 (Камеры CCTV)', startUnit: 31, mountSide: 'front' },
  { instanceId: 'f47-sw4', templateId: 'mt-crs328-24p', label: 'SW-MT-04 (CRS328 PoE)', startUnit: 30, mountSide: 'front' },
  { instanceId: 'f47-org7', templateId: 'organizer-1u', label: 'Органайзер 1U #7', startUnit: 29, mountSide: 'front' },

  { instanceId: 'f47-sw5', templateId: 'dlink-dgs-1510-28x', label: 'SW-SRV-05 (10G L2+)', startUnit: 28, mountSide: 'front' },

  // Cantilever Shelf + Desktop Equipment (27U)
  { instanceId: 'f47-shelf', templateId: 'shelf-1u', label: 'Полка 1U (Шлюзы / БП)', startUnit: 27, mountSide: 'front' },
  {
    instanceId: 'f47-rb5009',
    templateId: 'mt-rb5009',
    label: 'GW-VPN (RB5009)',
    startUnit: 27,
    mountSide: 'front',
    shelfId: 'f47-shelf',
    shelfOffsetX: -0.095,
    shelfOffsetZ: 0.012,
  },
  {
    instanceId: 'f47-mc',
    templateId: 'media-conv-1g',
    label: 'MC-ISP-01',
    startUnit: 27,
    mountSide: 'front',
    shelfId: 'f47-shelf',
    shelfOffsetX: 0.085,
    shelfOffsetZ: 0.012,
  },
  {
    instanceId: 'f47-psu12',
    templateId: 'psu-12v-shelf',
    label: 'БП 12В (СКУД)',
    startUnit: 27,
    mountSide: 'front',
    shelfId: 'f47-shelf',
    shelfOffsetX: 0.09,
    shelfOffsetZ: 0.16,
  },

  // Thermal Separation Blank (26U)
  { instanceId: 'f47-blk1', templateId: 'blank-1u', label: 'ФП-1.4 (Вентиляция)', startUnit: 26, mountSide: 'front' },

  // Compute & Storage Server Tier (25U..7U)
  { instanceId: 'f47-srv1', templateId: 'server-1u', label: 'SRV-APP-01', startUnit: 25, mountSide: 'front' },
  { instanceId: 'f47-srv2', templateId: 'server-1u', label: 'SRV-DB-02', startUnit: 24, mountSide: 'front' },
  { instanceId: 'f47-nvr1', templateId: 'server-2u', label: 'SRV-NVR-01 (Архив)', startUnit: 22, mountSide: 'front' },
  { instanceId: 'f47-nvr2', templateId: 'server-2u', label: 'SRV-NVR-02 (Архив)', startUnit: 20, mountSide: 'front' },
  {
    instanceId: 'f47-san1',
    templateId: 'custom-server',
    label: 'SRV-SAN-01 (256 ТБ)',
    startUnit: 16,
    mountSide: 'front',
    serverConfig: {
      uHeight: 4,
      depthMm: 720,
      rj45Count: 6,
      psuCount: 2,
      bayCount: 16,
      drivesGb: Array(16).fill(16000),
    },
  },
  {
    instanceId: 'f47-vm1',
    templateId: 'custom-server',
    label: 'SRV-VM-01 (Кластер)',
    startUnit: 12,
    mountSide: 'front',
    serverConfig: {
      uHeight: 4,
      depthMm: 700,
      rj45Count: 4,
      psuCount: 2,
      bayCount: 12,
      drivesGb: [2000, 2000, 8000, 8000, 8000, 8000, 8000, 8000, 8000, 8000, 0, 0],
    },
  },
  { instanceId: 'f47-bkp', templateId: 'server-2u', label: 'SRV-BACKUP-01', startUnit: 10, mountSide: 'front' },
  { instanceId: 'f47-blk2', templateId: 'blank-2u', label: 'ФП-2.4 (Зона PDU)', startUnit: 8, mountSide: 'front' },
  { instanceId: 'f47-mgmt', templateId: 'server-1u', label: 'SRV-MONITOR-01', startUnit: 7, mountSide: 'front' },

  // Redundant UPS Power Base (6U..1U)
  { instanceId: 'f47-ups1', templateId: 'ups-2u', label: 'UPS-A (3000VA Луч A)', startUnit: 5, mountSide: 'front' },
  { instanceId: 'f47-ups2', templateId: 'ups-2u', label: 'UPS-B (3000VA Луч B)', startUnit: 3, mountSide: 'front' },
  { instanceId: 'f47-blk3', templateId: 'blank-2u', label: 'ФП-2.4 (Приток)', startUnit: 1, mountSide: 'front' },

  // Rear Power Distribution Units (opposite shallow organizers & blanks)
  { instanceId: 'f47-pdu1', templateId: 'pdu-1u', label: 'PDU-A1 (Сеть верх)', startUnit: 38, mountSide: 'rear' },
  { instanceId: 'f47-pdu2', templateId: 'pdu-1u', label: 'PDU-A2 (Сеть низ)', startUnit: 29, mountSide: 'rear' },
  { instanceId: 'f47-pdu3', templateId: 'pdu-1u', label: 'PDU-B1 (Серверы A)', startUnit: 9, mountSide: 'rear' },
  { instanceId: 'f47-pdu4', templateId: 'pdu-1u', label: 'PDU-B2 (Серверы B)', startUnit: 8, mountSide: 'rear' },
];

export const FULL_47U_CABLES: CableConnection[] = [
  // === Optical Trunks (ODF -> Core -> Routers & Access Switches & NVRs) ===
  { id: 'c47-opt1', fromDeviceId: 'f47-odf', fromPortId: 'lc-1', toDeviceId: 'f47-rtr1', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'ISP-1 Оптика -> CCR2116', sag: 0.08 },
  { id: 'c47-opt2', fromDeviceId: 'f47-odf', fromPortId: 'lc-2', toDeviceId: 'f47-rtr2', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: 'ISP-2 Резерв -> CCR2004', sag: 0.08 },
  { id: 'c47-opt3', fromDeviceId: 'f47-odf', fromPortId: 'lc-3', toDeviceId: 'f47-core', toPortId: 'sfp+-1', type: 'fiber', color: '#06b6d4', label: 'Магистраль Корпус B -> CORE', sag: 0.08 },
  { id: 'c47-opt4', fromDeviceId: 'f47-odf', fromPortId: 'lc-4', toDeviceId: 'f47-core', toPortId: 'sfp+-2', type: 'fiber', color: '#06b6d4', label: 'Магистраль КПП -> CORE', sag: 0.08 },
  { id: 'c47-opt5', fromDeviceId: 'f47-rtr1', fromPortId: 'sfp+-2', toDeviceId: 'f47-core', toPortId: 'sfp+-3', type: 'fiber', color: '#ec4899', label: '10G Trunk CCR2116 -> CORE', sag: 0.08 },
  { id: 'c47-opt6', fromDeviceId: 'f47-rtr2', fromPortId: 'sfp+-2', toDeviceId: 'f47-core', toPortId: 'sfp+-4', type: 'fiber', color: '#ec4899', label: '10G Trunk CCR2004 -> CORE', sag: 0.08 },
  { id: 'c47-opt7', fromDeviceId: 'f47-core', fromPortId: 'sfp+-5', toDeviceId: 'f47-sw1', toPortId: 'sfp-1', type: 'fiber', color: '#06b6d4', label: 'Uplink CORE -> SW-DL-01', sag: 0.08 },
  { id: 'c47-opt8', fromDeviceId: 'f47-core', fromPortId: 'sfp+-6', toDeviceId: 'f47-sw2', toPortId: 'sfp-1', type: 'fiber', color: '#06b6d4', label: 'Uplink CORE -> SW-DL-02', sag: 0.08 },
  { id: 'c47-opt9', fromDeviceId: 'f47-core', fromPortId: 'sfp+-7', toDeviceId: 'f47-sw3', toPortId: 'sfp-1', type: 'fiber', color: '#06b6d4', label: 'Uplink CORE -> SW-DL-03', sag: 0.08 },
  { id: 'c47-opt10', fromDeviceId: 'f47-core', fromPortId: 'sfp+-8', toDeviceId: 'f47-sw4', toPortId: 'sfp+-1', type: 'fiber', color: '#06b6d4', label: '10G Uplink CORE -> SW-MT-04', sag: 0.08 },
  { id: 'c47-opt11', fromDeviceId: 'f47-core', fromPortId: 'sfp+-9', toDeviceId: 'f47-sw5', toPortId: 'sfp+-1', type: 'fiber', color: '#ec4899', label: '10G Trunk CORE -> SW-SRV-05', sag: 0.08 },
  { id: 'c47-opt12', fromDeviceId: 'f47-core', fromPortId: 'sfp+-10', toDeviceId: 'f47-rb5009', toPortId: 'sfp+-1', type: 'fiber', color: '#facc15', label: '10G DMZ -> RB5009', sag: 0.08 },
  { id: 'c47-opt13', fromDeviceId: 'f47-odf', fromPortId: 'lc-5', toDeviceId: 'f47-mc', toPortId: 'sfp-1', type: 'fiber', color: '#facc15', label: 'Резерв оптика -> Медиаконвертер', sag: 0.08 },
  { id: 'c47-opt14', fromDeviceId: 'f47-core', fromPortId: 'sfp+-11', toDeviceId: 'f47-nvr1', toPortId: 'sfp-1', type: 'fiber', color: '#ec4899', label: '10G Архив -> SRV-NVR-01', sag: 0.08 },
  { id: 'c47-opt15', fromDeviceId: 'f47-core', fromPortId: 'sfp+-12', toDeviceId: 'f47-nvr2', toPortId: 'sfp-1', type: 'fiber', color: '#ec4899', label: '10G Архив -> SRV-NVR-02', sag: 0.08 },

  // === Patch Panel Copper Patching (through 1U Organizers) ===
  { id: 'c47-p1', fromDeviceId: 'f47-pp1', fromPortId: 'pp-1', toDeviceId: 'f47-sw1', toPortId: 'poe-1', type: 'utp', color: '#22c55e', label: 'Этаж 1 СКУД #1', sag: 0.08 },
  { id: 'c47-p2', fromDeviceId: 'f47-pp1', fromPortId: 'pp-2', toDeviceId: 'f47-sw1', toPortId: 'poe-2', type: 'utp', color: '#22c55e', label: 'Этаж 1 СКУД #2', sag: 0.08 },
  { id: 'c47-p3', fromDeviceId: 'f47-pp1', fromPortId: 'pp-3', toDeviceId: 'f47-sw1', toPortId: 'poe-3', type: 'utp', color: '#22c55e', label: 'Этаж 1 Wi-Fi AP-1', sag: 0.08 },
  { id: 'c47-p4', fromDeviceId: 'f47-pp1', fromPortId: 'pp-4', toDeviceId: 'f47-sw1', toPortId: 'poe-4', type: 'utp', color: '#22c55e', label: 'Этаж 1 Wi-Fi AP-2', sag: 0.08 },

  { id: 'c47-p5', fromDeviceId: 'f47-pp2', fromPortId: 'pp-1', toDeviceId: 'f47-sw2', toPortId: 'poe-1', type: 'utp', color: '#a855f7', label: 'Этаж 2 VoIP #1', sag: 0.08 },
  { id: 'c47-p6', fromDeviceId: 'f47-pp2', fromPortId: 'pp-2', toDeviceId: 'f47-sw2', toPortId: 'poe-2', type: 'utp', color: '#a855f7', label: 'Этаж 2 VoIP #2', sag: 0.08 },
  { id: 'c47-p7', fromDeviceId: 'f47-pp2', fromPortId: 'pp-3', toDeviceId: 'f47-sw2', toPortId: 'poe-3', type: 'utp', color: '#a855f7', label: 'Этаж 2 VoIP #3', sag: 0.08 },
  { id: 'c47-p8', fromDeviceId: 'f47-pp2', fromPortId: 'pp-4', toDeviceId: 'f47-sw2', toPortId: 'poe-4', type: 'utp', color: '#a855f7', label: 'Этаж 2 VoIP #4', sag: 0.08 },

  { id: 'c47-p9', fromDeviceId: 'f47-pp3', fromPortId: 'pp-1', toDeviceId: 'f47-sw3', toPortId: 'eth-1', type: 'utp', color: '#38bdf8', label: 'Офис АРМ-01', sag: 0.08 },
  { id: 'c47-p10', fromDeviceId: 'f47-pp3', fromPortId: 'pp-2', toDeviceId: 'f47-sw3', toPortId: 'eth-2', type: 'utp', color: '#38bdf8', label: 'Офис АРМ-02', sag: 0.08 },
  { id: 'c47-p11', fromDeviceId: 'f47-pp3', fromPortId: 'pp-3', toDeviceId: 'f47-sw3', toPortId: 'eth-3', type: 'utp', color: '#38bdf8', label: 'Офис АРМ-03', sag: 0.08 },
  { id: 'c47-p12', fromDeviceId: 'f47-pp3', fromPortId: 'pp-4', toDeviceId: 'f47-sw3', toPortId: 'eth-4', type: 'utp', color: '#38bdf8', label: 'Офис АРМ-04', sag: 0.08 },

  { id: 'c47-p13', fromDeviceId: 'f47-pp4', fromPortId: 'pp-1', toDeviceId: 'f47-sw4', toPortId: 'eth-1', type: 'utp', color: '#eab308', label: 'CCTV Периметр-1', sag: 0.08 },
  { id: 'c47-p14', fromDeviceId: 'f47-pp4', fromPortId: 'pp-2', toDeviceId: 'f47-sw4', toPortId: 'eth-2', type: 'utp', color: '#eab308', label: 'CCTV Периметр-2', sag: 0.08 },
  { id: 'c47-p15', fromDeviceId: 'f47-pp4', fromPortId: 'pp-3', toDeviceId: 'f47-sw4', toPortId: 'eth-3', type: 'utp', color: '#eab308', label: 'CCTV Парковка-3', sag: 0.08 },
  { id: 'c47-p16', fromDeviceId: 'f47-pp4', fromPortId: 'pp-4', toDeviceId: 'f47-sw4', toPortId: 'eth-4', type: 'utp', color: '#eab308', label: 'CCTV Вход-4', sag: 0.08 },

  // === Server LAN & IPMI Links ===
  { id: 'c47-mc1', fromDeviceId: 'f47-mc', fromPortId: 'eth-1', toDeviceId: 'f47-rb5009', toPortId: 'eth-1', type: 'utp', color: '#f97316', label: 'MC-ISP -> RB5009 WAN', sag: 0.08 },
  { id: 'c47-s1', fromDeviceId: 'f47-sw5', fromPortId: 'eth-1', toDeviceId: 'f47-srv1', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'LAN SRV-APP-01', sag: 0.08 },
  { id: 'c47-s2', fromDeviceId: 'f47-sw5', fromPortId: 'eth-2', toDeviceId: 'f47-srv2', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'LAN SRV-DB-02', sag: 0.08 },
  { id: 'c47-s3', fromDeviceId: 'f47-sw5', fromPortId: 'eth-3', toDeviceId: 'f47-san1', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'LAN SRV-SAN-01', sag: 0.08 },
  { id: 'c47-s4', fromDeviceId: 'f47-sw5', fromPortId: 'eth-4', toDeviceId: 'f47-vm1', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'LAN SRV-VM-01', sag: 0.08 },
  { id: 'c47-s5', fromDeviceId: 'f47-sw5', fromPortId: 'eth-5', toDeviceId: 'f47-bkp', toPortId: 'lan-1', type: 'utp', color: '#38bdf8', label: 'LAN SRV-BACKUP-01', sag: 0.08 },
  { id: 'c47-s6', fromDeviceId: 'f47-sw5', fromPortId: 'eth-6', toDeviceId: 'f47-mgmt', toPortId: 'lan-1', type: 'utp', color: '#a855f7', label: 'LAN SRV-MONITOR-01', sag: 0.08 },
  { id: 'c47-s7', fromDeviceId: 'f47-sw5', fromPortId: 'eth-7', toDeviceId: 'f47-ups1', toPortId: 'snmp', type: 'utp', color: '#e2e8f0', label: 'SNMP UPS-A', sag: 0.08 },
  { id: 'c47-s8', fromDeviceId: 'f47-sw5', fromPortId: 'eth-8', toDeviceId: 'f47-ups2', toPortId: 'snmp', type: 'utp', color: '#e2e8f0', label: 'SNMP UPS-B', sag: 0.08 },

  // === Power Distribution 220V (UPS-A / UPS-B -> 4 Rear PDUs -> All Active Hardware) ===
  { id: 'c47-pw-in1', fromDeviceId: 'f47-ups1', fromPortId: 'out-1', toDeviceId: 'f47-pdu1', toPortId: 'pdu-in', type: 'power', color: '#f59e0b', label: 'UPS-A -> PDU-A1', sag: 0.08 },
  { id: 'c47-pw-in2', fromDeviceId: 'f47-ups1', fromPortId: 'out-2', toDeviceId: 'f47-pdu2', toPortId: 'pdu-in', type: 'power', color: '#f59e0b', label: 'UPS-A -> PDU-A2', sag: 0.08 },
  { id: 'c47-pw-in3', fromDeviceId: 'f47-ups1', fromPortId: 'out-3', toDeviceId: 'f47-pdu3', toPortId: 'pdu-in', type: 'power', color: '#f59e0b', label: 'UPS-A -> PDU-B1 (Луч A)', sag: 0.08 },
  { id: 'c47-pw-in4', fromDeviceId: 'f47-ups2', fromPortId: 'out-1', toDeviceId: 'f47-pdu4', toPortId: 'pdu-in', type: 'power', color: '#dc2626', label: 'UPS-B -> PDU-B2 (Луч B)', sag: 0.08 },

  // Network Power (PDU-A1 & PDU-A2)
  { id: 'c47-pw1', fromDeviceId: 'f47-pdu1', fromPortId: 'c13-1', toDeviceId: 'f47-core', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'Питание CORE-SW-01 (PSU1)', sag: 0.08 },
  { id: 'c47-pw2', fromDeviceId: 'f47-pdu1', fromPortId: 'c13-2', toDeviceId: 'f47-rtr1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'Питание RTR-CORE-01 (PSU1)', sag: 0.08 },
  { id: 'c47-pw3', fromDeviceId: 'f47-pdu1', fromPortId: 'c13-3', toDeviceId: 'f47-rtr2', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'Питание RTR-RESV-02 (PSU1)', sag: 0.08 },
  { id: 'c47-pw4', fromDeviceId: 'f47-pdu1', fromPortId: 'c13-4', toDeviceId: 'f47-sw1', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание SW-DL-01', sag: 0.08 },
  { id: 'c47-pw5', fromDeviceId: 'f47-pdu1', fromPortId: 'c13-5', toDeviceId: 'f47-sw2', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание SW-DL-02', sag: 0.08 },
  { id: 'c47-pw6', fromDeviceId: 'f47-pdu2', fromPortId: 'c13-1', toDeviceId: 'f47-sw3', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание SW-DL-03', sag: 0.08 },
  { id: 'c47-pw7', fromDeviceId: 'f47-pdu2', fromPortId: 'c13-2', toDeviceId: 'f47-sw4', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание SW-MT-04', sag: 0.08 },
  { id: 'c47-pw8', fromDeviceId: 'f47-pdu2', fromPortId: 'c13-3', toDeviceId: 'f47-sw5', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание SW-SRV-05', sag: 0.08 },
  { id: 'c47-pw9', fromDeviceId: 'f47-pdu2', fromPortId: 'c13-4', toDeviceId: 'f47-psu12', toPortId: 'pwr-in', type: 'power', color: '#1e293b', label: 'Питание БП 12В', sag: 0.08 },

  // Server Dual-Bus Redundant Power (PDU-B1 Black = Bus A, PDU-B2 Red = Bus B)
  { id: 'c47-pw10', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-1', toDeviceId: 'f47-srv1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-APP-01 Луч A', sag: 0.08 },
  { id: 'c47-pw11', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-1', toDeviceId: 'f47-srv1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-APP-01 Луч B', sag: 0.08 },
  { id: 'c47-pw12', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-2', toDeviceId: 'f47-srv2', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-DB-02 Луч A', sag: 0.08 },
  { id: 'c47-pw13', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-2', toDeviceId: 'f47-srv2', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-DB-02 Луч B', sag: 0.08 },
  { id: 'c47-pw14', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-3', toDeviceId: 'f47-nvr1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-NVR-01 Луч A', sag: 0.08 },
  { id: 'c47-pw15', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-3', toDeviceId: 'f47-nvr1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-NVR-01 Луч B', sag: 0.08 },
  { id: 'c47-pw16', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-4', toDeviceId: 'f47-nvr2', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-NVR-02 Луч A', sag: 0.08 },
  { id: 'c47-pw17', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-4', toDeviceId: 'f47-nvr2', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-NVR-02 Луч B', sag: 0.08 },
  { id: 'c47-pw18', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-5', toDeviceId: 'f47-san1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-SAN-01 Луч A', sag: 0.08 },
  { id: 'c47-pw19', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-5', toDeviceId: 'f47-san1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-SAN-01 Луч B', sag: 0.08 },
  { id: 'c47-pw20', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-6', toDeviceId: 'f47-vm1', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-VM-01 Луч A', sag: 0.08 },
  { id: 'c47-pw21', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-6', toDeviceId: 'f47-vm1', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-VM-01 Луч B', sag: 0.08 },
  { id: 'c47-pw22', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-7', toDeviceId: 'f47-bkp', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-BACKUP-01 Луч A', sag: 0.08 },
  { id: 'c47-pw23', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-7', toDeviceId: 'f47-bkp', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-BACKUP-01 Луч B', sag: 0.08 },
  { id: 'c47-pw24', fromDeviceId: 'f47-pdu3', fromPortId: 'c13-8', toDeviceId: 'f47-mgmt', toPortId: 'pwr-1', type: 'power', color: '#1e293b', label: 'SRV-MONITOR-01 Луч A', sag: 0.08 },
  { id: 'c47-pw25', fromDeviceId: 'f47-pdu4', fromPortId: 'c13-8', toDeviceId: 'f47-mgmt', toPortId: 'pwr-2', type: 'power', color: '#dc2626', label: 'SRV-MONITOR-01 Луч B', sag: 0.08 },
];
