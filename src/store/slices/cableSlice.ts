import { checkPortCompatibility, resolveDeviceTemplate } from '../../data/catalog';
import { CableConnection, CableType, RackIncomingLine } from '../../types/rack';
import {
  buildRackPatchPanelsFromIncoming,
  isPatchPanelTemplate,
  isPortCompatibleWithIncomingLine,
  TRUNK_CATEGORY_META,
} from '../../utils/patchPanelLogic';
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
  | 'setIncomingLines'
  | 'addManualIncomingLine'
  | 'removeIncomingLine'
  | 'selectIncomingLine'
  | 'openIncomingLineDialog'
  | 'startTerminatingIncomingLine'
  | 'terminateIncomingLine'
  | 'moveIncomingLineToPatchPort'
  | 'toggleIncomingLineSplit100M'
  | 'unterminateIncomingLine'
  | 'autoTerminateIncomingLines'
  | 'autoBuildPatchPanelsFromIncoming'
  | 'rebuildAllPatchPanels'
  | 'setPatchPanelBundleSide'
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

    // === REAR PATCH PANEL TERMINATION FLOW (when user picked an incoming trunk line to punch down) ===
    if (state.pendingIncomingLineId && !state.readOnly) {
      if (!isPatchPanelTemplate(tpl)) {
        set({
          statusToast:
            'Кабель из входящей косы расшивается только в тыл патч-панели или оптического кросса ODF',
        });
        return;
      }
      const ok = get().terminateIncomingLine(state.pendingIncomingLineId, deviceId, portId);
      if (ok) {
        set({ pendingIncomingLineId: null });
      }
      return;
    }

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

  cancelPendingPort: () =>
    set({
      pendingPort: null,
      batchPorts: [],
      batchTargetPorts: [],
      pendingIncomingLineId: null,
    }),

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
      selectedIncomingLineId: null,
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

  setIncomingLines: (lines) =>
    set({
      incomingLines: lines,
    }),

  addManualIncomingLine: (partial) => {
    const state = get();
    const cat = partial?.category ?? 'lan';
    const meta = TRUNK_CATEGORY_META[cat];
    const idx = state.incomingLines.length + 1;
    const id = makeId('trkl');
    const nextLine: RackIncomingLine = {
      id,
      label: partial?.label ?? `${meta.shortLabel}-${String(idx).padStart(2, '0')}`,
      room: partial?.room ?? 'Помещение',
      category: cat,
      medium: partial?.medium ?? meta.medium,
      cableSpec:
        partial?.cableSpec ??
        (meta.medium === 'fiber' ? 'Оптика OS2 4F' : 'UTP 4×2×0.52 Cat6'),
      color: partial?.color ?? meta.color,
      lengthM: partial?.lengthM ?? 22,
      poeW:
        partial?.poeW ??
        (cat === 'cctv'
          ? 12
          : cat === 'wifi'
            ? 15
            : cat === 'skud' || cat === 'intercom'
              ? 10
              : 0),
      entrySide: partial?.entrySide ?? state.rack.trunkEntrySide ?? 'top',
      patchPanelId: partial?.patchPanelId,
      patchPortId: partial?.patchPortId,
    };
    set({
      ...pushHistory(state),
      incomingLines: [...state.incomingLines, nextLine],
      selectedIncomingLineId: id,
      statusToast: `Добавлена входящая линия «${nextLine.label}» в косу шкафа`,
    });
    return id;
  },

  removeIncomingLine: (lineId) =>
    set((state) => ({
      ...pushHistory(state),
      incomingLines: state.incomingLines.filter((ln) => ln.id !== lineId),
      selectedIncomingLineId:
        state.selectedIncomingLineId === lineId ? null : state.selectedIncomingLineId,
      pendingIncomingLineId:
        state.pendingIncomingLineId === lineId ? null : state.pendingIncomingLineId,
    })),

  selectIncomingLine: (lineId) =>
    set({
      selectedIncomingLineId: lineId,
      selectedCableId: null,
    }),

  openIncomingLineDialog: (lineId) =>
    set({
      editingIncomingLineId: lineId,
      selectedIncomingLineId: lineId,
    }),

  startTerminatingIncomingLine: (lineId) =>
    set((state) => {
      if (!lineId) return { pendingIncomingLineId: null };
      const line = state.incomingLines.find((ln) => ln.id === lineId);
      if (!line) return { pendingIncomingLineId: null };
      return {
        pendingIncomingLineId: lineId,
        selectedIncomingLineId: lineId,
        pendingPort: null,
        batchPorts: [],
        batchTargetPorts: [],
        statusToast: `Расшивка «${line.label}»: кликните по свободному порту патч-панели${line.medium === 'fiber' ? ' / ODF' : ''}`,
      };
    }),

  terminateIncomingLine: (lineId, patchPanelId, patchPortId) => {
    const state = get();
    const line = state.incomingLines.find((ln) => ln.id === lineId);
    const panel = state.devices.find((d) => d.instanceId === patchPanelId);
    const tpl = panel ? resolveDeviceTemplate(panel) : null;
    const port = tpl?.ports.find((p) => p.id === patchPortId);
    if (!line || !panel || !tpl || !port || !isPatchPanelTemplate(tpl)) return false;

    if (!isPortCompatibleWithIncomingLine(port, line)) {
      set({
        statusToast:
          line.medium === 'fiber'
            ? `Оптическая линия «${line.label}» расшивается только в оптический порт LC/SFP`
            : `Медная линия UTP «${line.label}» расшивается только в медный порт RJ-45`,
      });
      return false;
    }

    const occupiedRear = state.incomingLines.find(
      (ln) =>
        ln.id !== lineId &&
        ln.patchPanelId === patchPanelId &&
        ln.patchPortId === patchPortId
    );
    if (occupiedRear) {
      set({
        statusToast: `Тыл порта ${panel.label} / ${port.label} уже занят линией «${occupiedRear.label}»`,
      });
      return false;
    }

    set({
      ...pushHistory(state),
      incomingLines: state.incomingLines.map((ln) =>
        ln.id === lineId ? { ...ln, patchPanelId, patchPortId } : ln
      ),
      pendingIncomingLineId: null,
      statusToast: `Расшито в тыл: «${line.label}» -> ${panel.label} (${port.label})`,
    });
    return true;
  },

  moveIncomingLineToPatchPort: (lineId, targetPanelId, targetPortId) => {
    const state = get();
    if (state.readOnly) return false;
    const line = state.incomingLines.find((ln) => ln.id === lineId);
    const panel = state.devices.find((d) => d.instanceId === targetPanelId);
    const tpl = panel ? resolveDeviceTemplate(panel) : null;
    if (!line || !panel || !tpl || !isPatchPanelTemplate(tpl)) return false;

    const findOccupant = (pId: string) =>
      state.incomingLines.find(
        (ln) => ln.id !== lineId && ln.patchPanelId === targetPanelId && ln.patchPortId === pId
      );

    let chosenPort = targetPortId ? tpl.ports.find((p) => p.id === targetPortId) : undefined;
    if (chosenPort) {
      if (!isPortCompatibleWithIncomingLine(chosenPort, line)) {
        set({
          statusToast:
            line.medium === 'fiber'
              ? `Оптика «${line.label}» подключается только в порт LC/SFP`
              : `UTP «${line.label}» подключается только в медный порт RJ-45`,
        });
        return false;
      }
      // Strictly block occupied ports — no swap!
      const occ = findOccupant(chosenPort.id);
      if (occ) {
        set({
          statusToast: `Порт ${panel.label} / ${chosenPort.label} занят («${occ.label}») — выберите свободный порт`,
        });
        return false;
      }
    } else {
      chosenPort = tpl.ports.find(
        (p) => isPortCompatibleWithIncomingLine(p, line) && !findOccupant(p.id)
      );
      if (!chosenPort) {
        set({
          statusToast: `На панели «${panel.label}» нет свободных совместимых портов`,
        });
        return false;
      }
    }

    set({
      ...pushHistory(state),
      incomingLines: state.incomingLines.map((ln) =>
        ln.id === lineId ? { ...ln, patchPanelId: targetPanelId, patchPortId: chosenPort!.id } : ln
      ),
      statusToast: `Кабель «${line.label}» перенесён -> ${panel.label} (${chosenPort.label})`,
    });
    return true;
  },

  toggleIncomingLineSplit100M: (lineId) => {
    const state = get();
    if (state.readOnly) return;
    const line = state.incomingLines.find((ln) => ln.id === lineId);
    if (!line || line.medium !== 'utp') return;

    // Collapse back to 1 full 8-wire 1000Mbps line if already split
    if (line.splitPairGroupId) {
      const grp = line.splitPairGroupId;
      const mates = state.incomingLines.filter((ln) => ln.splitPairGroupId === grp);
      const keepA = mates.find((ln) => ln.splitMode !== 'split-B') ?? line;
      const dropIds = new Set(mates.filter((m) => m.id !== keepA.id).map((m) => m.id));
      const cleanLabel = keepA.label.replace(/\/[AB]$/i, '').replace(/\s*\(4ж-[AB]\)$/i, '');
      set({
        ...pushHistory(state),
        incomingLines: state.incomingLines
          .filter((ln) => !dropIds.has(ln.id))
          .map((ln) =>
            ln.id === keepA.id
              ? {
                  ...ln,
                  label: cleanLabel,
                  cableSpec: 'UTP Cat6',
                  splitMode: 'none',
                  splitPairGroupId: undefined,
                  maxSpeedMbps: 1000,
                }
              : ln
          ),
        editingIncomingLineId: keepA.id,
        statusToast: `«${cleanLabel}»: восстановлен 8-жильный режим 1 Гбит/с`,
      });
      return;
    }

    // Split single 8-core UTP into 2×100Mbps channels (A + B) and try to place B right next to A!
    const grpId = makeId('sp');
    const cleanBase = line.label.replace(/\/[AB]$/i, '');
    let bPanelId: string | undefined;
    let bPortId: string | undefined;

    if (line.patchPanelId) {
      const panel = state.devices.find((d) => d.instanceId === line.patchPanelId);
      const tpl = panel ? resolveDeviceTemplate(panel) : null;
      if (panel && tpl) {
        const occupied = new Set(
          state.incomingLines
            .filter((ln) => ln.patchPanelId === panel.instanceId && ln.patchPortId)
            .map((ln) => ln.patchPortId!)
        );
        const curIdx = tpl.ports.findIndex((p) => p.id === line.patchPortId);
        // Prefer immediate next free RJ-45 port on same panel
        const nextPort =
          tpl.ports.slice(Math.max(0, curIdx + 1)).find((p) => p.kind === 'rj45' && !occupied.has(p.id)) ??
          tpl.ports.find((p) => p.kind === 'rj45' && !occupied.has(p.id));
        if (nextPort) {
          bPanelId = panel.instanceId;
          bPortId = nextPort.id;
        }
      }
    }

    const lineB: RackIncomingLine = {
      ...line,
      id: makeId('trksb'),
      label: `${cleanBase}/B`,
      cableSpec: '1×UTP Cat6 (Сплит B: син+кор · 100М)',
      splitMode: 'split-B',
      splitPairGroupId: grpId,
      maxSpeedMbps: 100,
      patchPanelId: bPanelId,
      patchPortId: bPortId,
    };

    const nextLines: RackIncomingLine[] = [];
    for (const ln of state.incomingLines) {
      if (ln.id === line.id) {
        nextLines.push({
          ...ln,
          label: `${cleanBase}/A`,
          cableSpec: '1×UTP Cat6 (Сплит A: ор+зел · 100М)',
          splitMode: 'split-A',
          splitPairGroupId: grpId,
          maxSpeedMbps: 100,
        });
        nextLines.push(lineB);
      } else {
        nextLines.push(ln);
      }
    }

    set({
      ...pushHistory(state),
      incomingLines: nextLines,
      statusToast: bPortId
        ? `Кабель «${cleanBase}» расщеплён на 2×100 Мбит/с (канал B посажен в соседний порт)`
        : `Кабель «${cleanBase}» расщеплён на 2×100 Мбит/с — на панели нет свободного порта для канала B`,
    });
  },

  unterminateIncomingLine: (lineId) =>
    set((state) => {
      const line = state.incomingLines.find((ln) => ln.id === lineId);
      if (!line) return state;
      return {
        ...pushHistory(state),
        incomingLines: state.incomingLines.map((ln) =>
          ln.id === lineId ? { ...ln, patchPanelId: undefined, patchPortId: undefined } : ln
        ),
        statusToast: `Линия «${line.label}» возвращена в нерасшитую косу`,
      };
    }),

  autoTerminateIncomingLines: (opts) => {
    const state = get();
    if (state.readOnly) return 0;

    // Group order for clean structured dressing: LAN -> Wi-Fi -> CCTV -> SKUD -> Intercom -> Fiber
    const catOrder: Record<string, number> = {
      lan: 0,
      wifi: 1,
      cctv: 2,
      skud: 3,
      intercom: 4,
      fiber: 5,
    };

    const candidates = state.incomingLines
      .filter((ln) => !ln.patchPanelId && (!opts?.category || ln.category === opts.category))
      .sort((a, b) => {
        const d = (catOrder[a.category] ?? 9) - (catOrder[b.category] ?? 9);
        return d !== 0 ? d : a.label.localeCompare(b.label, 'ru');
      });

    if (candidates.length === 0) {
      set({ statusToast: 'Все линии из косы уже расшиты' });
      return 0;
    }

    // Collect available patch panels & ODFs sorted top-to-bottom by unit
    const panels = state.devices
      .filter((d) => {
        if (opts?.patchPanelId && d.instanceId !== opts.patchPanelId) return false;
        return isPatchPanelTemplate(resolveDeviceTemplate(d));
      })
      .sort((a, b) => b.startUnit - a.startUnit);

    if (panels.length === 0) {
      set({
        statusToast:
          'В шкафу нет патч-панели или ODF — добавьте патч-панель из каталога для расшивки косы',
      });
      return 0;
    }

    const usedRear = new Set<string>(
      state.incomingLines
        .filter((ln) => ln.patchPanelId && ln.patchPortId)
        .map((ln) => `${ln.patchPanelId}:${ln.patchPortId}`)
    );

    const assignments = new Map<string, { panelId: string; portId: string }>();

    for (const ln of candidates) {
      let placed = false;
      for (const panel of panels) {
        const tpl = resolveDeviceTemplate(panel);
        if (!tpl) continue;
        const startIdx =
          opts?.patchPanelId === panel.instanceId && opts?.startPortIndex !== undefined
            ? Math.max(0, opts.startPortIndex)
            : 0;
        for (let i = startIdx; i < tpl.ports.length; i++) {
          const p = tpl.ports[i];
          if (!isPortCompatibleWithIncomingLine(p, ln)) continue;
          const key = `${panel.instanceId}:${p.id}`;
          if (usedRear.has(key)) continue;
          usedRear.add(key);
          assignments.set(ln.id, { panelId: panel.instanceId, portId: p.id });
          placed = true;
          break;
        }
        if (placed) break;
      }
    }

    if (assignments.size === 0) {
      set({ statusToast: 'Нет свободных совместимых портов в патч-панелях / ODF' });
      return 0;
    }

    set({
      ...pushHistory(state),
      incomingLines: state.incomingLines.map((ln) => {
        const asg = assignments.get(ln.id);
        return asg ? { ...ln, patchPanelId: asg.panelId, patchPortId: asg.portId } : ln;
      }),
      pendingIncomingLineId: null,
      statusToast: `Расшито линий из косы: ${assignments.size} из ${candidates.length} · Ctrl+Z для отката`,
    });
    return assignments.size;
  },

  autoBuildPatchPanelsFromIncoming: () => {
    const state = get();
    if (state.readOnly) return 0;

    const result = buildRackPatchPanelsFromIncoming(
      state.rack,
      state.devices,
      state.incomingLines
    );
    if (result.totalCandidates === 0) {
      set({ statusToast: 'Все линии из косы уже расшиты в патч-панели' });
      return 0;
    }
    if (result.placedPanelCount === 0) {
      set({
        statusToast:
          'В шкафу нет свободных юнитов для установки патч-панелей — увеличьте высоту шкафа (U)',
      });
      return 0;
    }

    set({
      ...pushHistory(state),
      devices: [...state.devices, ...result.addedDevices],
      incomingLines: result.updatedIncomingLines,
      pendingIncomingLineId: null,
      statusToast:
        result.skippedPanels > 0
          ? `Установлено патч-панелей: ${result.placedPanelCount}, расшито ${result.terminatedCount} из ${result.totalCandidates} линий (не хватило юнитов для ${result.skippedPanels} пан.)`
          : `Установлено патч-панелей: ${result.placedPanelCount} (расшито ${result.terminatedCount} линий с 2D-плана) · Ctrl+Z для отката`,
    });
    return result.terminatedCount;
  },

  rebuildAllPatchPanels: () => {
    const state = get();
    if (state.readOnly || state.incomingLines.length === 0) return 0;

    // Keep all non-patch devices and any patch panel that already has front patch cords plugged in
    const frontPatchedDeviceIds = new Set<string>();
    for (const c of state.cables) {
      frontPatchedDeviceIds.add(c.fromDeviceId);
      frontPatchedDeviceIds.add(c.toDeviceId);
    }
    const keptDevices = state.devices.filter((d) => {
      const tpl = resolveDeviceTemplate(d);
      if (!isPatchPanelTemplate(tpl)) return true;
      return frontPatchedDeviceIds.has(d.instanceId);
    });
    const keptIds = new Set(keptDevices.map((d) => d.instanceId));
    const clearedLines = state.incomingLines.map((ln) =>
      ln.patchPanelId && keptIds.has(ln.patchPanelId)
        ? ln
        : { ...ln, patchPanelId: undefined, patchPortId: undefined }
    );

    const built = buildRackPatchPanelsFromIncoming(state.rack, keptDevices, clearedLines);
    set({
      ...pushHistory(state),
      devices: [...keptDevices, ...built.addedDevices],
      incomingLines: built.updatedIncomingLines,
      pendingIncomingLineId: null,
      statusToast: `Пересобрано патч-панелей: ${built.placedPanelCount} (расшито ${built.terminatedCount} линий)`,
    });
    return built.terminatedCount;
  },

  setPatchPanelBundleSide: (deviceId, side) =>
    set((state) => ({
      ...pushHistory(state),
      devices: state.devices.map((d) =>
        d.instanceId === deviceId ? { ...d, patchBundleSide: side } : d
      ),
      statusToast:
        side === 'split'
          ? 'Укладка косы: симметрично (1–12 слева, 13–24 справа)'
          : side === 'left'
            ? 'Укладка косы: единый жгут слева'
            : 'Укладка косы: единый жгут справа',
    })),

});
