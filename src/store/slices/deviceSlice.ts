import {
  DEVICE_CATALOG_MAP,
  getDefaultServerConfig,
  resolveDeviceTemplate,
} from '../../data/catalog';
import { CustomServerConfig, DevicePlacementSurface, PlacedDevice } from '../../types/rack';
import { computeAutoArrangeDevices } from '../../utils/audit';
import {
  canPlaceDevice,
  canPlaceOnShelf,
  checkPlacedDeviceSurfaceCollision,
  findFreeShelfPosition,
  findFreeUnit,
  getStackedOverheadUnits,
  makeId,
  pushHistory,
  SHELF_HALF_USABLE_W,
  SHELF_MIN_Z,
  SHELF_REAR_MARGIN,
} from '../rackPlacement';
import { RackStoreState, StoreGet, StoreSet } from '../storeTypes';

export type DeviceSlice = Pick<
  RackStoreState,
  | 'startPlacingDevice'
  | 'startMovingDevice'
  | 'setHoveredUnit'
  | 'placeDeviceAtUnit'
  | 'placeDeviceOnShelf'
  | 'placeDeviceOnSurface'
  | 'quickAddDevice'
  | 'moveDevice'
  | 'duplicateDeviceToUnit'
  | 'duplicateDeviceSmart'
  | 'disconnectDeviceCables'
  | 'moveDeviceOnShelf'
  | 'setDeviceSurface'
  | 'updateServerConfig'
  | 'setServerDrive'
  | 'setAllServerDrives'
  | 'flipDeviceMountSide'
  | 'renameDevice'
  | 'updateDeviceMeta'
  | 'autoArrangeRack'
  | 'removeDevice'
  | 'selectDevice'
>;

