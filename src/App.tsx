import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Eye,
  Package,
  Redo2,
  Save,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import './styles/project-manager.css';
import './styles/mobile.css';
import type { ContextMenuNode } from './components/CascadeContextMenu';
import { DeviceContextAndSpecs } from './components/DeviceContextAndSpecs';
import { DockWorkspaceLayout, useDockLayoutStore } from './components/DockWorkspaceLayout';
import { IncomingLineDialog } from './components/IncomingLineDialog';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { ProjectManager } from './components/ProjectManager';
import { Rack2DWorkspace } from './components/Rack2DWorkspace';
import { TopBar } from './components/TopBar';
import { ViewportHud } from './components/ViewportHud';
import type { ElectricalPanelEntry, ElectricalProjectData } from './modules/electrical/types';
import { useElectricalStore } from './modules/electrical/useElectricalStore';
import { DEFAULT_WIZARD_INPUT, generatePanelFromWizard } from './modules/electrical/wizardGenerator';
import type { FloorplanItem } from './modules/floorplan/types';
import { useFloorplanStore } from './modules/floorplan/useFloorplanStore';
import { DragDropHandlers, RackScene, ScreenshotCaptureFn } from './scene/RackScene';
import { useRackStore } from './store/useRackStore';
import { getHotkeyLabel, matchesHotkey, useWorkspacePrefsStore } from './store/useWorkspacePrefsStore';
import {
  findAdjacentElectricalPanelsInSameRoom,
  syncFloorplanRoutesToElectricalCables,
  syncFloorplanRoutesToRackIncomingLines,
} from './utils/floorplanBridge';
import { buildRackPatchPanelsFromIncoming } from './utils/patchPanelLogic';

const DatacenterWorkspace = lazy(() =>
  import('./components/DatacenterWorkspace').then((m) => ({ default: m.DatacenterWorkspace }))
);
const GostDrawingWorkspace = lazy(() =>
  import('./components/GostDrawingWorkspace').then((m) => ({ default: m.GostDrawingWorkspace }))
);
const ElectricalWorkspace = lazy(() => import('./modules/electrical/ElectricalWorkspace'));
const FloorplanWorkspace = lazy(() => import('./modules/floorplan/FloorplanWorkspace'));
import {
  compressThumbnailDataUrl,
  computeProjectMeta,
  generateSchematicThumbnail,
  listProjects,
  saveProjectRecord,
  StoredProjectRecord,
} from './utils/projectLibrary';

