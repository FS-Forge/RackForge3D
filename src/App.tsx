import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Package, SlidersHorizontal } from 'lucide-react';
import './styles/project-manager.css';
import './styles/mobile.css';
import { DeviceContextAndSpecs } from './components/DeviceContextAndSpecs';
import { DockWorkspaceLayout } from './components/DockWorkspaceLayout';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { ProjectManager } from './components/ProjectManager';
import { Rack2DWorkspace } from './components/Rack2DWorkspace';
import { TopBar } from './components/TopBar';
import { ViewportHud } from './components/ViewportHud';
import { useElectricalStore } from './modules/electrical/useElectricalStore';
import { DEFAULT_WIZARD_INPUT, generatePanelFromWizard } from './modules/electrical/wizardGenerator';
import type { FloorplanItem } from './modules/floorplan/types';
import { useFloorplanStore } from './modules/floorplan/useFloorplanStore';
import { DragDropHandlers, RackScene, ScreenshotCaptureFn } from './scene/RackScene';
import { useRackStore } from './store/useRackStore';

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
      fpStore.updateItemNestedElectrical(nestedContainer.itemId, elecData);
    } else {
      const st = useRackStore.getState();
      fpStore.updateItemNestedRack(nestedContainer.itemId, {
        rack: st.rack,
        devices: st.devices,
        cables: st.cables,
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
    if (item.kind === 'elec-panel') {
      const elecData =
        item.nestedElectrical ??
        (() => {
          const gen = generatePanelFromWizard(DEFAULT_WIZARD_INPUT);
          return {
            version: 1 as const,
            savedAt: new Date().toISOString(),
            enclosure: { ...gen.enclosure, name: item.label },
            modules: gen.modules,
            wizardInput: DEFAULT_WIZARD_INPUT,
          };
        })();
      useElectricalStore.getState().loadElectricalProject(elecData);
      setNestedContainer({ itemId: item.id, kind: 'electrical', itemLabel: item.label });
      store.setMode('electrical');
      return;
    }

    if (item.kind === 'rack-floor' || item.kind === 'rack-wall') {
      const isWall = item.kind === 'rack-wall';
      const nested = item.nestedRack ?? {
        rack: {
          ...store.rack,
          name: item.label,
          units: isWall ? 12 : 42,
          widthMm: item.widthMm >= 800 ? (800 as const) : (600 as const),
          depthMm: item.depthMm,
          structure: isWall ? ('wall-cabinet' as const) : ('cabinet' as const),
        },
        devices: [],
        cables: [],
      };
      store.importProject({
        version: 1,
        savedAt: new Date().toISOString(),
        rack: nested.rack,
        devices: nested.devices,
        cables: nested.cables,
        gost: nested.gost,
      });
      setNestedContainer({ itemId: item.id, kind: 'rack', itemLabel: item.label });
      store.setMode('build');
    }
  }, []);

  const handleBackToFloorplan = useCallback(async () => {
    syncNestedContainerToFloorplan();
    setNestedContainer(null);
    useRackStore.getState().setMode('floorplan');
    await persistCurrentProject({ captureThumb: false, silent: true });
    useFloorplanStore.getState().setToast('Изменения сохранены на 2D-план помещения');
  }, [syncNestedContainerToFloorplan, persistCurrentProject]);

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
      const store = useRackStore.getState();

      // Ctrl+S saves current project immediately (works in EN & RU layouts)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') {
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

      // Undo / Redo (uses e.code so Ctrl+Z / Ctrl+Y work in both EN and RU keyboard layouts)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) {
            store.redo();
          } else {
            store.undo();
          }
          return;
        }
        if (e.code === 'KeyY') {
          e.preventDefault();
          store.redo();
          return;
        }
      }

      if (e.key === 'Enter' && store.batchPorts.length > 0 && store.batchTargetPorts.length > 0) {
        e.preventDefault();
        store.commitBatchPorts();
      } else if (e.key === 'Escape') {
        setMobileDrawer('none');
        store.startPlacingDevice(null);
        store.startMovingDevice(null);
        store.cancelPendingPort();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedDeviceId) {
          store.removeDevice(store.selectedDeviceId);
        } else if (store.selectedCableId) {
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
          onCloseContextMenu={() => setRackPanelCtx(null)}
          onMouseDown={(e) => {
            if (e.button === 2) rackRmbRef.current = { x: e.clientX, y: e.clientY };
          }}
          onContextMenu={(e) => {
            const st = rackRmbRef.current;
            rackRmbRef.current = null;
            if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6) return;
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
      <ProjectManager />
    </div>
  );
};

export default App;