export const createDeviceSlice = (set: StoreSet, get: StoreGet): DeviceSlice => ({
  startPlacingDevice: (templateId) =>
    set((state) => ({
      placingTemplateId: templateId,
      movingDeviceId: null,
      mode: state.mode === '2d' ? '2d' : 'build',
      pendingPort: null,
      selectedCableId: null,
    })),

  startMovingDevice: (instanceId) =>
    set((state) => {
      if (state.readOnly) return state;
      if (!instanceId) {
        return { movingDeviceId: null, hoveredUnit: null };
      }
      const dev = state.devices.find((d) => d.instanceId === instanceId);
      if (!dev) return state;
      return {
        movingDeviceId: instanceId,
        selectedDeviceId: instanceId,
        placingTemplateId: null,
        pendingPort: null,
        selectedCableId: null,
        mode: state.mode === '2d' ? '2d' : 'build',
        statusToast: dev.shelfId
          ? `Перемещение «${dev.label}»: кликните в любое свободное место на полке`
          : `Перемещение «${dev.label}»: кликните по нужному юниту на стойке`,
      };
    }),

  setHoveredUnit: (unit) => set({ hoveredUnit: unit }),

  placeDeviceAtUnit: (templateId, startUnit, mountSideOverride) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    if (!tpl) return false;
    const mountSide = mountSideOverride ?? tpl.defaultMountSide ?? 'front';

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        startUnit,
        tpl.uHeight,
        mountSide,
        tpl.depthMm,
        state.rack.depthMm
      )
    ) {
      set({ statusToast: `Юнит ${startUnit}U занят или не хватает места` });
      return false;
    }

    const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
    const newDevice: PlacedDevice = {
      instanceId: makeId('dev'),
      templateId,
      label: `${tpl.shortName} #${sameCount}`,
      startUnit,
      mountSide,
      ...(tpl.visualStyle === 'custom-server' ? { serverConfig: getDefaultServerConfig() } : {}),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, newDevice],
      selectedDeviceId: newDevice.instanceId,
      selectedCableId: null,
      placingTemplateId: null,
      hoveredUnit: null,
      statusToast: `Установлено: ${newDevice.label} (${startUnit}U)`,
    });
    return true;
  },

  placeDeviceOnShelf: (templateId, shelfId, offsetX, offsetZ = 0.012) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    const shelf = state.devices.find((d) => d.instanceId === shelfId);
    const shelfTpl = shelf ? resolveDeviceTemplate(shelf) : null;
    if (!tpl || tpl.formFactor !== 'shelf' || !shelf) return false;

    const widthMm = tpl.widthMm ?? 120;
    const shelfDepthMm = shelfTpl?.depthMm ?? 350;
    const clampedZ = Math.max(
      SHELF_MIN_Z,
      Math.min(shelfDepthMm / 1000 - SHELF_REAR_MARGIN - tpl.depthMm / 1000, offsetZ)
    );
    const clampedX = Math.max(
      -SHELF_HALF_USABLE_W + widthMm / 2000,
      Math.min(SHELF_HALF_USABLE_W - widthMm / 2000, offsetX)
    );

    if (
      !canPlaceOnShelf(
        state.devices,
        shelfId,
        clampedX,
        clampedZ,
        widthMm,
        tpl.depthMm,
        shelfDepthMm
      )
    ) {
      set({ statusToast: 'На этой части полки недостаточно места' });
      return false;
    }

    const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
    const newDevice: PlacedDevice = {
      instanceId: makeId('dev'),
      templateId,
      label: `${tpl.shortName} #${sameCount}`,
      startUnit: shelf.startUnit,
      mountSide: shelf.mountSide,
      shelfId,
      shelfOffsetX: Number(clampedX.toFixed(3)),
      shelfOffsetZ: Number(clampedZ.toFixed(3)),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, newDevice],
      selectedDeviceId: newDevice.instanceId,
      selectedCableId: null,
      placingTemplateId: null,
      movingDeviceId: null,
      hoveredUnit: null,
      statusToast: `Установлено на полку (${shelf.startUnit}U): ${newDevice.label}`,
    });
    return true;
  },

  placeDeviceOnSurface: (templateId, surface, offsetX, offsetZ, opts) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    if (!tpl) return false;

    const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
    const hostDev =
      surface === 'on-device' && opts?.parentDeviceId
        ? state.devices.find((d) => d.instanceId === opts.parentDeviceId)
        : null;
    const normRot =
      opts?.rotationYDeg !== undefined
        ? ((Math.round(opts.rotationYDeg) % 360) + 360) % 360
        : undefined;

    const newDevice: PlacedDevice = {
      instanceId: makeId('dev'),
      templateId,
      label: `${tpl.shortName} #${sameCount}`,
      startUnit: hostDev ? hostDev.startUnit : 1,
      mountSide: 'front',
      surface,
      ...(surface === 'on-device' && opts?.parentDeviceId
        ? { parentDeviceId: opts.parentDeviceId }
        : {}),
      shelfOffsetX: Number(offsetX.toFixed(3)),
      shelfOffsetZ: Number(offsetZ.toFixed(3)),
      ...(normRot ? { rotationYDeg: normRot } : {}),
    };

    if (checkPlacedDeviceSurfaceCollision(newDevice, state.devices, state.rack)) {
      set({ statusToast: 'На этой части поверхности мешает соседнее устройство' });
      return false;
    }

    const surfText =
      surface === 'rack-roof'
        ? 'на крышу шкафа'
        : surface === 'rack-bottom'
          ? 'на дно шкафа'
          : hostDev
            ? `на «${hostDev.label}»`
            : 'на устройство';
    set({
      ...pushHistory(state),
      devices: [...state.devices, newDevice],
      selectedDeviceId: newDevice.instanceId,
      selectedCableId: null,
      placingTemplateId: null,
      movingDeviceId: null,
      hoveredUnit: null,
      statusToast: `Установлено ${surfText}: ${newDevice.label}`,
    });
    return true;
  },

  quickAddDevice: (templateId) => {
    const state = get();
    const tpl = DEVICE_CATALOG_MAP[templateId];
    if (!tpl) return false;

    // Floor-standing Tower / Rolling UPS -> place directly on the floor beside the rack
    if (tpl.formFactor === 'tower') {
      const existingTowers = state.devices.filter(
        (d) => d.surface === 'floor-side' || DEVICE_CATALOG_MAP[d.templateId]?.formFactor === 'tower'
      );
      const count = state.devices.filter((d) => d.templateId === templateId).length + 1;
      const sideX = existingTowers.length % 2 === 0 ? 1 : -1;
      const newTower: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId,
        label: `${tpl.shortName} #${count}`,
        startUnit: 1,
        mountSide: 'front',
        surface: 'floor-side',
        shelfOffsetX: sideX,
        shelfOffsetZ: 0.06,
      };
      set({
        ...pushHistory(state),
        devices: [...state.devices, newTower],
        selectedDeviceId: newTower.instanceId,
        selectedCableId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        statusToast: `Установлен на пол рядом со шкафом: ${newTower.label}`,
      });
      return true;
    }

    // Non-rackmount desktop device -> place onto any free 2D spot on an existing shelf (or auto-install a 1U shelf)
    if (tpl.formFactor === 'shelf') {
      const widthMm = tpl.widthMm ?? 120;
      const shelves = state.devices.filter(
        (d) => DEVICE_CATALOG_MAP[d.templateId]?.visualStyle === 'shelf'
      );

      for (const shelf of shelves) {
        const shelfDepthMm = resolveDeviceTemplate(shelf)?.depthMm ?? 350;
        const spot = findFreeShelfPosition(
          state.devices,
          shelf.instanceId,
          widthMm,
          tpl.depthMm,
          shelfDepthMm
        );
        if (spot) {
          return get().placeDeviceOnShelf(templateId, shelf.instanceId, spot.x, spot.z);
        }
      }

      // No shelf with free space found -> auto-install a 1U cantilever shelf first
      const shelfTpl = DEVICE_CATALOG_MAP['shelf-1u'];
      const freeUnit = findFreeUnit(
        state.devices,
        state.rack.units,
        shelfTpl.uHeight,
        'front',
        shelfTpl.depthMm,
        state.rack.depthMm,
        false
      );
      if (freeUnit === null) {
        set({ statusToast: 'Нет свободного места для консольной полки 1U' });
        return false;
      }

      const shelfCount = shelves.length + 1;
      const newShelf: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId: 'shelf-1u',
        label: `Полка 1U #${shelfCount}`,
        startUnit: freeUnit,
        mountSide: 'front',
      };
      const sameCount = state.devices.filter((d) => d.templateId === templateId).length + 1;
      const startX = -SHELF_HALF_USABLE_W + widthMm / 2000 + 0.012;
      const newDesktop: PlacedDevice = {
        instanceId: makeId('dev'),
        templateId,
        label: `${tpl.shortName} #${sameCount}`,
        startUnit: freeUnit,
        mountSide: 'front',
        shelfId: newShelf.instanceId,
        shelfOffsetX: Number(startX.toFixed(3)),
        shelfOffsetZ: 0.012,
      };

      set({
        ...pushHistory(state),
        devices: [...state.devices, newShelf, newDesktop],
        selectedDeviceId: newDesktop.instanceId,
        selectedCableId: null,
        placingTemplateId: null,
        movingDeviceId: null,
        statusToast: `Добавлена полка (${freeUnit}U) и установлено: ${newDesktop.label}`,
      });
      return true;
    }

    const mountSide = tpl.defaultMountSide ?? 'front';
    // Heavy gear (UPS, servers) defaults from bottom up; network gear from top down
    const preferTop =
      tpl.category === 'switches' ||
      tpl.category === 'routers' ||
      tpl.category === 'patching' ||
      tpl.category === 'accessory';
    const freeUnit = findFreeUnit(
      state.devices,
      state.rack.units,
      tpl.uHeight,
      mountSide,
      tpl.depthMm,
      state.rack.depthMm,
      preferTop
    );
    if (freeUnit === null) {
      set({ statusToast: `Нет свободных ${tpl.uHeight}U в стойке` });
      return false;
    }
    return get().placeDeviceAtUnit(templateId, freeUnit);
  },

  moveDevice: (instanceId, newStartUnit, newMountSide) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;
    const targetMountSide = newMountSide ?? target.mountSide;

    const extraStackedU = getStackedOverheadUnits(instanceId, state.devices);
    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        newStartUnit,
        tpl.uHeight + extraStackedU,
        targetMountSide,
        tpl.depthMm,
        state.rack.depthMm,
        instanceId
      )
    ) {
      set({
        statusToast:
          extraStackedU > 0
            ? `Невозможно перенести в ${newStartUnit}U — мешает оборудование сверху на корпусе (+${extraStackedU}U)`
            : `Невозможно перенести в ${newStartUnit}U — слот занят`,
      });
      return false;
    }

    set({
      ...pushHistory(state),
      movingDeviceId: null,
      hoveredUnit: null,
      devices: state.devices.map((d) => {
        if (d.instanceId === instanceId) {
          return { ...d, startUnit: newStartUnit, mountSide: targetMountSide };
        }
        // Keep shelf and stacked on-device children synced to parent unit & mountSide
        if (d.shelfId === instanceId || d.parentDeviceId === instanceId) {
          return { ...d, startUnit: newStartUnit, mountSide: targetMountSide };
        }
        return d;
      }),
    });
    return true;
  },

  duplicateDeviceToUnit: (sourceInstanceId, newStartUnit, newMountSide) => {
    const state = get();
    const source = state.devices.find((d) => d.instanceId === sourceInstanceId);
    if (!source || source.shelfId) return false;
    const tpl = resolveDeviceTemplate(source);
    if (!tpl) return false;
    const targetMountSide = newMountSide ?? source.mountSide;

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        newStartUnit,
        tpl.uHeight,
        targetMountSide,
        tpl.depthMm,
        state.rack.depthMm
      )
    ) {
      set({ statusToast: `Невозможно скопировать в ${newStartUnit}U — слот занят` });
      return false;
    }

    // Smart auto-increment label: "SW-01" -> "SW-02", "Patch #1" -> "Patch #2", else "<name> (2)"
    const existingLabels = new Set(state.devices.map((d) => d.label));
    const numMatch = source.label.match(/^(.*?)(\d+)([^0-9]*)$/);
    let nextLabel = `${source.label} (копия)`;
    if (numMatch) {
      const [, prefix, digits, suffix] = numMatch;
      const padLen = digits.length;
      let n = parseInt(digits, 10) + 1;
      while (n < 999) {
        const candidate = `${prefix}${String(n).padStart(padLen, '0')}${suffix}`;
        if (!existingLabels.has(candidate)) {
          nextLabel = candidate;
          break;
        }
        n++;
      }
    } else {
      let idx = 2;
      while (existingLabels.has(`${source.label} #${idx}`)) idx++;
      nextLabel = `${source.label} #${idx}`;
    }

    const copyDevice: PlacedDevice = {
      ...source,
      instanceId: makeId('dev'),
      label: nextLabel,
      startUnit: newStartUnit,
      mountSide: targetMountSide,
      mgmtIp: undefined,
      ...(source.serverConfig
        ? {
            serverConfig: {
              ...source.serverConfig,
              drivesGb: [...source.serverConfig.drivesGb],
            },
          }
        : {}),
    };

    set({
      ...pushHistory(state),
      devices: [...state.devices, copyDevice],
      selectedDeviceId: copyDevice.instanceId,
      selectedCableId: null,
      movingDeviceId: null,
      hoveredUnit: null,
      statusToast: `Скопировано: ${copyDevice.label} → ${newStartUnit}U`,
    });
    return true;
  },

  duplicateDeviceSmart: (sourceInstanceId) => {
    const state = get();
    const source = state.devices.find((d) => d.instanceId === sourceInstanceId);
    const tpl = source ? resolveDeviceTemplate(source) : null;
    if (!source || !tpl) return false;

    // 1. Free-surface / shelf device -> place a copy right next to the source on the same plane
    const isFree = Boolean(
      source.shelfId || (source.surface && source.surface !== 'rack' && source.surface !== 'floor-side')
    );
    if (isFree) {
      const existingLabels = new Set(state.devices.map((d) => d.label));
      let idx = 2;
      let nextLabel = `${source.label} #${idx}`;
      while (existingLabels.has(nextLabel)) {
        idx++;
        nextLabel = `${source.label} #${idx}`;
      }
      const stepX = ((tpl.widthMm ?? 120) / 1000) + 0.015;
      const baseOffX = source.shelfOffsetX ?? 0;
      const baseOffZ = source.shelfOffsetZ ?? 0.02;
      const candidateOffsets = [
        { dx: stepX, dz: 0 },
        { dx: -stepX, dz: 0 },
        { dx: 0, dz: (tpl.depthMm / 1000) + 0.015 },
        { dx: 0, dz: -(tpl.depthMm / 1000) - 0.015 },
      ];
      for (const off of candidateOffsets) {
        const cand: PlacedDevice = {
          ...source,
          instanceId: makeId('dev'),
          label: nextLabel,
          mgmtIp: undefined,
          shelfOffsetX: Number((baseOffX + off.dx).toFixed(3)),
          shelfOffsetZ: Number((baseOffZ + off.dz).toFixed(3)),
        };
        if (!checkPlacedDeviceSurfaceCollision(cand, state.devices, state.rack)) {
          set({
            ...pushHistory(state),
            devices: [...state.devices, cand],
            selectedDeviceId: cand.instanceId,
            selectedCableId: null,
            statusToast: `Дублировано: ${cand.label}`,
          });
          return true;
        }
      }
      set({ statusToast: 'Нет свободного места рядом на этой поверхности' });
      return false;
    }

    // 2. Standard 19" rail-mounted device -> find nearest free U slot
    const freeU = findFreeUnit(
      state.devices,
      state.rack.units,
      tpl.uHeight,
      source.mountSide,
      tpl.depthMm,
      state.rack.depthMm,
      source.startUnit > state.rack.units / 2
    );
    if (freeU === null) {
      set({ statusToast: `Нет свободных ${tpl.uHeight}U для дубликата` });
      return false;
    }
    return get().duplicateDeviceToUnit(sourceInstanceId, freeU, source.mountSide);
  },

  disconnectDeviceCables: (instanceId) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    const removed = state.cables.filter(
      (c) => c.fromDeviceId === instanceId || c.toDeviceId === instanceId
    ).length;
    if (removed === 0) {
      set({ statusToast: 'У этого устройства нет подключённых кабелей' });
      return 0;
    }
    set({
      ...pushHistory(state),
      cables: state.cables.filter(
        (c) => c.fromDeviceId !== instanceId && c.toDeviceId !== instanceId
      ),
      selectedCableId: null,
      statusToast: `Отключено кабелей (${target?.label ?? 'устройство'}): ${removed}`,
    });
    return removed;
  },

  moveDeviceOnShelf: (instanceId, newOffsetX, newOffsetZ, newShelfId) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || !target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;

    const shelfId = newShelfId ?? target.shelfId;
    const shelf = state.devices.find((d) => d.instanceId === shelfId);
    if (!shelf) return false;
    const shelfDepthMm = resolveDeviceTemplate(shelf)?.depthMm ?? 350;

    const widthMm = tpl.widthMm ?? 120;
    const halfW = widthMm / 2000;
    const clampedX = Math.max(
      -SHELF_HALF_USABLE_W + halfW,
      Math.min(SHELF_HALF_USABLE_W - halfW, newOffsetX)
    );
    const rawZ = newOffsetZ !== undefined ? newOffsetZ : target.shelfOffsetZ ?? 0.012;
    const clampedZ = Math.max(
      SHELF_MIN_Z,
      Math.min(shelfDepthMm / 1000 - SHELF_REAR_MARGIN - tpl.depthMm / 1000, rawZ)
    );

    if (
      !canPlaceOnShelf(
        state.devices,
        shelfId,
        clampedX,
        clampedZ,
        widthMm,
        tpl.depthMm,
        shelfDepthMm,
        instanceId
      )
    ) {
      set({ statusToast: 'Мешает соседнее устройство на полке' });
      return false;
    }

    set({
      ...pushHistory(state),
      movingDeviceId: null,
      devices: state.devices.map((d) =>
        d.instanceId === instanceId
          ? {
              ...d,
              shelfId,
              startUnit: shelf.startUnit,
              mountSide: shelf.mountSide,
              shelfOffsetX: Number(clampedX.toFixed(3)),
              shelfOffsetZ: Number(clampedZ.toFixed(3)),
            }
          : d
      ),
    });
    return true;
  },

  updateServerConfig: (instanceId, patch) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return false;
    const prevCfg = target.serverConfig ?? getDefaultServerConfig();

    const nextU = (
      patch.uHeight !== undefined ? Math.max(1, Math.min(6, Math.round(patch.uHeight))) : prevCfg.uHeight
    ) as CustomServerConfig['uHeight'];
    const maxBays = nextU * 4;
    const nextBayCount =
      patch.bayCount !== undefined
        ? Math.max(0, Math.min(maxBays, Math.round(patch.bayCount)))
        : patch.uHeight !== undefined && patch.uHeight !== prevCfg.uHeight
          ? maxBays
          : Math.min(maxBays, prevCfg.bayCount);

    const nextDrives = Array.from({ length: nextBayCount }, (_, idx) => {
      if (patch.drivesGb && patch.drivesGb[idx] !== undefined) return patch.drivesGb[idx];
      return prevCfg.drivesGb[idx] ?? 0;
    });

    const nextCfg: CustomServerConfig = {
      uHeight: nextU,
      depthMm: patch.depthMm !== undefined ? Math.max(400, Math.min(900, Math.round(patch.depthMm))) : prevCfg.depthMm,
      rj45Count: patch.rj45Count !== undefined ? Math.max(1, Math.min(10, Math.round(patch.rj45Count))) : prevCfg.rj45Count,
      psuCount: patch.psuCount === 1 ? 1 : patch.psuCount === 2 ? 2 : prevCfg.psuCount,
      bayCount: nextBayCount,
      drivesGb: nextDrives,
    };

    // Check rack unit collisions if uHeight changed (try current unit, then shift down if near top)
    let nextStartUnit = target.startUnit;
    if (nextU !== prevCfg.uHeight) {
      if (
        !canPlaceDevice(
          state.devices,
          state.rack.units,
          nextStartUnit,
          nextU,
          target.mountSide,
          nextCfg.depthMm,
          state.rack.depthMm,
          instanceId
        )
      ) {
        const shiftedDown = Math.max(1, state.rack.units - nextU + 1);
        if (
          canPlaceDevice(
            state.devices,
            state.rack.units,
            shiftedDown,
            nextU,
            target.mountSide,
            nextCfg.depthMm,
            state.rack.depthMm,
            instanceId
          )
        ) {
          nextStartUnit = shiftedDown;
        } else {
          set({ statusToast: `Недостаточно свободных юнитов для высоты ${nextU}U` });
          return false;
        }
      }
    }

    const updatedDevice: PlacedDevice = {
      ...target,
      startUnit: nextStartUnit,
      serverConfig: nextCfg,
    };
    const resolvedTpl = resolveDeviceTemplate(updatedDevice);
    const validPortIds = new Set(resolvedTpl?.ports.map((p) => p.id) ?? []);

    // Drop any cables attached to ports removed when decreasing RJ45 or PSU count
    const nextCables = state.cables.filter((c) => {
      if (c.fromDeviceId === instanceId && !validPortIds.has(c.fromPortId)) return false;
      if (c.toDeviceId === instanceId && !validPortIds.has(c.toPortId)) return false;
      return true;
    });

    set({
      ...pushHistory(state),
      devices: state.devices.map((d) => (d.instanceId === instanceId ? updatedDevice : d)),
      cables: nextCables,
    });
    return true;
  },

  setServerDrive: (instanceId, bayIndex, gb) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return;
    const cfg = target.serverConfig ?? getDefaultServerConfig();
    if (bayIndex < 0 || bayIndex >= cfg.bayCount) return;
    const drivesGb = [...cfg.drivesGb];
    while (drivesGb.length < cfg.bayCount) drivesGb.push(0);
    drivesGb[bayIndex] = gb;
    get().updateServerConfig(instanceId, { drivesGb });
  },

  setAllServerDrives: (instanceId, gb) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target) return;
    const cfg = target.serverConfig ?? getDefaultServerConfig();
    const drivesGb = Array.from({ length: cfg.bayCount }, () => gb);
    get().updateServerConfig(instanceId, { drivesGb });
  },

  flipDeviceMountSide: (instanceId) => {
    const state = get();
    const target = state.devices.find((d) => d.instanceId === instanceId);
    if (!target || target.shelfId) return false;
    const tpl = resolveDeviceTemplate(target);
    if (!tpl) return false;
    const nextSide = target.mountSide === 'front' ? 'rear' : 'front';

    if (
      !canPlaceDevice(
        state.devices,
        state.rack.units,
        target.startUnit,
        tpl.uHeight,
        nextSide,
        tpl.depthMm,
        state.rack.depthMm,
        instanceId
      )
    ) {
      set({ statusToast: 'На противоположной стороне этот юнит занят' });
      return false;
    }

    set({
      ...pushHistory(state),
      devices: state.devices.map((d) => {
        if (d.instanceId === instanceId) return { ...d, mountSide: nextSide };
        if (d.shelfId === instanceId) return { ...d, mountSide: nextSide };
        return d;
      }),
      statusToast:
        nextSide === 'rear' ? 'Перенесено на задние направляющие' : 'Перенесено на передние направляющие',
    });
    return true;
  },

  renameDevice: (instanceId, label) =>
    set((state) => ({
      ...pushHistory(state),
      devices: state.devices.map((d) => (d.instanceId === instanceId ? { ...d, label } : d)),
    })),

  updateDeviceMeta: (instanceId, patch) =>
    set((state) => ({
      devices: state.devices.map((d) =>
        d.instanceId === instanceId ? { ...d, ...patch } : d
      ),
    })),

  autoArrangeRack: () =>
    set((state) => {
      if (state.readOnly || state.devices.length === 0) return state;
      const { devices: arranged, movedCount } = computeAutoArrangeDevices(
        state.rack,
        state.devices
      );
      if (movedCount === 0) {
        return {
          statusToast: 'Компоновка шкафа уже оптимальна (ИБП/серверы внизу, коммутация сверху)',
        };
      }
      return {
        ...pushHistory(state),
        devices: arranged,
        statusToast: `Автокомпоновка выполнена: переставлено ${movedCount} устр. (отмена — Ctrl+Z)`,
      };
    }),

  removeDevice: (instanceId) =>
    set((state) => {
      // Removing a shelf also removes any desktop devices resting on it
      const removedIds = new Set<string>([instanceId]);
      for (const d of state.devices) {
        if (d.shelfId === instanceId) removedIds.add(d.instanceId);
      }
      return {
        ...pushHistory(state),
        devices: state.devices.filter((d) => !removedIds.has(d.instanceId)),
        cables: state.cables.filter(
          (c) => !removedIds.has(c.fromDeviceId) && !removedIds.has(c.toDeviceId)
        ),
        incomingLines: state.incomingLines.map((ln) =>
          ln.patchPanelId && removedIds.has(ln.patchPanelId)
            ? { ...ln, patchPanelId: undefined, patchPortId: undefined }
            : ln
        ),
        selectedDeviceId:
          state.selectedDeviceId && removedIds.has(state.selectedDeviceId)
            ? null
            : state.selectedDeviceId,
        pendingPort:
          state.pendingPort && removedIds.has(state.pendingPort.deviceId)
            ? null
            : state.pendingPort,
      };
    }),

  selectDevice: (instanceId) =>
    set({
      selectedDeviceId: instanceId,
      selectedCableId: null,
    }),


  setDeviceSurface: (instanceId, surface, opts) =>
    set((state) => {
      const target = state.devices.find((d) => d.instanceId === instanceId);
      if (!target) return state;
      const targetTpl = resolveDeviceTemplate(target);
      const nextRot =
        opts?.rotationYDeg !== undefined
          ? ((Math.round(opts.rotationYDeg) % 360) + 360) % 360
          : target.rotationYDeg;

      // If returning a 19" device back into rack rails, find a free U slot if current startUnit is occupied
      let rackUnitForReturn = target.startUnit;
      if (surface === 'rack' && targetTpl) {
        const curOk = canPlaceDevice(
          state.devices,
          state.rack.units,
          target.startUnit,
          targetTpl.uHeight,
          target.mountSide,
          targetTpl.depthMm,
          state.rack.depthMm,
          instanceId
        );
        if (!curOk) {
          const found = findFreeUnit(
            state.devices,
            state.rack.units,
            targetTpl.uHeight,
            target.mountSide,
            targetTpl.depthMm,
            state.rack.depthMm,
            true
          );
          if (found === null) {
            return {
              ...state,
              statusToast: `Нет свободных ${targetTpl.uHeight}U в направляющих стойки`,
            };
          }
          rackUnitForReturn = found;
        }
      }

      const updated = state.devices.map((d) => {
        if (d.instanceId !== instanceId) return d;
        if (surface === 'rack') {
          return {
            ...d,
            surface: undefined,
            shelfId: undefined,
            parentDeviceId: undefined,
            startUnit: rackUnitForReturn,
            shelfOffsetX: undefined,
            shelfOffsetZ: undefined,
            rotationYDeg: undefined,
          };
        }
        if (surface === 'shelf') {
          const shelves = state.devices.filter(
            (s) => resolveDeviceTemplate(s)?.visualStyle === 'shelf'
          );
          const shId = opts?.shelfId ?? d.shelfId ?? shelves[0]?.instanceId;
          const sh = shelves.find((s) => s.instanceId === shId);
          return {
            ...d,
            surface: 'shelf' as const,
            shelfId: shId,
            parentDeviceId: undefined,
            startUnit: sh ? sh.startUnit : d.startUnit,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.012,
            rotationYDeg: nextRot,
          };
        }
        if (surface === 'on-device') {
          const hostId = opts?.parentDeviceId ?? d.parentDeviceId;
          const host = state.devices.find((h) => h.instanceId === hostId);
          return {
            ...d,
            surface: 'on-device' as const,
            shelfId: undefined,
            parentDeviceId: hostId,
            startUnit: host ? host.startUnit : d.startUnit,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.02,
            rotationYDeg: nextRot,
          };
        }
        if (surface === 'floor-side') {
          return {
            ...d,
            surface: 'floor-side' as const,
            shelfId: undefined,
            parentDeviceId: undefined,
            shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 1,
            shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.06,
            rotationYDeg: undefined,
          };
        }
        return {
          ...d,
          surface,
          shelfId: undefined,
          parentDeviceId: undefined,
          shelfOffsetX: opts?.offsetX ?? d.shelfOffsetX ?? 0,
          shelfOffsetZ: opts?.offsetZ ?? d.shelfOffsetZ ?? 0.03,
          rotationYDeg: nextRot,
        };
      });
      const movedCand = updated.find((d) => d.instanceId === instanceId);
      if (movedCand && checkPlacedDeviceSurfaceCollision(movedCand, state.devices, state.rack)) {
        return {
          ...state,
          statusToast: 'Мешает соседнее устройство на этой поверхности',
        };
      }
      const surfLabel: Record<DevicePlacementSurface, string> = {
        rack: 'в направляющие 19"',
        shelf: 'на консольную полку',
        'floor-side': 'на пол рядом со шкафом',
        'rack-bottom': 'на дно шкафа',
        'rack-roof': 'на крышу шкафа',
        'on-device': 'сверху на устройство',
      };
      return {
        ...pushHistory(state),
        devices: updated,
        statusToast: `Перемещено ${surfLabel[surface]}: ${target.label}`,
      };
    }),

});
