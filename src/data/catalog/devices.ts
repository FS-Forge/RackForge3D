import { DeviceTemplate } from '../../types/rack';
import { DLINK_DEVICES } from './dlink';
import { ENTERPRISE_VENDOR_DEVICES } from './enterpriseVendors';
import { GENERIC_AND_ROUTER_DEVICES } from './genericAndRouters';
import { MIKROTIK_SWITCH_DEVICES } from './mikrotikSwitches';
import { PASSIVE_AND_CORE_DEVICES } from './passiveAndCore';
import { UPS_VENDOR_DEVICES } from './upsVendors';

export const DEVICE_CATALOG: DeviceTemplate[] = [
  ...DLINK_DEVICES,
  ...MIKROTIK_SWITCH_DEVICES,
  ...GENERIC_AND_ROUTER_DEVICES,
  ...PASSIVE_AND_CORE_DEVICES,
  ...ENTERPRISE_VENDOR_DEVICES,
  ...UPS_VENDOR_DEVICES,
];
