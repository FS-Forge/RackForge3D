import React, { useCallback, useEffect, useRef } from 'react';
import { DatacenterWorkspace } from './components/DatacenterWorkspace';
import { DeviceContextAndSpecs } from './components/DeviceContextAndSpecs';
import { GostDrawingWorkspace } from './components/GostDrawingWorkspace';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { Rack2DWorkspace } from './components/Rack2DWorkspace';
import { TopBar } from './components/TopBar';
import { ViewportHud } from './components/ViewportHud';
import { DragDropHandlers, RackScene } from './scene/RackScene';
import { useRackStore } from './store/useRackStore';

export const App: React.FC = () => {
  const screenshotFnRef = useRef<(() => string) | null>(null);
  const dragDropRef = useRef<DragDropHandlers | null>(null);
  const theme = useRackStore((s) => s.theme);
  const mode = useRackStore((s) => s.mode);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const registerScreenshot = useCallback((fn: () => string) => {
    screenshotFnRef.current = fn;
  }, []);

  const registerDragDrop = useCallback((handlers: DragDropHandlers) => {
    dragDropRef.current = handlers;
  }, []);

  const takeScreenshot = useCallback(() => {
    return screenshotFnRef.current ? screenshotFnRef.current() : null;
  }, []);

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
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (isEditingText) return;

      const store = useRackStore.getState();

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

      if (e.key === 'Escape') {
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
  }, []);

  return (
    <div className="app-shell">
      <TopBar onTakeScreenshot={takeScreenshot} />
      {mode === 'dc' ? (
        <DatacenterWorkspace
          onRegisterScreenshot={registerScreenshot}
          onRegisterDragDrop={registerDragDrop}
          onViewportDragOver={handleViewportDragOver}
          onViewportDrop={handleViewportDrop}
        />
      ) : mode === 'gost' ? (
        <main className="workspace">
          <GostDrawingWorkspace />
        </main>
      ) : (
        <main className="workspace">
          <div data-tour="left-panel" style={{ display: 'flex', minHeight: 0 }}>
            <LeftPanel />
          </div>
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
          <div data-tour="right-panel" style={{ display: 'flex', minHeight: 0 }}>
            <InspectorPanel />
          </div>
        </main>
      )}
      <DeviceContextAndSpecs />
    </div>
  );
};

export default App;
