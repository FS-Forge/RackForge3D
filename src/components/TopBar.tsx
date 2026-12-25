import React, { useEffect, useRef, useState } from 'react';
import {
  Cable,
  Camera,
  Download,
  FileSpreadsheet,
  FolderOpen,
  LayoutGrid,
  Layers,
  Moon,
  Redo2,
  RefreshCw,
  Ruler,
  Server,
  Sun,
  Undo2,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { CameraPreset, RackProjectFile } from '../types/rack';
import type { UpdateCheckResult } from '../types/desktop';
import { exportProjectJson, exportScreenshotPng, exportSpecCsv } from '../utils/export';
import { checkUpdatesUnified, UpdateModal } from './UpdateModal';

interface TopBarProps {
  onTakeScreenshot: () => string | null;
}

const CAMERA_BUTTONS: { id: CameraPreset; label: string }[] = [
  { id: 'iso', label: 'Изометрия' },
  { id: 'front', label: 'Спереди' },
  { id: 'rear', label: 'Сзади' },
  { id: 'side', label: 'Сбоку' },
];

export const TopBar: React.FC<TopBarProps> = ({ onTakeScreenshot }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    if (!window.rackforgeDesktop) return;
    let active = true;
    const timer = window.setTimeout(() => {
      checkUpdatesUnified().then((res) => {
        if (active) setUpdateInfo(res);
      });
    }, 3000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const rack = useRackStore((s) => s.rack);
  const devices = useRackStore((s) => s.devices);
  const cables = useRackStore((s) => s.cables);
  const mode = useRackStore((s) => s.mode);
  const theme = useRackStore((s) => s.theme);
  const cameraPreset = useRackStore((s) => s.cameraPreset);
  const canUndo = useRackStore((s) => s.historyPast.length > 0);
  const canRedo = useRackStore((s) => s.historyFuture.length > 0);
  const undo = useRackStore((s) => s.undo);
  const redo = useRackStore((s) => s.redo);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const setMode = useRackStore((s) => s.setMode);
  const triggerCamera = useRackStore((s) => s.triggerCamera);
  const exportProject = useRackStore((s) => s.exportProject);
  const importProject = useRackStore((s) => s.importProject);
  const setToast = useRackStore((s) => s.setToast);

  const handleSaveJson = () => {
    exportProjectJson(exportProject());
    setToast('Проект сохранен в JSON');
  };

  const handleLoadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as RackProjectFile;
        if (!parsed.rack || !Array.isArray(parsed.devices)) {
          throw new Error('Неверный формат файла');
        }
        importProject(parsed);
      } catch {
        setToast('Ошибка чтения JSON: некорректный файл проекта');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleScreenshot = () => {
    const dataUrl = onTakeScreenshot();
    if (!dataUrl) {
      setToast('Не удалось снять кадр 3D-сцены');
      return;
    }
    exportScreenshotPng(dataUrl, rack.name);
    setToast('Скриншот 3D-вида сохранен (PNG)');
  };

  const handleExportCsv = () => {
    exportSpecCsv(rack, devices, cables);
    setToast('Спецификация и кабельный журнал выгружены (CSV)');
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <Server size={18} className="brand-icon" />
          <span className="brand-title">RackForge 3D</span>
        </div>
        <div className="rack-pill-group">
          <span className="mono-badge">{rack.units}U</span>
          <span className="mono-badge">
            {rack.widthMm}×{rack.depthMm} мм
          </span>
        </div>
        <div className="divider-v" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canUndo}
          style={!canUndo ? { opacity: 0.38, cursor: 'default' } : undefined}
          onClick={undo}
          title="Отменить (Ctrl+Z)"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canRedo}
          style={!canRedo ? { opacity: 0.38, cursor: 'default' } : undefined}
          onClick={redo}
          title="Повторить (Ctrl+Y / Ctrl+Shift+Z)"
        >
          <Redo2 size={14} />
        </button>
      </div>

      <div className="topbar-center">
        <div className="segmented" role="tablist" aria-label="Режим работы">
          <button
            type="button"
            className={`seg-btn ${mode === '2d' ? 'active' : ''}`}
            onClick={() => setMode('2d')}
            title="Двухсторонний 2D-конструктор стойки: Front и Rear на одном экране"
          >
            <LayoutGrid size={14} />
            2D Сборка
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'build' ? 'active' : ''}`}
            onClick={() => setMode('build')}
          >
            <Layers size={14} />
            3D Сборка
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'cable' ? 'active' : ''}`}
            onClick={() => setMode('cable')}
            title="Рентген-режим: скрывает двери, делает корпуса полупрозрачными и подсвечивает все порты и жгуты кабелей"
          >
            <Cable size={14} />
            Трассировка (X-Ray)
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'gost' ? 'active' : ''}`}
            onClick={() => setMode('gost')}
          >
            <Ruler size={14} />
            Чертёж ГОСТ
          </button>
        </div>

        {(mode === 'build' || mode === 'cable') && (
          <>
            <div className="divider-v" />
            <div className="camera-bar" aria-label="Ракурс камеры">
              {CAMERA_BUTTONS.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  className={`cam-btn ${cameraPreset === btn.id ? 'active' : ''}`}
                  onClick={() => triggerCamera(btn.id)}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className={`tool-btn ${updateInfo?.status === 'available' ? 'update-ready' : ''}`}
          onClick={() => setUpdateModalOpen(true)}
          title={
            updateInfo?.status === 'available'
              ? `Доступно обновление v${updateInfo.latestVersion}`
              : 'Проверить обновления с GitHub'
          }
        >
          <RefreshCw size={14} />
          Обновить
          {updateInfo?.status === 'available' && <span className="update-dot" />}
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Переключить на светлую тему' : 'Переключить на темную тему'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          {theme === 'dark' ? 'Светлая' : 'Темная'}
        </button>
        <div className="divider-v" />
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={handleLoadJson}
        />
        <button type="button" className="tool-btn" onClick={() => fileInputRef.current?.click()} title="Открыть проект JSON">
          <FolderOpen size={14} />
          Открыть
        </button>
        <button type="button" className="tool-btn" onClick={handleSaveJson} title="Сохранить проект JSON">
          <Download size={14} />
          JSON
        </button>
        {(mode === 'build' || mode === 'cable') && (
          <button type="button" className="tool-btn" onClick={handleScreenshot} title="Скачать рендер PNG">
            <Camera size={14} />
            PNG
          </button>
        )}
        <button type="button" className="tool-btn primary" onClick={handleExportCsv} title="Выгрузить спецификацию и кабельный журнал">
          <FileSpreadsheet size={14} />
          BOM / CSV
        </button>
      </div>

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        initialResult={updateInfo}
        onResultChange={setUpdateInfo}
      />
    </header>
  );
};
