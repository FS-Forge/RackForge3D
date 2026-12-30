import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileUp,
  Layers,
  Loader2,
  Maximize2,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FloorplanRoomLabel, FloorplanUnderlay, FloorplanWall, WallMaterial } from './types';
import { parseDxfArrayBuffer } from './importers/dxfParser';
import { parseDwgArrayBuffer, parsePdfArrayBuffer } from './importers/pdfAndDwgParser';
import {
  DEFAULT_RASTER_DETECT_OPTS,
  detectWallsFromCanvas,
  parseRasterPlanFile,
} from './importers/rasterWallDetector';
import { parseSvgText, parseVsdxArrayBuffer } from './importers/vsdxAndSvgParser';
import {
  ParsedPlanDocument,
  reconstructFloorplanFromSegments,
} from './importers/wallReconstructor';

export interface FloorplanImportPayload {
  walls: FloorplanWall[];
  rooms: FloorplanRoomLabel[];
  underlay: FloorplanUnderlay | null;
  replaceExisting: boolean;
  fileName: string;
}

interface FloorplanImportModalProps {
  open: boolean;
  hasExistingContent: boolean;
  onClose: () => void;
  onApply: (payload: FloorplanImportPayload) => void;
}

const ACCEPTED_EXTENSIONS = '.dxf,.dwg,.pdf,.vsdx,.svg,.png,.jpg,.jpeg,.webp';

const SOURCE_BADGES: Record<ParsedPlanDocument['sourceKind'], string> = {
  dxf: 'DXF (векторный CAD)',
  dwg: 'DWG (бинарный CAD)',
  pdf: 'PDF (чертёж)',
  vsdx: 'VSDX (векторная схема)',
  svg: 'SVG (вектор)',
  raster: 'Растр (CV-детектор стен)',
};