export const App: React.FC = () => {
  const screenshotFnRef = useRef<ScreenshotCaptureFn | null>(null);
  const dragDropRef = useRef<DragDropHandlers | null>(null);
  const skipNextAutosaveRef = useRef(true);
  const autosaveTimerRef = useRef<number | null>(null);
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'left' | 'right'>('none');
  const [rackPanelCtx, setRackPanelCtx] = useState<{ x: number; y: number } | null>(null);
  const rackRmbRef = useRef<{ x: number; y: number } | null>(null);
  const [nestedContainer, setNestedContainer] = useState<{
    itemId: string;
    kind: 'rack' | 'electrical';
    itemLabel: string;
  } | null>(null);

  const theme = useRackStore((s) => s.theme);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const mode = useRackStore((s) => s.mode);
  const currentProjectId = useRackStore((s) => s.currentProjectId);
  const currentProjectName = useRackStore((s) => s.currentProjectName);
  const projectSaveStatus = useRackStore((s) => s.projectSaveStatus);
  const projectManagerOpen = useRackStore((s) => s.projectManagerOpen);
  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const gost = useRackStore((s) => s.gost);
  const dcConfig = useRackStore((s) => s.dcConfig);
  const dcRacks = useRackStore((s) => s.dcRacks);
  const dcLinks = useRackStore((s) => s.dcLinks);
  const customTemplates = useRackStore((s) => s.customTemplates);
  const elecPanels = useElectricalStore((s) => s.panels);
  const elecActivePanelId = useElectricalStore((s) => s.activePanelId);
  const elecEnclosure = useElectricalStore((s) => s.enclosure);
  const elecModules = useElectricalStore((s) => s.modules);
  const elecWires = useElectricalStore((s) => s.wires);
  const elecOutgoing = useElectricalStore((s) => s.outgoingCables);
  const fpWalls = useFloorplanStore((s) => s.walls);
  const fpOpenings = useFloorplanStore((s) => s.openings);
  const fpRooms = useFloorplanStore((s) => s.rooms);
  const fpItems = useFloorplanStore((s) => s.items);
  const fpRoutes = useFloorplanStore((s) => s.routes);
  const fpUnderlay = useFloorplanStore((s) => s.underlay);
  const fpDisplayMode = useFloorplanStore((s) => s.displayMode);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const registerScreenshot = useCallback((fn: ScreenshotCaptureFn) => {
    screenshotFnRef.current = fn;
  }, []);

  const registerDragDrop = useCallback((handlers: DragDropHandlers) => {
    dragDropRef.current = handlers;
  }, []);

  const hasLive3dCanvas = () => {
    const st = useRackStore.getState();
    if (st.mode === 'build' || st.mode === 'cable') return true;
    if (st.mode === 'dc') {
      return st.dcSubMode === 'hall' || st.dcEditViewMode === 'build' || st.dcEditViewMode === 'cable';
    }
    return false;
  };

  const takeScreenshot = useCallback(() => {
    if (!hasLive3dCanvas()) return null;
    return screenshotFnRef.current ? screenshotFnRef.current() : null;
  }, []);

  const takeTransparentThumbnail = useCallback(() => {
    if (!hasLive3dCanvas()) return null;
    return screenshotFnRef.current ? screenshotFnRef.current({ transparent: true }) : null;
  }, []);

  const syncNestedContainerToFloorplan = useCallback(() => {
    if (!nestedContainer) return;
    const fpStore = useFloorplanStore.getState();
    if (nestedContainer.kind === 'electrical') {
      const elecData = useElectricalStore.getState().exportElectricalProject();
      const linkedPanels = (elecData.panels ?? []).filter((p) => p.floorplanItemId);
      if (linkedPanels.length > 0) {
        for (const p of linkedPanels) {
          fpStore.updateItemNestedElectrical(p.floorplanItemId!, {
            version: 1,
            savedAt: elecData.savedAt,
            enclosure: p.enclosure,
            modules: p.modules,
            wires: p.wires,
            outgoingCables: p.outgoingCables,
            wireGroups: p.wireGroups,
            wizardInput: elecData.wizardInput,
            disclaimerAccepted: elecData.disclaimerAccepted,
          });
        }
      } else {
        fpStore.updateItemNestedElectrical(nestedContainer.itemId, elecData);
      }
    } else {
      const st = useRackStore.getState();
      fpStore.updateItemNestedRack(nestedContainer.itemId, {
        rack: st.rack,
        devices: st.devices,
        cables: st.cables,
        incomingLines: st.incomingLines,
        gost: st.gost,
      });
    }
  }, [nestedContainer]);

  const persistCurrentProject = useCallback(
    async (opts?: { captureThumb?: boolean; silent?: boolean }) => {
      const store = useRackStore.getState();
      if (store.readOnly) return;

      store.setProjectSaveStatus('saving');
      let data = store.exportProject();

      // If currently editing a nested cabinet/panel opened from a 2D floorplan, save the parent floorplan!
      if (nestedContainer) {
        syncNestedContainerToFloorplan();
        const fpData = useFloorplanStore.getState().exportFloorplanProject();
        data = {
          version: 1,
          savedAt: new Date().toISOString(),
          rack: { ...store.rack, name: fpData.name || store.currentProjectName },
          devices: [],
          cables: [],
          floorplan: fpData,
        };
      }

      const { kind, meta } = computeProjectMeta(data);
      const now = new Date().toISOString();

      const existingList = await listProjects();
      const existing = store.currentProjectId
        ? existingList.find((p) => p.id === store.currentProjectId) ?? null
        : null;

      let thumbnailDataUrl: string | null = existing?.thumbnailDataUrl ?? null;
      if (opts?.captureThumb && kind !== 'floorplan') {
        const rawShot = takeTransparentThumbnail();
        if (rawShot) {
          const compressed = await compressThumbnailDataUrl(rawShot);
          if (compressed) thumbnailDataUrl = compressed;
        }
      }
      if (
        kind === 'floorplan' ||
        !thumbnailDataUrl ||
        thumbnailDataUrl.startsWith('data:image/svg+xml')
      ) {
        thumbnailDataUrl = generateSchematicThumbnail(data, 'dark');
      }

      const id =
        existing?.id ??
        store.currentProjectId ??
        `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const name =
        existing?.name ||
        store.currentProjectName ||
        (kind === 'datacenter' ? data.datacenter?.config?.name : data.rack.name) ||
        'Без названия';

      const record: StoredProjectRecord = {
        id,
        name,
        folderId: existing?.folderId ?? null,
        starred: existing?.starred ?? false,
        kind,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        thumbnailDataUrl,
        meta,
        data,
      };

      await saveProjectRecord(record);
      if (store.currentProjectId !== id) {
        store.setCurrentProjectMeta(id, name);
      }
      store.setProjectSaveStatus('saved', now);
      if (!opts?.silent) {
        store.setToast(`Проект сохранён: ${name}`);
      }
    },
    [takeTransparentThumbnail, nestedContainer, syncNestedContainerToFloorplan]
  );

  // Clear nested container context whenever switching to another project
  useEffect(() => {
    skipNextAutosaveRef.current = true;
    setNestedContainer(null);
  }, [currentProjectId]);

  // Debounced 1.5s auto-save whenever project data changes
  useEffect(() => {
    if (projectManagerOpen || !currentProjectId) return;
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }

    useRackStore.getState().setProjectSaveStatus('saving');
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void persistCurrentProject({ captureThumb: true, silent: true });
    }, 1500);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [
    projectManagerOpen,
    currentProjectId,
    rack,
    devices,
    cables,
    gost,
    dcConfig,
    dcRacks,
    dcLinks,
    customTemplates,
    elecPanels,
    elecActivePanelId,
    elecEnclosure,
    elecModules,
    elecWires,
    elecOutgoing,
    fpWalls,
    fpOpenings,
    fpRooms,
    fpItems,
    fpRoutes,
    fpUnderlay,
    fpDisplayMode,
    persistCurrentProject,
  ]);

  const handleOpenNestedContainer = useCallback((item: FloorplanItem) => {
    const store = useRackStore.getState();
    const fpState = useFloorplanStore.getState();
    if (item.kind === 'elec-panel') {
      const makeEmptyPanelData = (panelItem: FloorplanItem): ElectricalProjectData => {
        const gen = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
        return {
          version: 1,
          savedAt: new Date().toISOString(),
          enclosure: {
            ...gen.enclosure,
            name: panelItem.label,
            railsCount: 3,
            modulesPerRail: 12,
            totalModules: 36,
          },
          modules: [],
          wires: [],
          outgoingCables: [],
          wizardInput: DEFAULT_WIZARD_INPUT,
        };
      };

      // Automatically detect adjacent electrical panels strictly inside the SAME room (no wall between them)
      const cluster = findAdjacentElectricalPanelsInSameRoom(
        item,
        fpState.items,
        fpState.walls,
        fpState.rooms
      );

      const clusterEntries: ElectricalPanelEntry[] = cluster.map((p, idx) => {
        const baseData = p.nestedElectrical ?? makeEmptyPanelData(p);
        const syncedOutgoing = syncFloorplanRoutesToElectricalCables(
          p,
          fpState.items,
          fpState.routes,
          fpState.rooms,
          fpState.ceilingHeightMm,
          baseData.outgoingCables ?? [],
          baseData.modules ?? [],
          baseData.enclosure.incomingEntrySide ?? 'top'
        );
        return {
          id: `fp-panel-${p.id}`,
          code: p.label,
          floorplanItemId: p.id,
          sideOrder: idx,
          enclosure: { ...baseData.enclosure, name: baseData.enclosure.name || p.label },
          modules: baseData.modules ?? [],
          wires: baseData.wires ?? [],
          outgoingCables: syncedOutgoing,
          wireGroups: baseData.wireGroups ?? [],
        };
      });

      const activeEntry =
        clusterEntries.find((e) => e.floorplanItemId === item.id) ?? clusterEntries[0];

      useElectricalStore.getState().loadElectricalProject({
        version: 1,
        savedAt: new Date().toISOString(),
        enclosure: activeEntry.enclosure,
        modules: activeEntry.modules,
        wires: activeEntry.wires,
        outgoingCables: activeEntry.outgoingCables,
        wireGroups: activeEntry.wireGroups,
        panels: clusterEntries,
        activePanelId: activeEntry.id,
        wizardInput: item.nestedElectrical?.wizardInput ?? DEFAULT_WIZARD_INPUT,
      });
      setNestedContainer({ itemId: item.id, kind: 'electrical', itemLabel: item.label });
      store.setMode('electrical');

      const fpCableCount = activeEntry.outgoingCables.filter((c) =>
        c.id.startsWith('fp-ecab-')
      ).length;
      if (clusterEntries.length > 1) {
        const neighborCodes = clusterEntries
          .filter((e) => e.id !== activeEntry.id)
          .map((e) => e.code)
          .join(', ');
        useElectricalStore
          .getState()
          .setToast(
            `Открыт ${activeEntry.code} рядом с ${neighborCodes} (в одном помещении)` +
              (fpCableCount > 0 ? ` · кабелей с плана: ${fpCableCount}` : '')
          );
      } else if (activeEntry.modules.length === 0 && fpCableCount > 0) {
        useElectricalStore
          .getState()
          .setToast(
            `Заведено кабелей с 2D-плана: ${fpCableCount} шт. — нажмите «Собрать щит по кабелям»`
          );
      } else if (fpCableCount > 0) {
        useElectricalStore
          .getState()
          .setToast(`Заведены силовые линии с 2D-плана: ${fpCableCount} шт.`);
      }
      return;
    }

    if (item.kind === 'rack-floor' || item.kind === 'rack-wall') {
      const isWall = item.kind === 'rack-wall';
      const defaultUnits = isWall ? 12 : 42;
      const baseNested = item.nestedRack ?? {
        rack: {
          ...store.rack,
          name: item.label,
          units: defaultUnits,
          widthMm: item.widthMm >= 800 ? (800 as const) : (600 as const),
          depthMm: item.depthMm,
          structure: isWall ? ('wall-cabinet' as const) : ('cabinet' as const),
          trunkEntrySide: 'top' as const,
        },
        devices: [],
        cables: [],
        incomingLines: [],
      };
      const syncedIncoming = syncFloorplanRoutesToRackIncomingLines(
        item,
        fpState.items,
        fpState.routes,
        fpState.rooms,
        fpState.ceilingHeightMm,
        baseNested.incomingLines ?? [],
        baseNested.rack.trunkEntrySide ?? 'top'
      );

      // Automatically install required 24p/48p patch panels & ODFs and terminate incoming plan cables on open!
      let finalDevices = baseNested.devices;
      let finalIncoming = syncedIncoming;
      let autoBuiltPanels = 0;
      let autoTerminated = 0;
      let skippedPanels = 0;

      if (syncedIncoming.some((l) => !l.patchPanelId)) {
        const built = buildRackPatchPanelsFromIncoming(
          baseNested.rack,
          baseNested.devices,
          syncedIncoming
        );
        if (built.placedPanelCount > 0) {
          finalDevices = [...baseNested.devices, ...built.addedDevices];
          finalIncoming = built.updatedIncomingLines;
          autoBuiltPanels = built.placedPanelCount;
          autoTerminated = built.terminatedCount;
          skippedPanels = built.skippedPanels;
        }
      }

      store.importProject({
        version: 1,
        savedAt: new Date().toISOString(),
        rack: baseNested.rack,
        devices: finalDevices,
        cables: baseNested.cables,
        incomingLines: finalIncoming,
        gost: baseNested.gost,
      });
      setNestedContainer({ itemId: item.id, kind: 'rack', itemLabel: item.label });
      store.setMode('build');
      if (autoBuiltPanels > 0) {
        store.setToast(
          skippedPanels > 0
            ? `Автосборка: ${autoBuiltPanels} патч-панелей, расшито ${autoTerminated} из ${finalIncoming.length} линий (увеличьте шкаф для остальных)`
            : `Автосборка с 2D-плана: ${autoBuiltPanels} патч-панелей, расшито ${autoTerminated} линий (клик по косе/порту — перенос)`
        );
      } else if (finalIncoming.length > 0) {
        store.setToast(`Синхронизировано линий с 2D-плана: ${finalIncoming.length}`);
      }
    }
  }, []);

  const handleBackToFloorplan = useCallback(async () => {
    syncNestedContainerToFloorplan();
    setNestedContainer(null);
    useRackStore.getState().setMode('floorplan');
    await persistCurrentProject({ captureThumb: false, silent: true });
    useFloorplanStore.getState().setToast('Изменения сохранены на 2D-план помещения');
  }, [syncNestedContainerToFloorplan, persistCurrentProject]);

  const handleTransferFloorplanCable = useCallback(
    (cableId: string, targetFloorplanItemId: string) => {
      if (!cableId.startsWith('fp-ecab-')) return;
      const routeId = cableId.slice('fp-ecab-'.length);
      useFloorplanStore.getState().reassignPowerRoutePanel(routeId, targetFloorplanItemId);
    },
    []
  );

  const handleOpenProjectManager = useCallback(async () => {
    if (useRackStore.getState().currentProjectId) {
      await persistCurrentProject({ captureThumb: true, silent: true });
    }
    useRackStore.getState().setProjectManagerOpen(true);
  }, [persistCurrentProject]);

  const handleManualSave = useCallback(() => {
    void persistCurrentProject({ captureThumb: true, silent: false });
  }, [persistCurrentProject]);

  const handleViewportDragOver = useCallback((e: React.DragEvent<HTMLElement>) => {
    const templateId =
      useRackStore.getState().placingTemplateId || e.dataTransfer.getData('text/plain');
    if (!templateId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dragDropRef.current?.onDragOverPoint(e.clientX, e.clientY, templateId);
  }, []);

  const handleViewportDrop = useCallback((e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    const templateId =
      e.dataTransfer.getData('text/plain') || useRackStore.getState().placingTemplateId;
    if (!templateId) return;
    dragDropRef.current?.onDropPoint(e.clientX, e.clientY, templateId);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const prefs = useWorkspacePrefsStore.getState();
      if (prefs.settingsModalOpen) return;
      const store = useRackStore.getState();

      // Save shortcut (works in EN & RU layouts across all workspaces)
      if (matchesHotkey(e, 'save')) {
        e.preventDefault();
        if (!store.projectManagerOpen) {
          void persistCurrentProject({ captureThumb: true, silent: false });
        }
        return;
      }

      if (store.projectManagerOpen || store.mode === 'electrical' || store.mode === 'floorplan') return;

      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (isEditingText) return;

      if (matchesHotkey(e, 'undo')) {
        e.preventDefault();
        store.undo();
        return;
      }
      if (matchesHotkey(e, 'redo')) {
        e.preventDefault();
        store.redo();
        return;
      }
      if (matchesHotkey(e, 'copy')) {
        const ids =
          prefs.rackMultiSelectedIds.length > 0
            ? prefs.rackMultiSelectedIds
            : store.selectedDeviceId
              ? [store.selectedDeviceId]
              : [];
        if (ids.length > 0) {
          e.preventDefault();
          prefs.setRackClipboard(ids);
          store.setToast(
            ids.length > 1
              ? `Скопировано устройств: ${ids.length}`
              : `Скопировано: ${store.devices.find((d) => d.instanceId === ids[0])?.label ?? 'устройство'}`
          );
        }
        return;
      }
      if (matchesHotkey(e, 'paste')) {
        if (prefs.rackClipboardDeviceIds.length > 0 && !store.readOnly) {
          e.preventDefault();
          let okCount = 0;
          for (const id of prefs.rackClipboardDeviceIds) {
            if (store.duplicateDeviceSmart(id)) okCount++;
          }
          if (okCount > 1) {
            store.setToast(`Вставлено устройств: ${okCount}`);
          }
        }
        return;
      }
      if (matchesHotkey(e, 'duplicate')) {
        if (store.selectedDeviceId && !store.readOnly) {
          e.preventDefault();
          store.duplicateDeviceSmart(store.selectedDeviceId);
        }
        return;
      }
      if (matchesHotkey(e, 'fitView') || matchesHotkey(e, 'camIso')) {
        e.preventDefault();
        store.triggerCamera('iso');
        return;
      }
      if (matchesHotkey(e, 'camFront')) {
        e.preventDefault();
        store.triggerCamera('front');
        return;
      }
      if (matchesHotkey(e, 'camRear')) {
        e.preventDefault();
        store.triggerCamera('rear');
        return;
      }
      if (matchesHotkey(e, 'camSide')) {
        e.preventDefault();
        store.triggerCamera('side');
        return;
      }
      if (matchesHotkey(e, 'toggleThermalOrBench')) {
        e.preventDefault();
        store.toggleThermalMode();
        return;
      }
      if (matchesHotkey(e, 'toggleCleanScreen')) {
        e.preventDefault();
        const lk = store.mode === 'dc' ? 'datacenter' : 'rack';
        const dStore = useDockLayoutStore.getState();
        const curLayout = dStore.layouts[lk];
        const allCollapsed = Boolean(
          curLayout && curLayout.groups.every((g) => g.dock === 'collapsed')
        );
        dStore.applyPreset(lk, allCollapsed ? 'default' : 'clean');
        return;
      }

      if (e.key === 'Enter' && store.batchPorts.length > 0 && store.batchTargetPorts.length > 0) {
        e.preventDefault();
        store.commitBatchPorts();
      } else if (matchesHotkey(e, 'escape')) {
        setMobileDrawer('none');
        prefs.setRackMultiSelected([]);
        store.startPlacingDevice(null);
        store.startMovingDevice(null);
        store.cancelPendingPort();
      } else if (matchesHotkey(e, 'delete')) {
        if (prefs.rackMultiSelectedIds.length > 0) {
          e.preventDefault();
          for (const id of prefs.rackMultiSelectedIds) {
            store.removeDevice(id);
          }
          prefs.setRackMultiSelected([]);
        } else if (store.selectedDeviceId) {
          e.preventDefault();
          store.removeDevice(store.selectedDeviceId);
        } else if (store.selectedCableId) {
          e.preventDefault();
          store.removeCable(store.selectedCableId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [persistCurrentProject]);

  if (mode === 'floorplan') {
    return (
      <>
        <Suspense
          fallback={
            <div className="pm-loading" style={{ height: '100vh' }}>
              Загрузка редактора 2D-плана помещения...
            </div>
          }
        >
          <FloorplanWorkspace
            projectName={currentProjectName}
            saveStatus={projectSaveStatus}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenProjectManager={handleOpenProjectManager}
            onManualSave={handleManualSave}
            onOpenNestedContainer={handleOpenNestedContainer}
          />
        </Suspense>
        <ProjectManager />
      </>
    );
  }

  if (mode === 'electrical') {
    return (
      <>
        <Suspense
          fallback={
            <div className="pm-loading" style={{ height: '100vh' }}>
              Загрузка модуля «Электрощиты DIN»...
            </div>
          }
        >
          <ElectricalWorkspace
            projectName={nestedContainer ? `${currentProjectName} / ${nestedContainer.itemLabel}` : currentProjectName}
            saveStatus={projectSaveStatus}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenProjectManager={handleOpenProjectManager}
            onManualSave={handleManualSave}
            onBackToFloorplan={nestedContainer ? handleBackToFloorplan : undefined}
            floorplanBackLabel="На план"
            floorplanOtherPanels={
              nestedContainer?.kind === 'electrical'
                ? fpItems
                    .filter((i) => i.kind === 'elec-panel')
                    .map((i) => ({
                      id: i.id,
                      code: i.label,
                      name: i.nestedElectrical?.enclosure.name || i.label,
                    }))
                : undefined
            }
            onTransferFloorplanCable={
              nestedContainer?.kind === 'electrical' ? handleTransferFloorplanCable : undefined
            }
          />
        </Suspense>
        <ProjectManager />
      </>
    );
  }

  return (
    <div className="app-shell">
      <TopBar
        onTakeScreenshot={takeScreenshot}
        onOpenProjectManager={handleOpenProjectManager}
        onManualSave={handleManualSave}
        onBackToFloorplan={nestedContainer ? handleBackToFloorplan : undefined}
        floorplanBackLabel="На план"
      />
      {mode === 'dc' ? (
        <Suspense fallback={<div className="pm-loading">Загрузка Зала ЦОД...</div>}>
          <DatacenterWorkspace
            onRegisterScreenshot={registerScreenshot}
            onRegisterDragDrop={registerDragDrop}
            onViewportDragOver={handleViewportDragOver}
            onViewportDrop={handleViewportDrop}
          />
        </Suspense>
      ) : mode === 'gost' ? (
        <main className="workspace">
          <Suspense fallback={<div className="pm-loading">Загрузка чертежа ГОСТ...</div>}>
            <GostDrawingWorkspace />
          </Suspense>
        </main>
      ) : (
        <DockWorkspaceLayout
          layoutKey="rack"
          className="workspace"
          defaultColumnWidthPx={288}
          mobileDrawer={mobileDrawer}
          onCloseMobileDrawer={() => setMobileDrawer('none')}
          contextMenu={rackPanelCtx}
          contextMenuItems={((): ContextMenuNode[] => {
            const st = useRackStore.getState();
            const prefs = useWorkspacePrefsStore.getState();
            const selIds =
              prefs.rackMultiSelectedIds.length > 0
                ? prefs.rackMultiSelectedIds
                : st.selectedDeviceId
                  ? [st.selectedDeviceId]
                  : [];
            const doorsVisible =
              st.rack.frontDoorType !== 'none' || st.rack.rearDoorType !== 'none';
            return [
              {
                kind: 'action',
                prefId: 'common.copy',
                label: selIds.length > 1 ? `Копировать (${selIds.length})` : 'Копировать',
                shortcut: getHotkeyLabel('copy'),
                icon: <Copy size={13} />,
                disabled: selIds.length === 0,
                onClick: () => {
                  prefs.setRackClipboard(selIds);
                  st.setToast(
                    selIds.length > 1
                      ? `Скопировано устройств: ${selIds.length}`
                      : `Скопировано: ${st.devices.find((d) => d.instanceId === selIds[0])?.label ?? 'устройство'}`
                  );
                },
              },
              {
                kind: 'action',
                prefId: 'common.paste',
                label:
                  prefs.rackClipboardDeviceIds.length > 1
                    ? `Вставить (${prefs.rackClipboardDeviceIds.length})`
                    : 'Вставить',
                shortcut: getHotkeyLabel('paste'),
                icon: <ClipboardPaste size={13} />,
                disabled: st.readOnly || prefs.rackClipboardDeviceIds.length === 0,
                onClick: () => {
                  let okCount = 0;
                  for (const id of prefs.rackClipboardDeviceIds) {
                    if (st.duplicateDeviceSmart(id)) okCount++;
                  }
                  if (okCount > 1) st.setToast(`Вставлено устройств: ${okCount}`);
                },
              },
              { kind: 'separator' },
              {
                kind: 'action',
                prefId: 'common.undo',
                label: 'Отменить',
                shortcut: getHotkeyLabel('undo'),
                icon: <Undo2 size={13} />,
                disabled: st.historyPast.length === 0,
                onClick: () => st.undo(),
              },
              {
                kind: 'action',
                prefId: 'common.redo',
                label: 'Повторить',
                shortcut: getHotkeyLabel('redo'),
                icon: <Redo2 size={13} />,
                disabled: st.historyFuture.length === 0,
                onClick: () => st.redo(),
              },
              {
                kind: 'action',
                prefId: 'common.save',
                label: 'Сохранить проект',
                shortcut: getHotkeyLabel('save'),
                icon: <Save size={13} />,
                onClick: () => {
                  void persistCurrentProject({ captureThumb: true });
                },
              },
              { kind: 'separator' },
              {
                kind: 'submenu',
                id: 'rack-view',
                prefId: 'group.view',
                label: 'Вид и камера',
                icon: <Eye size={13} />,
                children: [
                  {
                    kind: 'action',
                    label: 'Изометрия (вписать)',
                    onClick: () => st.triggerCamera('iso'),
                  },
                  {
                    kind: 'action',
                    label: 'Вид спереди (Фронт)',
                    onClick: () => st.triggerCamera('front'),
                  },
                  {
                    kind: 'action',
                    label: 'Вид сзади (Тыл)',
                    onClick: () => st.triggerCamera('rear'),
                  },
                  {
                    kind: 'action',
                    label: 'Вид сбоку',
                    onClick: () => st.triggerCamera('side'),
                  },
                  { kind: 'separator' },
                  {
                    kind: 'action',
                    label: 'Двери шкафа',
                    checked: doorsVisible,
                    keepOpen: true,
                    onClick: () => {
                      const cur = useRackStore.getState();
                      const openDoors =
                        cur.rack.frontDoorType !== 'none' || cur.rack.rearDoorType !== 'none';
                      cur.updateRack(
                        openDoors
                          ? { frontDoorType: 'none', rearDoorType: 'none' }
                          : { frontDoorType: 'glass', rearDoorType: 'solid' }
                      );
                    },
                  },
                  { kind: 'separator' },
                  {
                    kind: 'action',
                    label: 'Режим: 3D Сборка',
                    checked: st.mode === 'build' && !st.thermalMode,
                    onClick: () => {
                      st.setThermalMode(false);
                      st.setMode('build');
                    },
                  },
                  {
                    kind: 'action',
                    label: 'Режим: 2D Сборка',
                    checked: st.mode === '2d',
                    onClick: () => st.setMode('2d'),
                  },
                  {
                    kind: 'action',
                    label: 'Режим: X-Ray (Кабели)',
                    checked: st.mode === 'cable',
                    onClick: () => st.setMode('cable'),
                  },
                  {
                    kind: 'action',
                    label: '3D-Теплокарта',
                    checked: st.thermalMode,
                    onClick: () => st.toggleThermalMode(),
                  },
                ],
              },
            ];
          })()}
          onCloseContextMenu={() => setRackPanelCtx(null)}
          onMouseDown={(e) => {
            if (e.button === 2) rackRmbRef.current = { x: e.clientX, y: e.clientY };
          }}
          onContextMenu={(e) => {
            const st = rackRmbRef.current;
            rackRmbRef.current = null;
            if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
            if (useRackStore.getState().contextMenu) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('.r2d-device, .ctx-menu, input, textarea')) return;
            e.preventDefault();
            setRackPanelCtx({ x: e.clientX, y: e.clientY });
          }}
          panels={[
            {
              id: 'rack-catalog',
              title: 'Каталог',
              defaultSide: 'left',
              defaultGroupKey: 'rack-left',
              defaultOrder: 0,
              dataTour: 'left-panel',
              content: <LeftPanel forcedTab="catalog" />,
            },
            {
              id: 'rack-cabinet',
              title: 'Шкаф',
              defaultSide: 'left',
              defaultGroupKey: 'rack-left',
              defaultOrder: 0,
              content: <LeftPanel forcedTab="rack" />,
            },
            {
              id: 'rack-cables',
              title: `Кабели (${cables.length})`,
              defaultSide: 'left',
              defaultGroupKey: 'rack-left',
              defaultOrder: 0,
              content: <LeftPanel forcedTab="cables" />,
            },
            {
              id: 'rack-inspector',
              title: 'Инспектор',
              defaultSide: 'right',
              defaultGroupKey: 'rack-right',
              defaultOrder: 0,
              dataTour: 'right-panel',
              content: <InspectorPanel />,
            },
          ]}
        >
          <div
            data-tour="viewport-area"
            style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0 }}
          >
            {mode === '2d' ? (
              <Rack2DWorkspace />
            ) : (
              <section
                className="viewport-stage"
                onDragOver={handleViewportDragOver}
                onDrop={handleViewportDrop}
              >
                <RackScene
                  onRegisterScreenshot={registerScreenshot}
                  onRegisterDragDrop={registerDragDrop}
                />
                <ViewportHud />
              </section>
            )}
          </div>

          <div className="mobile-drawer-bar" role="toolbar" aria-label="Панели мобильного режима">
            <button
              type="button"
              className={`mobile-drawer-btn ${mobileDrawer === 'left' ? 'active' : ''}`}
              onClick={() => setMobileDrawer((v) => (v === 'left' ? 'none' : 'left'))}
            >
              <Package size={14} />
              Каталог / Шкаф
            </button>
            <button
              type="button"
              className={`mobile-drawer-btn ${mobileDrawer === 'right' ? 'active' : ''}`}
              onClick={() => setMobileDrawer((v) => (v === 'right' ? 'none' : 'right'))}
            >
              <SlidersHorizontal size={14} />
              Инспектор
            </button>
          </div>
        </DockWorkspaceLayout>
      )}
      <DeviceContextAndSpecs />
      <IncomingLineDialog />
      <ProjectManager />
    </div>
  );
};

export default App;
