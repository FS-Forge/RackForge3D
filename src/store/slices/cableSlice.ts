import { checkPortCompatibility, resolveDeviceTemplate } from '../../data/catalog';
import { CableConnection, CableType } from '../../types/rack';
import { makeId, pushHistory } from '../rackPlacement';
import { PendingPort, RackStoreState, StoreGet, StoreSet } from '../storeTypes';

export type CableSlice = Pick<
  RackStoreState,
  | 'setCableSettings'
  | 'clickPort'
  | 'commitBatchPorts'
  | 'cancelPendingPort'
  | 'addCablesBatch'
  | 'selectCable'
  | 'updateCable'
  | 'removeCable'
>;

export const createCableSlice = (set: StoreSet, get: StoreGet): CableSlice => ({
  setCableSettings: (patch) =>
    set((state) => ({
      activeCableType: patch.type ?? state.activeCableType,
      activeCableColor: patch.color ?? state.activeCableColor,
      activeCableSag: patch.sag ?? state.activeCableSag,
    })),

  clickPort: (deviceId, portId, modifiers) => {
    const state = get();
    const dev = state.devices.find((d) => d.instanceId === deviceId);
    const tpl = dev ? resolveDeviceTemplate(dev) : null;
    const port = tpl?.ports.find((p) => p.id === portId);
    if (!dev || !tpl || !port) return;

    const isPortOccupied = (dId: string, pId: string) =>
      state.cables.some(
        (c) =>
          (c.fromDeviceId === dId && c.fromPortId === pId) ||
          (c.toDeviceId === dId && c.toPortId === pId)
      );

    // Enforce physical 1-to-1 port occupancy: one cable per port (RJ45, SFP, LC, C13/C14, Console)
    const occupiedCable = state.cables.find(
      (c) =>
        (c.fromDeviceId === deviceId && c.fromPortId === portId) ||
        (c.toDeviceId === deviceId && c.toPortId === portId)
    );
    if (occupiedCable) {
      set({
        selectedCableId: occupiedCable.id,
        selectedDeviceId: null,
        statusToast: state.readOnly
          ? `Кабель: ${occupiedCable.label}`
          : `Порт ${dev.label} / ${port.label} уже занят («${occupiedCable.label}»). В один порт можно подключить только один кабель`,
      });
      return;
    }

    // In client read-only viewer mode, clicking a free port just selects the device
    if (state.readOnly) {
      set({
        selectedDeviceId: deviceId,
        selectedCableId: null,
        statusToast: `Порт ${dev.label} / ${port.label} свободен`,
      });
      return;
    }

    const resolveAutoCableStyle = (pKind: typeof port.kind) => {
      let autoType: CableType = state.activeCableType;
      let autoColor = state.activeCableColor;
      if (pKind === 'power-c13' || pKind === 'power-c14') {
        autoType = 'power';
        if (state.activeCableType !== 'power') autoColor = '#1e293b';
      } else if (pKind === 'sfp' || pKind === 'fiber-lc') {
        autoType = 'fiber';
        if (state.activeCableType !== 'fiber') autoColor = '#facc15';
      } else if (state.activeCableType === 'power') {
        autoType = 'utp';
        autoColor = '#38bdf8';
      }
      return { autoType, autoColor };
    };

    const isShift = Boolean(modifiers?.shiftKey);
    const isCtrl = Boolean(modifiers?.ctrlKey);

    // === FAST VISUAL BATCH PATCHING: Shift+Click (range) & Ctrl+Click (cherry-pick) ===
    if (isShift || isCtrl) {
      const srcDeviceId = state.batchPorts[0]?.deviceId ?? state.pendingPort?.deviceId ?? null;
      const srcDev = srcDeviceId ? state.devices.find((d) => d.instanceId === srcDeviceId) : null;
      const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
      const firstSrcPort =
        srcTpl && (state.batchPorts[0] || state.pendingPort)
          ? srcTpl.ports.find(
              (p) => p.id === (state.batchPorts[0]?.portId ?? state.pendingPort?.portId)
            )
          : null;

      // 1) Shift+Click on SAME device: select continuous range of free compatible ports [anchor .. port]
      if (isShift && srcDeviceId === deviceId && firstSrcPort) {
        const anchorId =
          state.batchPorts[state.batchPorts.length - 1]?.portId ?? state.pendingPort?.portId;
        const idxA = tpl.ports.findIndex((p) => p.id === anchorId);
        const idxB = tpl.ports.findIndex((p) => p.id === portId);
        if (idxA >= 0 && idxB >= 0) {
          const step = idxA <= idxB ? 1 : -1;
          const existingKeys = new Set(state.batchPorts.map((b) => `${b.deviceId}:${b.portId}`));
          const nextBatch: PendingPort[] =
            state.batchPorts.length > 0
              ? [...state.batchPorts]
              : [{ deviceId, portId: anchorId! }];
          if (state.batchPorts.length === 0 && anchorId) {
            existingKeys.add(`${deviceId}:${anchorId}`);
          }
          for (let i = idxA; step > 0 ? i <= idxB : i >= idxB; i += step) {
            const cand = tpl.ports[i];
            if (!cand || cand.kind !== firstSrcPort.kind) continue;
            if (isPortOccupied(deviceId, cand.id)) continue;
            const k = `${deviceId}:${cand.id}`;
            if (!existingKeys.has(k)) {
              existingKeys.add(k);
              nextBatch.push({ deviceId, portId: cand.id });
            }
          }
          const { autoType, autoColor } = resolveAutoCableStyle(firstSrcPort.kind);
          set({
            mode: state.mode === '2d' ? '2d' : 'cable',
            pendingPort: { deviceId, portId },
            batchPorts: nextBatch,
            batchTargetPorts: [],
            activeCableType: autoType,
            activeCableColor: autoColor,
            statusToast: `Выбрано портов: ${nextBatch.length} (${dev.label}) — кликните стартовый порт на 2-м устройстве (или Ctrl+клик для выбора конкретных портов)`,
          });
          return;
        }
      }

      // 2) Ctrl+Click on SECOND device when source batch exists: pick explicit target ports 1-to-1
      if (isCtrl && state.batchPorts.length > 0 && srcDeviceId && srcDeviceId !== deviceId && firstSrcPort) {
        const compat = checkPortCompatibility(firstSrcPort.kind, port.kind);
        if (!compat.ok) {
          set({ statusToast: compat.reason ?? 'Несовместимый тип порта для группы' });
          return;
        }
        const prevTargets =
          state.batchTargetPorts.length > 0 && state.batchTargetPorts[0].deviceId === deviceId
            ? state.batchTargetPorts
            : [];
        const existsIdx = prevTargets.findIndex((t) => t.portId === portId);
        const nextTargets =
          existsIdx >= 0
            ? prevTargets.filter((_, i) => i !== existsIdx)
            : [...prevTargets, { deviceId, portId }];

        set({ batchTargetPorts: nextTargets });
        if (nextTargets.length >= state.batchPorts.length) {
          get().commitBatchPorts();
        } else {
          set({
            statusToast: `Целевые порты (${dev.label}): ${nextTargets.length} из ${state.batchPorts.length} — выберите ещё с Ctrl или нажмите Enter`,
          });
        }
        return;
      }

      // 3) Ctrl+Click on SAME device (or starting a fresh batch selection)
      if (isCtrl || isShift) {
        if (state.batchPorts.length > 0 && srcDeviceId === deviceId) {
          const existsIdx = state.batchPorts.findIndex((b) => b.portId === portId);
          if (existsIdx >= 0) {
            const nextBatch = state.batchPorts.filter((_, i) => i !== existsIdx);
            set({
              batchPorts: nextBatch,
              pendingPort: nextBatch[nextBatch.length - 1] ?? null,
              batchTargetPorts: [],
              statusToast:
                nextBatch.length > 0
                  ? `Выбрано портов: ${nextBatch.length} (${dev.label})`
                  : 'Выбор портов очищен',
            });
            return;
          }
          if (firstSrcPort && port.kind !== firstSrcPort.kind) {
            set({ statusToast: 'В одной группе можно выбирать только порты одного типа' });
            return;
          }
          const nextBatch = [...state.batchPorts, { deviceId, portId }];
          set({
            batchPorts: nextBatch,
            pendingPort: { deviceId, portId },
            batchTargetPorts: [],
            statusToast: `Выбрано портов: ${nextBatch.length} (${dev.label}) — кликните стартовый порт на 2-м устройстве`,
          });
          return;
        }

        // Start a new batch from this port (or merge with existing pendingPort on same device)
        const baseBatch: PendingPort[] =
          state.pendingPort &&
          state.pendingPort.deviceId === deviceId &&
          state.pendingPort.portId !== portId &&
          firstSrcPort &&
          firstSrcPort.kind === port.kind
            ? [state.pendingPort, { deviceId, portId }]
            : [{ deviceId, portId }];
        const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
        set({
          mode: state.mode === '2d' ? '2d' : 'cable',
          pendingPort: { deviceId, portId },
          batchPorts: baseBatch,
          batchTargetPorts: [],
          activeCableType: autoType,
          activeCableColor: autoColor,
          statusToast: `Группа портов: ${baseBatch.length} (${dev.label}) — Shift+клик для диапазона, Ctrl+клик для добора, затем 1 клик по старту на 2-м устройстве`,
        });
        return;
      }
    }

    // === 1-CLICK AUTO-CONNECT FOR ACTIVE BATCH ON SECOND DEVICE ===
    if (state.batchPorts.length > 0 && state.batchPorts[0].deviceId !== deviceId) {
      const srcDev = state.devices.find((d) => d.instanceId === state.batchPorts[0].deviceId);
      const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
      const firstSrcPort = srcTpl?.ports.find((p) => p.id === state.batchPorts[0].portId);
      if (!srcDev || !srcTpl || !firstSrcPort) {
        set({ batchPorts: [], batchTargetPorts: [], pendingPort: null });
        return;
      }

      const compat = checkPortCompatibility(firstSrcPort.kind, port.kind);
      if (!compat.ok) {
        set({ statusToast: compat.reason ?? 'Несовместимые типы портов' });
        return;
      }

      const startIdx = tpl.ports.findIndex((p) => p.id === portId);
      const freeTargets: typeof tpl.ports = [];
      for (let i = Math.max(0, startIdx); i < tpl.ports.length && freeTargets.length < state.batchPorts.length; i++) {
        const cand = tpl.ports[i];
        if (!checkPortCompatibility(firstSrcPort.kind, cand.kind).ok) continue;
        if (isPortOccupied(deviceId, cand.id)) continue;
        freeTargets.push(cand);
      }

      if (freeTargets.length === 0) {
        set({ statusToast: 'Нет свободных совместимых портов начиная с выбранного' });
        return;
      }

      const resolvedCableType: CableType =
        firstSrcPort.kind === 'power-c13' || firstSrcPort.kind === 'power-c14'
          ? 'power'
          : firstSrcPort.kind === 'sfp' || firstSrcPort.kind === 'fiber-lc'
            ? 'fiber'
            : 'utp';

      const pairs = freeTargets.map((dstP, idx) => {
        const srcRef = state.batchPorts[idx];
        const srcP = srcTpl.ports.find((p) => p.id === srcRef.portId);
        return {
          fromDeviceId: srcDev.instanceId,
          fromPortId: srcRef.portId,
          toDeviceId: dev.instanceId,
          toPortId: dstP.id,
          type: resolvedCableType,
          color: state.activeCableColor,
          label: `${srcDev.label} (${srcP?.label ?? srcRef.portId}) -> ${dev.label} (${dstP.label})`,
        };
      });

      const created = get().addCablesBatch(pairs);
      set({
        batchPorts: [],
        batchTargetPorts: [],
        pendingPort: null,
        statusToast: `Проложено кабелей: ${created} (${srcDev.label} -> ${dev.label}) · Ctrl+Z для отката`,
      });
      return;
    }

    // Plain click on the same device while a batch was active -> reset batch and pick single pendingPort
    if (state.batchPorts.length > 0 && state.batchPorts[0].deviceId === deviceId) {
      const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
      set({
        batchPorts: [],
        batchTargetPorts: [],
        pendingPort: { deviceId, portId },
        activeCableType: autoType,
        activeCableColor: autoColor,
        statusToast: `Выбран порт ${dev.label} / ${port.label} — кликните по 2-му порту (Shift+клик для диапазона)`,
      });
      return;
    }

    // === STANDARD SINGLE-CABLE FLOW ===
    if (!state.pendingPort) {
      const { autoType, autoColor } = resolveAutoCableStyle(port.kind);
      set({
        mode: state.mode === '2d' ? '2d' : 'cable',
        pendingPort: { deviceId, portId },
        activeCableType: autoType,
        activeCableColor: autoColor,
        statusToast: `Выбран порт ${dev.label} / ${port.label} — кликните по 2-му порту (или Shift+клик для группы)`,
      });
      return;
    }

    // Clicked the same port -> cancel
    if (state.pendingPort.deviceId === deviceId && state.pendingPort.portId === portId) {
      set({ pendingPort: null, batchPorts: [], batchTargetPorts: [], statusToast: 'Прокладка кабеля отменена' });
      return;
    }

    const fromDev = state.devices.find((d) => d.instanceId === state.pendingPort!.deviceId);
    const fromTpl = fromDev ? resolveDeviceTemplate(fromDev) : null;
    const fromPort = fromTpl?.ports.find((p) => p.id === state.pendingPort!.portId);
    if (!fromDev || !fromPort) {
      set({ pendingPort: null });
      return;
    }

    // Strict physical port compatibility check (RJ45 vs SFP/LC vs Power C13/C14 vs Console)
    const compat = checkPortCompatibility(fromPort.kind, port.kind);
    if (!compat.ok) {
      set({ statusToast: compat.reason ?? 'Несовместимые типы портов' });
      return;
    }

    // Ensure cable physical type matches the connected ports
    const resolvedCableType: CableType =
      fromPort.kind === 'power-c13' || fromPort.kind === 'power-c14'
        ? 'power'
        : fromPort.kind === 'sfp' || fromPort.kind === 'fiber-lc'
          ? 'fiber'
          : 'utp';

    const newCable: CableConnection = {
      id: makeId('cab'),
      fromDeviceId: fromDev.instanceId,
      fromPortId: fromPort.id,
      toDeviceId: dev.instanceId,
      toPortId: port.id,
      type: resolvedCableType,
      color: state.activeCableColor,
      label: `${fromDev.label} (${fromPort.label}) -> ${dev.label} (${port.label})`,
      sag: state.activeCableSag,
    };

    set({
      ...pushHistory(state),
      cables: [...state.cables, newCable],
      pendingPort: null,
      batchPorts: [],
      batchTargetPorts: [],
      selectedCableId: newCable.id,
      selectedDeviceId: null,
      statusToast: `Кабель проложен: ${fromPort.label} -> ${port.label}`,
    });
  },

  commitBatchPorts: () => {
    const state = get();
    const count = Math.min(state.batchPorts.length, state.batchTargetPorts.length);
    if (count === 0) return 0;

    const srcDev = state.devices.find((d) => d.instanceId === state.batchPorts[0].deviceId);
    const dstDev = state.devices.find((d) => d.instanceId === state.batchTargetPorts[0].deviceId);
    const srcTpl = srcDev ? resolveDeviceTemplate(srcDev) : null;
    const dstTpl = dstDev ? resolveDeviceTemplate(dstDev) : null;
    if (!srcDev || !dstDev || !srcTpl || !dstTpl) return 0;

    const firstSrcPort = srcTpl.ports.find((p) => p.id === state.batchPorts[0].portId);
    const resolvedCableType: CableType =
      firstSrcPort?.kind === 'power-c13' || firstSrcPort?.kind === 'power-c14'
        ? 'power'
        : firstSrcPort?.kind === 'sfp' || firstSrcPort?.kind === 'fiber-lc'
          ? 'fiber'
          : 'utp';

    const pairs = [];
    for (let i = 0; i < count; i++) {
      const sRef = state.batchPorts[i];
      const dRef = state.batchTargetPorts[i];
      const sPort = srcTpl.ports.find((p) => p.id === sRef.portId);
      const dPort = dstTpl.ports.find((p) => p.id === dRef.portId);
      if (!sPort || !dPort) continue;
      pairs.push({
        fromDeviceId: srcDev.instanceId,
        fromPortId: sPort.id,
        toDeviceId: dstDev.instanceId,
        toPortId: dPort.id,
        type: resolvedCableType,
        color: state.activeCableColor,
        label: `${srcDev.label} (${sPort.label}) -> ${dstDev.label} (${dPort.label})`,
      });
    }

    const created = get().addCablesBatch(pairs);
    set({
      batchPorts: [],
      batchTargetPorts: [],
      pendingPort: null,
      statusToast: `Проложено кабелей: ${created} (${srcDev.label} -> ${dstDev.label}) · Ctrl+Z для отката`,
    });
    return created;
  },

  cancelPendingPort: () => set({ pendingPort: null, batchPorts: [], batchTargetPorts: [] }),

  addCablesBatch: (pairs) => {
    const state = get();
    if (state.readOnly || pairs.length === 0) return 0;

    const occupied = new Set<string>();
    for (const c of state.cables) {
      occupied.add(`${c.fromDeviceId}:${c.fromPortId}`);
      occupied.add(`${c.toDeviceId}:${c.toPortId}`);
    }

    const created: CableConnection[] = [];
    for (const p of pairs) {
      const k1 = `${p.fromDeviceId}:${p.fromPortId}`;
      const k2 = `${p.toDeviceId}:${p.toPortId}`;
      if (k1 === k2 || occupied.has(k1) || occupied.has(k2)) continue;
      occupied.add(k1);
      occupied.add(k2);
      created.push({
        id: makeId('cab'),
        fromDeviceId: p.fromDeviceId,
        fromPortId: p.fromPortId,
        toDeviceId: p.toDeviceId,
        toPortId: p.toPortId,
        type: p.type,
        color: p.color,
        label: p.label,
        sag: state.activeCableSag,
      });
    }

    if (created.length === 0) {
      set({ statusToast: 'Нет свободных совместимых портов для массовой коммутации' });
      return 0;
    }

    set({
      ...pushHistory(state),
      cables: [...state.cables, ...created],
      pendingPort: null,
      statusToast: `Проложено кабелей диапазоном: ${created.length} шт.`,
    });
    return created.length;
  },


  selectCable: (cableId) =>
    set({
      selectedCableId: cableId,
      selectedDeviceId: null,
    }),

  updateCable: (cableId, patch) =>
    set((state) => ({
      ...pushHistory(state),
      cables: state.cables.map((c) => (c.id === cableId ? { ...c, ...patch } : c)),
    })),

  removeCable: (cableId) =>
    set((state) => ({
      ...pushHistory(state),
      cables: state.cables.filter((c) => c.id !== cableId),
      selectedCableId: state.selectedCableId === cableId ? null : state.selectedCableId,
    })),

});