export const FloorplanImportModal: React.FC<FloorplanImportModalProps> = ({
  open,
  hasExistingContent,
  onClose,
  onApply,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewSvgRef = useRef<SVGSVGElement | null>(null);
  const rawBufferRef = useRef<ArrayBuffer | null>(null);
  const rasterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rawFileNameRef = useRef<string>('');
  const rawExtRef = useRef<string>('');

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [doc, setDoc] = useState<ParsedPlanDocument | null>(null);
  const [pdfHasVectors, setPdfHasVectors] = useState<boolean>(false);
  const [pdfForceCv, setPdfForceCv] = useState<boolean>(false);

  // Reconstruction parameters
  const [selectedLayers, setSelectedLayers] = useState<Set<string>>(new Set());
  const [scaleToMm, setScaleToMm] = useState<number>(1);
  const [scaleInputStr, setScaleInputStr] = useState<string>('1');
  const [minWallLengthMm, setMinWallLengthMm] = useState<number>(350);
  const [defaultThicknessMm, setDefaultThicknessMm] = useState<number>(150);
  const [defaultMaterial, setDefaultMaterial] = useState<WallMaterial>('concrete');
  const [collapseDoubleLines, setCollapseDoubleLines] = useState<boolean>(true);
  const [maxDoubleLineThicknessMm, setMaxDoubleLineThicknessMm] = useState<number>(550);
  const [importRoomLabels, setImportRoomLabels] = useState<boolean>(true);
  const [keepUnderlay, setKeepUnderlay] = useState<boolean>(true);
  const [showRawLines, setShowRawLines] = useState<boolean>(true);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);

  // Raster CV controls
  const [cvThreshold, setCvThreshold] = useState<number>(DEFAULT_RASTER_DETECT_OPTS.brightnessThreshold);
  const [cvMinWallPx, setCvMinWallPx] = useState<number>(DEFAULT_RASTER_DETECT_OPTS.minWallPx);

  // Preview pan & zoom
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // 2-click scale calibration
  const [calibrating, setCalibrating] = useState<boolean>(false);
  const [calPtA, setCalPtA] = useState<{ x: number; y: number } | null>(null);
  const [calPtB, setCalPtB] = useState<{ x: number; y: number } | null>(null);
  const [calHoverPt, setCalHoverPt] = useState<{ x: number; y: number } | null>(null);
  const [calTargetMmStr, setCalTargetMmStr] = useState<string>('6000');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (calibrating) {
          setCalibrating(false);
          setCalPtA(null);
          setCalPtB(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, calibrating, onClose]);

  const applyParsedDoc = useCallback((parsed: ParsedPlanDocument, preserveScale?: boolean) => {
    setDoc(parsed);
    const likely = parsed.layers.filter((l) => l.likelyWall).map((l) => l.name);
    const initialSet = new Set(likely.length > 0 ? likely : parsed.layers.map((l) => l.name));
    setSelectedLayers(initialSet);
    if (!preserveScale) {
      setScaleToMm(parsed.defaultScaleToMm);
      setScaleInputStr(String(parsed.defaultScaleToMm));
      setPreviewZoom(1);
      setPreviewPan({ x: 0, y: 0 });
    }
    setCollapseDoubleLines(true);
    setKeepUnderlay(Boolean(parsed.underlayDataUrl));
    setImportRoomLabels(parsed.texts.length > 0);
    setCalibrating(false);
    setCalPtA(null);
    setCalPtB(null);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const name = file.name;
      const ext = (name.split('.').pop() || '').toLowerCase();
      rawFileNameRef.current = name;
      rawExtRef.current = ext;
      setErrorText(null);
      setPdfForceCv(false);
      setPdfHasVectors(false);
      rasterCanvasRef.current = null;
      rawBufferRef.current = null;

      try {
        if (ext === 'dxf') {
          setLoadingText('Чтение векторного чертежа DXF...');
          const buf = await file.arrayBuffer();
          rawBufferRef.current = buf;
          const parsed = parseDxfArrayBuffer(buf, name);
          applyParsedDoc(parsed);
        } else if (ext === 'dwg') {
          setLoadingText('Загрузка WASM-парсера и декодирование бинарного DWG...');
          const buf = await file.arrayBuffer();
          rawBufferRef.current = buf;
          const parsed = await parseDwgArrayBuffer(buf, name);
          applyParsedDoc(parsed);
        } else if (ext === 'vsdx') {
          setLoadingText('Распаковка и чтение векторной схемы VSDX...');
          const buf = await file.arrayBuffer();
          rawBufferRef.current = buf;
          const parsed = parseVsdxArrayBuffer(buf, name, 1);
          applyParsedDoc(parsed);
        } else if (ext === 'svg') {
          setLoadingText('Чтение векторного SVG...');
          const text = await file.text();
          const parsed = parseSvgText(text, name);
          applyParsedDoc(parsed);
        } else if (ext === 'pdf') {
          setLoadingText('Рендеринг страницы и извлечение вектора из PDF...');
          const buf = await file.arrayBuffer();
          rawBufferRef.current = buf;
          const res = await parsePdfArrayBuffer(buf, name, 1, {
            rasterOpts: { brightnessThreshold: cvThreshold, minWallPx: cvMinWallPx },
          });
          rasterCanvasRef.current = res.canvas;
          setPdfHasVectors(res.hasNativeVectors);
          setPdfForceCv(!res.hasNativeVectors);
          applyParsedDoc(res.doc);
        } else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
          setLoadingText('Анализ растрового плана (CV-детектор стен)...');
          const res = await parseRasterPlanFile(file, {
            brightnessThreshold: cvThreshold,
            minWallPx: cvMinWallPx,
          });
          rasterCanvasRef.current = res.canvas;
          applyParsedDoc(res.doc);
        } else {
          setErrorText(
            `Формат «.${ext || '?'}» не поддерживается. Выберите файл DXF, DWG, PDF, VSDX, SVG, PNG, JPG или WebP.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorText(`Ошибка при разборе файла «${name}»: ${msg}`);
      } finally {
        setLoadingText(null);
      }
    },
    [applyParsedDoc, cvThreshold, cvMinWallPx]
  );

  // Switch page for multi-page PDF / VSDX
  const handleSwitchPage = useCallback(
    async (nextPage: number) => {
      if (!doc || !rawBufferRef.current) return;
      const clamped = Math.max(1, Math.min(doc.pageCount, nextPage));
      if (clamped === doc.activePage) return;

      setErrorText(null);
      try {
        if (doc.sourceKind === 'vsdx') {
          setLoadingText(`Загрузка страницы ${clamped} из VSDX...`);
          const parsed = parseVsdxArrayBuffer(rawBufferRef.current, doc.fileName, clamped);
          applyParsedDoc(parsed);
        } else if (doc.sourceKind === 'pdf') {
          setLoadingText(`Загрузка страницы ${clamped} из PDF...`);
          const res = await parsePdfArrayBuffer(rawBufferRef.current, doc.fileName, clamped, {
            forceRasterCv: pdfForceCv,
            rasterOpts: { brightnessThreshold: cvThreshold, minWallPx: cvMinWallPx },
          });
          rasterCanvasRef.current = res.canvas;
          setPdfHasVectors(res.hasNativeVectors);
          applyParsedDoc(res.doc);
        }
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingText(null);
      }
    },
    [doc, pdfForceCv, cvThreshold, cvMinWallPx, applyParsedDoc]
  );

  // Switch PDF between native vector and raster CV mode
  const handleTogglePdfMode = useCallback(
    async (useCv: boolean) => {
      if (!doc || doc.sourceKind !== 'pdf' || !rawBufferRef.current) return;
      setPdfForceCv(useCv);
      setLoadingText(useCv ? 'Запуск CV-детектора стен по странице PDF...' : 'Извлечение вектора из PDF...');
      try {
        const res = await parsePdfArrayBuffer(rawBufferRef.current, doc.fileName, doc.activePage, {
          forceRasterCv: useCv,
          rasterOpts: { brightnessThreshold: cvThreshold, minWallPx: cvMinWallPx },
        });
        rasterCanvasRef.current = res.canvas;
        setPdfHasVectors(res.hasNativeVectors);
        applyParsedDoc(res.doc, true);
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingText(null);
      }
    },
    [doc, cvThreshold, cvMinWallPx, applyParsedDoc]
  );

  // Re-run fast CV detection when user adjusts brightness / min wall width sliders
  const isCvActive = Boolean(doc && (doc.sourceKind === 'raster' || (doc.sourceKind === 'pdf' && pdfForceCv)));

  const handleRerunCv = useCallback(
    (nextThreshold: number, nextMinWallPx: number) => {
      setCvThreshold(nextThreshold);
      setCvMinWallPx(nextMinWallPx);
      const canvas = rasterCanvasRef.current;
      if (!canvas || !doc) return;
      const updated = detectWallsFromCanvas(
        canvas,
        doc.fileName,
        { brightnessThreshold: nextThreshold, minWallPx: nextMinWallPx },
        {
          sourceKind: doc.sourceKind === 'pdf' ? 'pdf' : 'raster',
          pageCount: doc.pageCount,
          activePage: doc.activePage,
          pageNames: doc.pageNames,
          underlayDataUrl: doc.underlayDataUrl,
        }
      );
      setDoc(updated);
      setSelectedLayers(new Set(updated.layers.map((l) => l.name)));
    },
    [doc]
  );

  // Live wall reconstruction
  const reconstructed = useMemo(() => {
    if (!doc) return null;
    return reconstructFloorplanFromSegments(doc, {
      selectedLayers,
      scaleToMm,
      minWallLengthMm,
      defaultThicknessMm,
      defaultMaterial,
      collapseDoubleLines,
      maxDoubleLineThicknessMm,
      importRoomLabels,
      maxWalls: 500,
    });
  }, [
    doc,
    selectedLayers,
    scaleToMm,
    minWallLengthMm,
    defaultThicknessMm,
    defaultMaterial,
    collapseDoubleLines,
    maxDoubleLineThicknessMm,
    importRoomLabels,
  ]);

  // Exact world-space underlay placement matching reconstructed coordinates
  const alignedUnderlay = useMemo<FloorplanUnderlay | null>(() => {
    if (!doc?.underlayDataUrl || !doc.underlayWidthUnits || !doc.underlayHeightUnits || !reconstructed) {
      return null;
    }
    const offsetX = Math.round((0 - reconstructed.rawOriginUnits.minX) * scaleToMm + reconstructed.offsetMm.x);
    const offsetY = Math.round((0 - reconstructed.rawOriginUnits.minY) * scaleToMm + reconstructed.offsetMm.y);
    return {
      dataUrl: doc.underlayDataUrl,
      fileName: doc.fileName,
      widthMm: Math.max(500, Math.round(doc.underlayWidthUnits * scaleToMm)),
      heightMm: Math.max(500, Math.round(doc.underlayHeightUnits * scaleToMm)),
      offsetX,
      offsetY,
      opacity: 0.42,
      visible: true,
    };
  }, [doc, reconstructed, scaleToMm]);

  // Sample raw segments for subtle background preview (capped at 3500 for smooth 60fps SVG)
  const previewRawSegments = useMemo(() => {
    if (!doc || !reconstructed || !showRawLines) return [];
    const filtered = doc.segments.filter(
      (s) => selectedLayers.size === 0 || selectedLayers.has(s.layer || '0')
    );
    const step = Math.max(1, Math.ceil(filtered.length / 3500));
    const out: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const { minX: rMinX, minY: rMinY, maxY: rMaxY } = reconstructed.rawOriginUnits;
    const { x: ox, y: oy } = reconstructed.offsetMm;
    for (let i = 0; i < filtered.length; i += step) {
      const s = filtered[i];
      out.push({
        x1: (s.x1 - rMinX) * scaleToMm + ox,
        y1: doc.flipY ? (rMaxY - s.y1) * scaleToMm + oy : (s.y1 - rMinY) * scaleToMm + oy,
        x2: (s.x2 - rMinX) * scaleToMm + ox,
        y2: doc.flipY ? (rMaxY - s.y2) * scaleToMm + oy : (s.y2 - rMinY) * scaleToMm + oy,
      });
    }
    return out;
  }, [doc, reconstructed, selectedLayers, scaleToMm, showRawLines]);

  // Base viewBox covering both reconstructed walls and underlay
  const baseViewBox = useMemo(() => {
    if (!reconstructed) return { x: 0, y: 0, w: 12000, h: 8000 };
    let minX = reconstructed.boundsMm.minX;
    let minY = reconstructed.boundsMm.minY;
    let maxX = reconstructed.boundsMm.maxX;
    let maxY = reconstructed.boundsMm.maxY;
    if (alignedUnderlay) {
      minX = Math.min(minX, alignedUnderlay.offsetX);
      minY = Math.min(minY, alignedUnderlay.offsetY);
      maxX = Math.max(maxX, alignedUnderlay.offsetX + alignedUnderlay.widthMm);
      maxY = Math.max(maxY, alignedUnderlay.offsetY + alignedUnderlay.heightMm);
    }
    const w = Math.max(1000, maxX - minX);
    const h = Math.max(1000, maxY - minY);
    const pad = Math.max(w, h) * 0.06;
    return { x: minX - pad, y: minY - pad, w: w + pad * 2, h: h + pad * 2 };
  }, [reconstructed, alignedUnderlay]);

  const activeViewBox = useMemo(() => {
    const z = Math.max(0.25, Math.min(16, previewZoom));
    const vw = baseViewBox.w / z;
    const vh = baseViewBox.h / z;
    const cx = baseViewBox.x + baseViewBox.w / 2 + previewPan.x;
    const cy = baseViewBox.y + baseViewBox.h / 2 + previewPan.y;
    return { x: cx - vw / 2, y: cy - vh / 2, w: vw, h: vh };
  }, [baseViewBox, previewZoom, previewPan]);

  const clientToWorldMm = useCallback((clientX: number, clientY: number) => {
    const svg = previewSvgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const mapped = pt.matrixTransform(ctm.inverse());
    return { x: mapped.x, y: mapped.y };
  }, []);

  const handleSvgWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setPreviewZoom((z) => Math.max(0.25, Math.min(16, z * factor)));
  }, []);

  const handleSvgMouseDown = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      // Middle click or non-calibrating left click pans preview
      if (e.button === 1 || (e.button === 0 && !calibrating)) {
        panDragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          origX: previewPan.x,
          origY: previewPan.y,
          moved: false,
        };
        return;
      }
      if (e.button === 0 && calibrating) {
        const pt = clientToWorldMm(e.clientX, e.clientY);
        if (!pt) return;
        if (!calPtA || (calPtA && calPtB)) {
          setCalPtA(pt);
          setCalPtB(null);
        } else {
          setCalPtB(pt);
        }
      }
    },
    [calibrating, calPtA, calPtB, previewPan, clientToWorldMm]
  );

  const handleSvgMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (panDragRef.current && previewSvgRef.current) {
        const rect = previewSvgRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const dxPx = e.clientX - panDragRef.current.startX;
          const dyPx = e.clientY - panDragRef.current.startY;
          if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) panDragRef.current.moved = true;
          const mmPerPx = Math.max(activeViewBox.w / rect.width, activeViewBox.h / rect.height);
          setPreviewPan({
            x: panDragRef.current.origX - dxPx * mmPerPx,
            y: panDragRef.current.origY - dyPx * mmPerPx,
          });
        }
        return;
      }
      if (calibrating && calPtA && !calPtB) {
        const pt = clientToWorldMm(e.clientX, e.clientY);
        if (pt) setCalHoverPt(pt);
      }
    },
    [activeViewBox, calibrating, calPtA, calPtB, clientToWorldMm]
  );

  const handleSvgMouseUp = useCallback(() => {
    panDragRef.current = null;
  }, []);

  const measuredCalMm = useMemo(() => {
    if (!calPtA || !calPtB) return 0;
    return Math.hypot(calPtB.x - calPtA.x, calPtB.y - calPtA.y);
  }, [calPtA, calPtB]);

  const handleApplyCalibration = useCallback(() => {
    const targetMm = Number(calTargetMmStr.replace(',', '.'));
    if (!Number.isFinite(targetMm) || targetMm < 50 || measuredCalMm < 1) return;
    const nextScale = Number((scaleToMm * (targetMm / measuredCalMm)).toFixed(4));
    if (!Number.isFinite(nextScale) || nextScale <= 0) return;
    setScaleToMm(nextScale);
    setScaleInputStr(String(nextScale));
    setCalPtA(null);
    setCalPtB(null);
    setCalibrating(false);
    setPreviewZoom(1);
    setPreviewPan({ x: 0, y: 0 });
  }, [calTargetMmStr, measuredCalMm, scaleToMm]);

  const handleLayerToggle = useCallback((name: string) => {
    setSelectedLayers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const handleCommitImport = useCallback(() => {
    if (!doc || !reconstructed) return;
    onApply({
      walls: reconstructed.walls,
      rooms: reconstructed.rooms,
      underlay: keepUnderlay && alignedUnderlay ? alignedUnderlay : null,
      replaceExisting,
      fileName: doc.fileName,
    });
    onClose();
  }, [doc, reconstructed, keepUnderlay, alignedUnderlay, replaceExisting, onApply, onClose]);

  if (!open) return null;

  const strokeScale = Math.max(8, activeViewBox.w * 0.0022);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card"
        style={{
          width: 'min(1220px, 95vw)',
          maxWidth: '95vw',
          height: 'min(860px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div className="modal-title-row">
            <FileUp size={18} style={{ color: '#3b82f6' }} />
            <div>
              <h2 style={{ margin: 0, fontSize: 15 }}>Импорт плана помещения</h2>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                Векторные чертежи (.dxf, .dwg, .vsdx, .svg), многостраничные .pdf и растровые планы (.png, .jpg, .webp)
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
            <X size={16} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = '';
          }}
        />

        {/* Body */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {!doc ? (
            /* Empty Dropzone State */
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 32,
                gap: 18,
              }}
            >
              <div
                onClick={() => !loadingText && fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void loadFile(f);
                }}
                style={{
                  width: '100%',
                  maxWidth: 680,
                  padding: '44px 32px',
                  borderRadius: 14,
                  border: `2px dashed ${isDraggingFile ? '#3b82f6' : 'var(--border-subtle)'}`,
                  background: isDraggingFile ? 'rgba(59, 130, 246, 0.08)' : 'var(--bg-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 14,
                  cursor: loadingText ? 'wait' : 'pointer',
                  transition: 'border-color 0.15s, background 0.15s',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 14,
                    background: 'rgba(59, 130, 246, 0.14)',
                    color: '#3b82f6',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {loadingText ? <Loader2 size={28} className="spin" /> : <Upload size={28} />}
                </div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>
                  {loadingText || 'Перетащите чертёж сюда или нажмите для выбора файла'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 500, lineHeight: 1.5 }}>
                  Все файлы обрабатываются локально в браузере без отправки на сторонние серверы.
                  После загрузки можно выбрать слои стен, откалибровать масштаб в 2 клика и проверить результат.
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: 6,
                    marginTop: 4,
                  }}
                >
                  {[
                    '.DXF (CAD)',
                    '.DWG (CAD)',
                    '.PDF (вектор + скан)',
                    '.VSDX (схемы)',
                    '.SVG',
                    '.PNG / .JPG / .WEBP (CV)',
                  ].map((tag) => (
                    <span
                      key={tag}
                      style={{
                        fontSize: 11,
                        fontWeight: 500,
                        padding: '3px 9px',
                        borderRadius: 6,
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              {errorText && (
                <div
                  style={{
                    maxWidth: 680,
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 8,
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    color: '#f87171',
                    fontSize: 12,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{errorText}</span>
                </div>
              )}
            </div>
          ) : (
            /* Loaded Interactive Preview + Controls */
            <>
              {/* Left: Live Vector + Underlay Preview Canvas */}
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  borderRight: '1px solid var(--border-subtle)',
                  background: '#0f172a',
                  position: 'relative',
                }}
              >
                {/* Top Preview Toolbar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 12px',
                    background: 'var(--bg-surface)',
                    borderBottom: '1px solid var(--border-subtle)',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: 5,
                        background: 'rgba(59, 130, 246, 0.16)',
                        color: '#60a5fa',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {SOURCE_BADGES[doc.sourceKind]}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={doc.fileName}
                    >
                      {doc.fileName}
                    </span>
                    <button
                      type="button"
                      className="tool-btn"
                      style={{ padding: '3px 8px', fontSize: 11 }}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={12} />
                      Другой файл
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`tool-btn ${calibrating ? 'primary active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11 }}
                      onClick={() => {
                        setCalibrating((v) => !v);
                        setCalPtA(null);
                        setCalPtB(null);
                        setCalHoverPt(null);
                      }}
                      title="Укажите 2 точки на известной стене и введите её реальную длину в миллиметрах"
                    >
                      <Crosshair size={13} />
                      {calibrating ? 'Калибровка активна' : 'Калибровка (2 клика)'}
                    </button>

                    <div className="divider-v" />

                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setPreviewZoom((z) => Math.min(16, z * 1.25))}
                      title="Приблизить предпросмотр"
                    >
                      <ZoomIn size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setPreviewZoom((z) => Math.max(0.25, z / 1.25))}
                      title="Отдалить предпросмотр"
                    >
                      <ZoomOut size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => {
                        setPreviewZoom(1);
                        setPreviewPan({ x: 0, y: 0 });
                      }}
                      title="Вписать предпросмотр"
                    >
                      <Maximize2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Main SVG Preview */}
                <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
                  {loadingText && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: 10,
                        background: 'rgba(15, 23, 42, 0.72)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                        color: '#e2e8f0',
                        fontSize: 13,
                      }}
                    >
                      <Loader2 size={26} className="spin" />
                      <span>{loadingText}</span>
                    </div>
                  )}

                  <svg
                    ref={previewSvgRef}
                    viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'block',
                      cursor: calibrating ? 'crosshair' : 'grab',
                      userSelect: 'none',
                    }}
                    onWheel={handleSvgWheel}
                    onMouseDown={handleSvgMouseDown}
                    onMouseMove={handleSvgMouseMove}
                    onMouseUp={handleSvgMouseUp}
                    onMouseLeave={handleSvgMouseUp}
                  >
                    {/* Underlay raster (PDF / PNG / JPG) aligned 1:1 with reconstructed walls */}
                    {alignedUnderlay && (
                      <image
                        href={alignedUnderlay.dataUrl}
                        x={alignedUnderlay.offsetX}
                        y={alignedUnderlay.offsetY}
                        width={alignedUnderlay.widthMm}
                        height={alignedUnderlay.heightMm}
                        opacity={0.48}
                        preserveAspectRatio="none"
                      />
                    )}

                    {/* Raw vector primitives from selected layers */}
                    {showRawLines && previewRawSegments.length > 0 && (
                      <g stroke="#64748b" strokeWidth={strokeScale * 0.55} opacity={0.45}>
                        {previewRawSegments.map((s, idx) => (
                          <line key={idx} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
                        ))}
                      </g>
                    )}

                    {/* Reconstructed RackForge walls */}
                    {reconstructed && (
                      <g strokeLinecap="square">
                        {reconstructed.walls.map((w) => (
                          <line
                            key={w.id}
                            x1={w.x1}
                            y1={w.y1}
                            x2={w.x2}
                            y2={w.y2}
                            stroke="#38bdf8"
                            strokeWidth={Math.max(w.thicknessMm, strokeScale * 1.4)}
                            opacity={0.92}
                          />
                        ))}
                      </g>
                    )}

                    {/* Reconstructed room labels */}
                    {reconstructed && importRoomLabels && reconstructed.rooms.length > 0 && (
                      <g pointerEvents="none">
                        {reconstructed.rooms.map((rm) => (
                          <g key={rm.id} transform={`translate(${rm.x}, ${rm.y})`}>
                            <circle r={strokeScale * 2.1} fill="#22c55e" opacity={0.85} />
                            <text
                              x={strokeScale * 3.2}
                              y={strokeScale * 1.2}
                              fill="#86efac"
                              fontSize={Math.max(180, activeViewBox.w * 0.015)}
                              fontWeight={600}
                              fontFamily="system-ui, sans-serif"
                            >
                              {rm.name}
                            </text>
                          </g>
                        ))}
                      </g>
                    )}

                    {/* 2-click calibration overlay */}
                    {calibrating && calPtA && (
                      <g pointerEvents="none">
                        {(calPtB || calHoverPt) && (
                          <line
                            x1={calPtA.x}
                            y1={calPtA.y}
                            x2={(calPtB || calHoverPt)!.x}
                            y2={(calPtB || calHoverPt)!.y}
                            stroke="#f59e0b"
                            strokeWidth={strokeScale * 1.6}
                            strokeDasharray={`${strokeScale * 4} ${strokeScale * 2.5}`}
                          />
                        )}
                        <circle
                          cx={calPtA.x}
                          cy={calPtA.y}
                          r={strokeScale * 3.2}
                          fill="#f59e0b"
                          stroke="#0f172a"
                          strokeWidth={strokeScale * 0.8}
                        />
                        {calPtB && (
                          <circle
                            cx={calPtB.x}
                            cy={calPtB.y}
                            r={strokeScale * 3.2}
                            fill="#f59e0b"
                            stroke="#0f172a"
                            strokeWidth={strokeScale * 0.8}
                          />
                        )}
                      </g>
                    )}
                  </svg>

                  {/* Calibration interactive banner */}
                  {calibrating && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 14,
                        right: 14,
                        bottom: 14,
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: 'rgba(15, 23, 42, 0.94)',
                        border: '1px solid #f59e0b',
                        color: '#f8fafc',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                        fontSize: 12,
                      }}
                    >
                      {!calPtA ? (
                        <span>
                          <strong>Шаг 1/2:</strong> кликните на начало стены с известным размером.
                        </span>
                      ) : !calPtB ? (
                        <span>
                          <strong>Шаг 2/2:</strong> кликните на конец этой же стены.
                        </span>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Ruler size={14} style={{ color: '#f59e0b' }} />
                            <span>
                              Текущая длина отрезка: <strong>{Math.round(measuredCalMm)} мм</strong>. Реальная длина:
                            </span>
                            <input
                              type="number"
                              min={50}
                              step={100}
                              value={calTargetMmStr}
                              onChange={(e) => setCalTargetMmStr(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleApplyCalibration();
                              }}
                              style={{
                                width: 96,
                                padding: '4px 8px',
                                borderRadius: 6,
                                border: '1px solid #f59e0b',
                                background: '#1e293b',
                                color: '#fff',
                                fontSize: 12,
                              }}
                            />
                            <span>мм</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <button
                              type="button"
                              className="tool-btn primary"
                              style={{ padding: '4px 10px', fontSize: 11 }}
                              onClick={handleApplyCalibration}
                            >
                              <Check size={13} />
                              Применить масштаб
                            </button>
                            <button
                              type="button"
                              className="tool-btn"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => {
                                setCalPtA(null);
                                setCalPtB(null);
                              }}
                            >
                              <RotateCcw size={12} />
                              Заново
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Legend pill */}
                  {!calibrating && reconstructed && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 12,
                        bottom: 12,
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: 'rgba(15, 23, 42, 0.86)',
                        border: '1px solid rgba(148, 163, 184, 0.25)',
                        color: '#cbd5e1',
                        fontSize: 11,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <span>
                        Габарит: <strong>{(reconstructed.boundsMm.widthMm / 1000).toFixed(1)} × {(reconstructed.boundsMm.heightMm / 1000).toFixed(1)} м</strong>
                      </span>
                      <span>
                        Стен: <strong style={{ color: '#38bdf8' }}>{reconstructed.walls.length}</strong>
                      </span>
                      {reconstructed.collapsedPairsCount > 0 && (
                        <span>
                          Схлопнуто двойных: <strong>{reconstructed.collapsedPairsCount}</strong>
                        </span>
                      )}
                      {reconstructed.rooms.length > 0 && (
                        <span>
                          Помещений: <strong style={{ color: '#4ade80' }}>{reconstructed.rooms.length}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Settings & Layers Column */}
              <div
                style={{
                  width: 340,
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  overflowY: 'auto',
                  padding: 14,
                  gap: 12,
                  background: 'var(--bg-panel)',
                }}
              >
                {doc.notes && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'rgba(59, 130, 246, 0.1)',
                      border: '1px solid rgba(59, 130, 246, 0.3)',
                      fontSize: 11,
                      lineHeight: 1.45,
                      color: 'var(--text-primary)',
                    }}
                  >
                    {doc.notes}
                  </div>
                )}

                {errorText && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#f87171',
                      fontSize: 11,
                    }}
                  >
                    {errorText}
                  </div>
                )}

                {/* Multi-page selector (PDF / VSDX) */}
                {doc.pageCount > 1 && (
                  <div className="prop-group" style={{ gap: 6 }}>
                    <div className="prop-label">
                      Страница ({doc.activePage} из {doc.pageCount})
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={doc.activePage <= 1 || Boolean(loadingText)}
                        onClick={() => void handleSwitchPage(doc.activePage - 1)}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <select
                        className="prop-input"
                        style={{ flex: 1 }}
                        value={doc.activePage}
                        onChange={(e) => void handleSwitchPage(Number(e.target.value))}
                      >
                        {doc.pageNames.map((pn, idx) => (
                          <option key={idx} value={idx + 1}>
                            {idx + 1}. {pn}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={doc.activePage >= doc.pageCount || Boolean(loadingText)}
                        onClick={() => void handleSwitchPage(doc.activePage + 1)}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                )}

                {/* PDF Vector vs Raster CV toggle */}
                {doc.sourceKind === 'pdf' && (
                  <div className="prop-group" style={{ gap: 6 }}>
                    <div className="prop-label">Режим разбора PDF</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className={`seg-btn ${!pdfForceCv ? 'active' : ''}`}
                        style={{ border: '1px solid var(--border-subtle)', justifyContent: 'center' }}
                        disabled={!pdfHasVectors && !pdfForceCv}
                        onClick={() => void handleTogglePdfMode(false)}
                      >
                        Вектор PDF
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${pdfForceCv ? 'active' : ''}`}
                        style={{ border: '1px solid var(--border-subtle)', justifyContent: 'center' }}
                        onClick={() => void handleTogglePdfMode(true)}
                      >
                        CV по растру
                      </button>
                    </div>
                  </div>
                )}

                {/* Raster CV parameters */}
                {isCvActive && (
                  <div
                    className="prop-group"
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      gap: 8,
                    }}
                  >
                    <div className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Sparkles size={13} style={{ color: '#38bdf8' }} />
                      CV-детектор стен (растр)
                    </div>
                    <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Порог яркости линий</span>
                        <strong>{cvThreshold}</strong>
                      </div>
                      <input
                        type="range"
                        min={45}
                        max={235}
                        step={5}
                        value={cvThreshold}
                        onChange={(e) => handleRerunCv(Number(e.target.value), cvMinWallPx)}
                      />
                    </label>
                    <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Мин. толщина стены (отсев текста)</span>
                        <strong>{cvMinWallPx} px</strong>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        step={1}
                        value={cvMinWallPx}
                        onChange={(e) => handleRerunCv(cvThreshold, Number(e.target.value))}
                      />
                    </label>
                  </div>
                )}

                {/* Scale & Calibration */}
                <div className="prop-group" style={{ gap: 6 }}>
                  <div className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Ruler size={13} />
                    Масштаб (мм на 1 единицу исходника)
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="number"
                      className="prop-input"
                      step="any"
                      min={0.001}
                      value={scaleInputStr}
                      onChange={(e) => {
                        setScaleInputStr(e.target.value);
                        const v = Number(e.target.value.replace(',', '.'));
                        if (Number.isFinite(v) && v > 0) setScaleToMm(v);
                      }}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className={`tool-btn ${calibrating ? 'primary active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: 11, whiteSpace: 'nowrap' }}
                      onClick={() => {
                        setCalibrating((v) => !v);
                        setCalPtA(null);
                        setCalPtB(null);
                      }}
                    >
                      <Crosshair size={12} />
                      2 клика
                    </button>
                  </div>

                  {/* Quick unit multipliers for CAD */}
                  {(doc.sourceKind === 'dxf' || doc.sourceKind === 'dwg' || doc.sourceKind === 'svg') && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {[
                        { label: 'мм (×1)', v: 1 },
                        { label: 'см (×10)', v: 10 },
                        { label: 'м (×1000)', v: 1000 },
                        { label: 'дюйм (×25.4)', v: 25.4 },
                      ].map((u) => (
                        <button
                          key={u.label}
                          type="button"
                          className={`seg-btn ${Math.abs(scaleToMm - u.v) < 0.01 ? 'active' : ''}`}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            fontSize: 10,
                            padding: '2px 7px',
                          }}
                          onClick={() => {
                            setScaleToMm(u.v);
                            setScaleInputStr(String(u.v));
                          }}
                        >
                          {u.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Layer selector */}
                {doc.layers.length > 0 && (
                  <div className="prop-group" style={{ gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Layers size={13} />
                        Слои ({selectedLayers.size}/{doc.layers.length})
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="tool-btn"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() =>
                            setSelectedLayers(
                              new Set(doc.layers.filter((l) => l.likelyWall).map((l) => l.name))
                            )
                          }
                        >
                          Стены
                        </button>
                        <button
                          type="button"
                          className="tool-btn"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => setSelectedLayers(new Set(doc.layers.map((l) => l.name)))}
                        >
                          Все
                        </button>
                        <button
                          type="button"
                          className="tool-btn"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => setSelectedLayers(new Set())}
                        >
                          Снять
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        maxHeight: 145,
                        overflowY: 'auto',
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        padding: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      {doc.layers.map((l) => (
                        <label
                          key={l.name}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            fontSize: 11,
                            cursor: 'pointer',
                            padding: '2px 4px',
                            borderRadius: 4,
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={selectedLayers.has(l.name)}
                              onChange={() => handleLayerToggle(l.name)}
                            />
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontWeight: l.likelyWall ? 600 : 400,
                              }}
                              title={l.name}
                            >
                              {l.name}
                            </span>
                          </span>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                            {l.count}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Wall reconstruction filters */}
                <div className="prop-group" style={{ gap: 8 }}>
                  <div className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <SlidersHorizontal size={13} />
                    Параметры стен
                  </div>

                  <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Мин. длина стены (фильтр мусора)</span>
                      <strong>{minWallLengthMm} мм</strong>
                    </div>
                    <input
                      type="range"
                      min={150}
                      max={1500}
                      step={50}
                      value={minWallLengthMm}
                      onChange={(e) => setMinWallLengthMm(Number(e.target.value))}
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span>Толщина по умолч.</span>
                      <select
                        className="prop-input"
                        value={defaultThicknessMm}
                        onChange={(e) => setDefaultThicknessMm(Number(e.target.value))}
                      >
                        <option value={100}>100 мм (перегородка)</option>
                        <option value={120}>120 мм (кирпич)</option>
                        <option value={150}>150 мм (стандарт)</option>
                        <option value={200}>200 мм (несущая)</option>
                        <option value={250}>250 мм (капитальная)</option>
                        <option value={300}>300 мм (наружная)</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span>Материал стен</span>
                      <select
                        className="prop-input"
                        value={defaultMaterial}
                        onChange={(e) => setDefaultMaterial(e.target.value as WallMaterial)}
                      >
                        <option value="concrete">Бетон</option>
                        <option value="brick">Кирпич</option>
                        <option value="drywall">ГКЛ</option>
                        <option value="glass">Стекло</option>
                      </select>
                    </label>
                  </div>

                  <label className="check-row" style={{ fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={collapseDoubleLines}
                      onChange={(e) => setCollapseDoubleLines(e.target.checked)}
                    />
                    <span>Схлопывать двойные линии стен в одну</span>
                  </label>

                  {collapseDoubleLines && (
                    <label style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Макс. толщина двойной стены</span>
                        <strong>{maxDoubleLineThicknessMm} мм</strong>
                      </div>
                      <input
                        type="range"
                        min={150}
                        max={850}
                        step={50}
                        value={maxDoubleLineThicknessMm}
                        onChange={(e) => setMaxDoubleLineThicknessMm(Number(e.target.value))}
                      />
                    </label>
                  )}

                  {doc.texts.length > 0 && (
                    <label className="check-row" style={{ fontSize: 11 }}>
                      <input
                        type="checkbox"
                        checked={importRoomLabels}
                        onChange={(e) => setImportRoomLabels(e.target.checked)}
                      />
                      <span>Импортировать подписи помещений ({doc.texts.length})</span>
                    </label>
                  )}

                  {doc.underlayDataUrl && (
                    <label className="check-row" style={{ fontSize: 11 }}>
                      <input
                        type="checkbox"
                        checked={keepUnderlay}
                        onChange={(e) => setKeepUnderlay(e.target.checked)}
                      />
                      <span>Оставить оригинал чертежа как подложку</span>
                    </label>
                  )}

                  <label className="check-row" style={{ fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={showRawLines}
                      onChange={(e) => setShowRawLines(e.target.checked)}
                    />
                    <span>Показывать исходные линии в предпросмотре</span>
                  </label>
                </div>

                {/* Insert Mode */}
                {hasExistingContent && (
                  <div className="prop-group" style={{ gap: 6 }}>
                    <div className="prop-label">Применение к текущему плану</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className={`seg-btn ${replaceExisting ? 'active' : ''}`}
                        style={{ border: '1px solid var(--border-subtle)', justifyContent: 'center' }}
                        onClick={() => setReplaceExisting(true)}
                      >
                        Заменить план
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${!replaceExisting ? 'active' : ''}`}
                        style={{ border: '1px solid var(--border-subtle)', justifyContent: 'center' }}
                        onClick={() => setReplaceExisting(false)}
                      >
                        Добавить к плану
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="modal-footer"
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Импорт записывается единым шагом истории и полностью отменяется по Ctrl+Z.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="tool-btn" onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className="tool-btn primary"
              disabled={!doc || !reconstructed || (reconstructed.walls.length === 0 && !keepUnderlay)}
              onClick={handleCommitImport}
            >
              <Check size={14} />
              {reconstructed
                ? `Импортировать на план (${reconstructed.walls.length} стен)`
                : 'Импортировать на план'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
