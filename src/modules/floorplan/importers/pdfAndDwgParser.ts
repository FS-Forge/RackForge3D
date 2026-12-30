// @ts-expect-error Vite asset ?url import for pdf.js worker
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  DEFAULT_RASTER_DETECT_OPTS,
  detectWallsFromCanvas,
  RasterDetectOptions,
} from './rasterWallDetector';
import {
  buildLayerSummary,
  guessScaleToMm,
  ParsedPlanDocument,
  RawVectorSegment,
  RawVectorText,
} from './wallReconstructor';

type Mat2D = [number, number, number, number, number, number];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function matScaleMag(m: Mat2D): number {
  return (Math.hypot(m[0], m[1]) + Math.hypot(m[2], m[3])) / 2;
}

const PDF_DRAW_OPS = {
  moveTo: 0,
  lineTo: 1,
  curveTo: 2,
  quadraticCurveTo: 3,
  closePath: 4,
} as const;

let pdfWorkerConfigured = false;

export interface ParsedPdfResult {
  doc: ParsedPlanDocument;
  /** Rendered page canvas (allows instant raster CV re-detection in UI if user switches to scan mode) */
  canvas: HTMLCanvasElement;
  /** True if the PDF page contained native vector paths (false = scanned raster PDF) */
  hasNativeVectors: boolean;
}

/**
 * Parses a PDF architectural drawing page:
 * 1) Renders the page onto a high-res canvas for exact underlay alignment.
 * 2) Extracts native vector lines & room text labels from PDF operator list (pdfjs-dist v6).
 * 3) Automatically falls back to built-in CV wall detection when the PDF is a raster scan.
 */
export async function parsePdfArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  pageNumber = 1,
  opts?: { forceRasterCv?: boolean; rasterOpts?: Partial<RasterDetectOptions> }
): Promise<ParsedPdfResult> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfWorkerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    pdfWorkerConfigured = true;
  }

  const loadingTask = pdfjs.getDocument({ data: buffer.slice(0) });
  const pdfDoc = await loadingTask.promise;

  try {
    const pageCount = pdfDoc.numPages;
    const activePage = Math.max(1, Math.min(pageCount, Math.floor(pageNumber)));
    const pageNames = Array.from({ length: pageCount }, (_, i) => `Страница ${i + 1}`);
    const page = await pdfDoc.getPage(activePage);

    // Choose render scale so max canvas side sits nicely around 1400..1600 px
    const baseVp = page.getViewport({ scale: 1 });
    const baseMax = Math.max(baseVp.width, baseVp.height, 1);
    const renderScale = Math.max(0.75, Math.min(2.5, 1500 / baseMax));
    const viewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(viewport.width));
    canvas.height = Math.max(16, Math.round(viewport.height));

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({ canvas, viewport }).promise;
    const underlayDataUrl = canvas.toDataURL('image/png');

    // Extract native vectors from PDF operator stream in exact viewport pixel coordinates
    const segments: RawVectorSegment[] = [];
    const texts: RawVectorText[] = [];
    const OPS = pdfjs.OPS;

    if (!opts?.forceRasterCv) {
      const opList = await page.getOperatorList();
      const vpMat: Mat2D = [
        viewport.transform[0],
        viewport.transform[1],
        viewport.transform[2],
        viewport.transform[3],
        viewport.transform[4],
        viewport.transform[5],
      ];

      let ctm: Mat2D = [...vpMat];
      let lineWidthPts = 1;
      const stack: Array<{ ctm: Mat2D; lineWidthPts: number }> = [];

      const pushSeg = (x1: number, y1: number, x2: number, y2: number, layer: string) => {
        const p1 = applyMat(ctm, x1, y1);
        const p2 = applyMat(ctm, x2, y2);
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (len < 2.2) return;
        // Skip outer page border frame lines hugging exact edges
        const isPageBorder =
          (p1.x < 4 && p2.x < 4) ||
          (p1.y < 4 && p2.y < 4) ||
          (p1.x > canvas.width - 4 && p2.x > canvas.width - 4) ||
          (p1.y > canvas.height - 4 && p2.y > canvas.height - 4);
        if (isPageBorder && len > Math.min(canvas.width, canvas.height) * 0.88) return;
        segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
      };

      const classifyLayer = (drawOp: number): string => {
        const isFill =
          drawOp === OPS.fill ||
          drawOp === OPS.eoFill ||
          drawOp === OPS.fillStroke ||
          drawOp === OPS.eoFillStroke ||
          drawOp === OPS.closeFillStroke ||
          drawOp === OPS.closeEOFillStroke;
        if (isFill) return 'PDF_Заливки_Стен';
        const pxWidth = lineWidthPts * matScaleMag(ctm);
        return pxWidth >= 1.35 ? 'PDF_Основные_Линии' : 'PDF_Тонкие_Линии';
      };

      const consumePackedPath = (packed: ArrayLike<number>, layer: string) => {
        let cx = 0;
        let cy = 0;
        let sx = 0;
        let sy = 0;
        let hasCur = false;
        let i = 0;
        const n = packed.length;
        while (i < n) {
          const cmd = packed[i++];
          if (cmd === PDF_DRAW_OPS.moveTo) {
            cx = packed[i++];
            cy = packed[i++];
            sx = cx;
            sy = cy;
            hasCur = true;
          } else if (cmd === PDF_DRAW_OPS.lineTo) {
            const nx = packed[i++];
            const ny = packed[i++];
            if (hasCur) pushSeg(cx, cy, nx, ny, layer);
            cx = nx;
            cy = ny;
          } else if (cmd === PDF_DRAW_OPS.curveTo) {
            const x1 = packed[i++];
            const y1 = packed[i++];
            const x2 = packed[i++];
            const y2 = packed[i++];
            const x3 = packed[i++];
            const y3 = packed[i++];
            if (hasCur) {
              // Sample cubic bezier into 4 chords
              let px = cx;
              let py = cy;
              for (let s = 1; s <= 4; s++) {
                const t = s / 4;
                const mt = 1 - t;
                const bx = mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
                const by = mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
                pushSeg(px, py, bx, by, layer);
                px = bx;
                py = by;
              }
            }
            cx = x3;
            cy = y3;
          } else if (cmd === PDF_DRAW_OPS.quadraticCurveTo) {
            const x1 = packed[i++];
            const y1 = packed[i++];
            const x2 = packed[i++];
            const y2 = packed[i++];
            if (hasCur) {
              let px = cx;
              let py = cy;
              for (let s = 1; s <= 3; s++) {
                const t = s / 3;
                const mt = 1 - t;
                const bx = mt * mt * cx + 2 * mt * t * x1 + t * t * x2;
                const by = mt * mt * cy + 2 * mt * t * y1 + t * t * y2;
                pushSeg(px, py, bx, by, layer);
                px = bx;
                py = by;
              }
            }
            cx = x2;
            cy = y2;
          } else if (cmd === PDF_DRAW_OPS.closePath) {
            if (hasCur && (Math.abs(cx - sx) > 0.01 || Math.abs(cy - sy) > 0.01)) {
              pushSeg(cx, cy, sx, sy, layer);
            }
            cx = sx;
            cy = sy;
          } else {
            break;
          }
        }
      };

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];
        if (fn === OPS.save) {
          stack.push({ ctm: [...ctm], lineWidthPts });
        } else if (fn === OPS.restore) {
          const prev = stack.pop();
          if (prev) {
            ctm = prev.ctm;
            lineWidthPts = prev.lineWidthPts;
          }
        } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
          ctm = mulMat(ctm, [args[0], args[1], args[2], args[3], args[4], args[5]]);
        } else if (fn === OPS.setLineWidth && Array.isArray(args) && typeof args[0] === 'number') {
          lineWidthPts = args[0];
        } else if (fn === OPS.constructPath && Array.isArray(args)) {
          // pdfjs-dist v6 format: args = [drawOp, [Float32Array], minMax]
          const drawOp = typeof args[0] === 'number' ? args[0] : OPS.stroke;
          const packedList = args[1];
          const layer = classifyLayer(drawOp);
          if (Array.isArray(packedList) && packedList[0] && typeof packedList[0].length === 'number') {
            consumePackedPath(packedList[0], layer);
          } else if (Array.isArray(args[0]) && Array.isArray(args[1])) {
            // Fallback for older operator array format [ops[], coords[]]
            const subOps = args[0] as number[];
            const coords = args[1] as number[];
            let ci = 0;
            let cx = 0;
            let cy = 0;
            let sx = 0;
            let sy = 0;
            for (const sop of subOps) {
              if (sop === OPS.moveTo) {
                cx = coords[ci++];
                cy = coords[ci++];
                sx = cx;
                sy = cy;
              } else if (sop === OPS.lineTo) {
                const nx = coords[ci++];
                const ny = coords[ci++];
                pushSeg(cx, cy, nx, ny, layer);
                cx = nx;
                cy = ny;
              } else if (sop === OPS.rectangle) {
                const rx = coords[ci++];
                const ry = coords[ci++];
                const rw = coords[ci++];
                const rh = coords[ci++];
                pushSeg(rx, ry, rx + rw, ry, layer);
                pushSeg(rx + rw, ry, rx + rw, ry + rh, layer);
                pushSeg(rx + rw, ry + rh, rx, ry + rh, layer);
                pushSeg(rx, ry + rh, rx, ry, layer);
              } else if (sop === OPS.closePath) {
                pushSeg(cx, cy, sx, sy, layer);
              } else if (sop === OPS.curveTo) {
                ci += 4;
                const nx = coords[ci++];
                const ny = coords[ci++];
                pushSeg(cx, cy, nx, ny, layer);
                cx = nx;
                cy = ny;
              } else if (sop === OPS.curveTo2 || sop === OPS.curveTo3) {
                ci += 2;
                const nx = coords[ci++];
                const ny = coords[ci++];
                pushSeg(cx, cy, nx, ny, layer);
                cx = nx;
                cy = ny;
              }
            }
          }
        }
        if (segments.length > 45000) break;
      }

      // Extract text labels (room names) in viewport coordinates
      try {
        const textContent = await page.getTextContent();
        for (const item of textContent.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          const tr = item.transform;
          if (!Array.isArray(tr) || tr.length < 6) continue;
          const p = applyMat(vpMat, tr[4], tr[5]);
          texts.push({
            text: item.str.trim(),
            x: p.x,
            y: p.y,
            layer: 'PDF_Текст',
          });
        }
      } catch {
        // Ignore font decoding errors on malformed PDFs
      }
    }

    const hasNativeVectors = segments.length >= 10 && !opts?.forceRasterCv;

    if (!hasNativeVectors) {
      // Raster scan PDF (or user forced CV mode) -> run CV wall detector on rendered canvas
      const cvDoc = detectWallsFromCanvas(
        canvas,
        fileName,
        opts?.rasterOpts ?? DEFAULT_RASTER_DETECT_OPTS,
        {
          sourceKind: 'pdf',
          pageCount,
          activePage,
          pageNames,
          underlayDataUrl,
          notes: opts?.forceRasterCv
            ? `PDF (растровый CV-режим, стр. ${activePage}/${pageCount}): стены определены по изображению страницы. Откалибруйте масштаб в 2 клика.`
            : `Скан-PDF (стр. ${activePage}/${pageCount}): векторных линий не найдено, стены определены встроенным CV-детектором. Откалибруйте масштаб в 2 клика.`,
        }
      );
      return { doc: cvDoc, canvas, hasNativeVectors: false };
    }

    const layers = buildLayerSummary(segments);
    // Prefer thick/main lines and wall fills over thin hatches by default
    const hasMain = layers.some((l) => l.name === 'PDF_Основные_Линии' || l.name === 'PDF_Заливки_Стен');
    if (hasMain) {
      for (const l of layers) {
        l.likelyWall = l.name === 'PDF_Основные_Линии' || l.name === 'PDF_Заливки_Стен';
      }
    }

    // Default architectural scale assumption: 1:100 on paper (1 pt = 25.4/72 mm paper => *100 / renderScale)
    const defaultScaleToMm = Number(((100 * 25.4) / 72 / renderScale).toFixed(3));

    return {
      doc: {
        sourceKind: 'pdf',
        fileName,
        defaultScaleToMm,
        flipY: false,
        pageCount,
        activePage,
        pageNames,
        segments,
        texts,
        layers,
        underlayDataUrl,
        underlayWidthUnits: canvas.width,
        underlayHeightUnits: canvas.height,
        rasterWidthPx: canvas.width,
        rasterHeightPx: canvas.height,
        notes: `Векторный PDF (стр. ${activePage}/${pageCount}): извлечено ${segments.length} линий. Проверьте масштаб (по умолчанию 1:100) или выполните калибровку в 2 клика.`,
      },
      canvas,
      hasNativeVectors: true,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/* ============================================================================
 * DWG PARSER (@mlightcad/libredwg-web WASM — lazy-loaded on first .dwg import)
 * ============================================================================ */

type LibreDwgModule = Awaited<ReturnType<typeof import('@mlightcad/libredwg-web')['LibreDwg']['create']>>;
let libreDwgPromise: Promise<LibreDwgModule> | null = null;

async function getLibreDwgInstance(): Promise<LibreDwgModule> {
  if (!libreDwgPromise) {
    libreDwgPromise = (async () => {
      const { LibreDwg } = await import('@mlightcad/libredwg-web');
      return LibreDwg.create('./wasm/');
    })();
  }
  try {
    return await libreDwgPromise;
  } catch (err) {
    libreDwgPromise = null;
    throw err;
  }
}

function insunitsToMm(insunits?: number): number | null {
  switch (insunits) {
    case 1:
      return 25.4; // Inches
    case 2:
      return 304.8; // Feet
    case 4:
      return 1; // Millimeters
    case 5:
      return 10; // Centimeters
    case 6:
      return 1000; // Meters
    default:
      return null;
  }
}

function cleanCadMText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%[a-zA-Z0-9]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sampleBulgeArc(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bulge: number,
  out: Array<[number, number, number, number]>
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6 || Math.abs(bulge) < 1e-4) {
    out.push([x1, y1, x2, y2]);
    return;
  }
  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-6) {
    out.push([x1, y1, x2, y2]);
    return;
  }
  const radius = Math.abs(chord / (2 * sinHalf));
  const sagittaDist = radius * Math.cos(theta / 2);
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const sign = bulge >= 0 ? 1 : -1;
  const cx = midX + nx * sagittaDist * sign;
  const cy = midY + ny * sagittaDist * sign;
  const a1 = Math.atan2(y1 - cy, x1 - cx);
  const steps = Math.max(3, Math.min(12, Math.ceil(Math.abs(theta) / (Math.PI / 10))));
  let px = x1;
  let py = y1;
  for (let s = 1; s <= steps; s++) {
    const a = a1 + (theta * s) / steps;
    const qx = cx + radius * Math.cos(a);
    const qy = cy + radius * Math.sin(a);
    out.push([px, py, qx, qy]);
    px = qx;
    py = qy;
  }
}

/**
 * Parses binary CAD .dwg drawings offline in the browser via @mlightcad/libredwg-web (WASM).
 */
export async function parseDwgArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ParsedPlanDocument> {
  const { Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  const libredwg = await getLibreDwgInstance();

  const dwgPtr = libredwg.dwg_read_data(buffer, Dwg_File_Type.DWG);
  if (dwgPtr === undefined || dwgPtr === 0) {
    throw new Error(
      'Не удалось прочитать DWG-файл. Проверьте, что файл не повреждён, или сохраните его в DXF (R2010–R2018).'
    );
  }

  let db;
  try {
    db = libredwg.convert(dwgPtr);
  } finally {
    libredwg.dwg_free(dwgPtr);
  }

  const blockMap = new Map<string, { basePoint: { x: number; y: number }; entities: typeof db.entities }>();
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (!blk.name || blk.name.startsWith('*Model_Space') || blk.name.startsWith('*Paper_Space')) continue;
    blockMap.set(blk.name, {
      basePoint: { x: blk.basePoint?.x ?? 0, y: blk.basePoint?.y ?? 0 },
      entities: blk.entities ?? [],
    });
  }

  const segments: RawVectorSegment[] = [];
  const texts: RawVectorText[] = [];

  const emitEntityList = (
    entities: typeof db.entities,
    mat: Mat2D,
    inheritedLayer: string | null,
    depth: number
  ) => {
    if (depth > 5 || segments.length > 60000) return;

    const addSeg = (x1: number, y1: number, x2: number, y2: number, layer: string) => {
      const p1 = applyMat(mat, x1, y1);
      const p2 = applyMat(mat, x2, y2);
      if (!Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p2.x) || !Number.isFinite(p2.y)) return;
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 1e-4) return;
      segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
    };

    for (const ent of entities) {
      if (ent.isInPaperSpace) continue;
      if (ent.isVisible === false) continue;
      const rawLayer = ent.layer && ent.layer !== '0' ? ent.layer : inheritedLayer || ent.layer || '0';
      const anyEnt = ent as unknown as Record<string, unknown>;

      if (ent.type === 'LINE') {
        const sp = anyEnt.startPoint as { x: number; y: number } | undefined;
        const ep = anyEnt.endPoint as { x: number; y: number } | undefined;
        if (sp && ep) addSeg(sp.x, sp.y, ep.x, ep.y, rawLayer);
      } else if (ent.type === 'LWPOLYLINE') {
        const verts = (anyEnt.vertices as Array<{ x: number; y: number; bulge?: number }>) ?? [];
        const closed = ((anyEnt.flag as number) ?? 0) & 1;
        const count = closed ? verts.length : verts.length - 1;
        for (let i = 0; i < count; i++) {
          const v1 = verts[i];
          const v2 = verts[(i + 1) % verts.length];
          const bulge = v1.bulge ?? 0;
          if (Math.abs(bulge) > 1e-4) {
            const pts: Array<[number, number, number, number]> = [];
            sampleBulgeArc(v1.x, v1.y, v2.x, v2.y, bulge, pts);
            for (const [ax, ay, bx, by] of pts) addSeg(ax, ay, bx, by, rawLayer);
          } else {
            addSeg(v1.x, v1.y, v2.x, v2.y, rawLayer);
          }
        }
      } else if (ent.type === 'POLYLINE2D' || ent.type === 'POLYLINE3D') {
        const verts = (anyEnt.vertices as Array<{ x: number; y: number; bulge?: number }>) ?? [];
        const closed = ((anyEnt.flag as number) ?? 0) & 1;
        const count = closed ? verts.length : verts.length - 1;
        for (let i = 0; i < count; i++) {
          const v1 = verts[i];
          const v2 = verts[(i + 1) % verts.length];
          addSeg(v1.x, v1.y, v2.x, v2.y, rawLayer);
        }
      } else if (ent.type === 'ARC') {
        const c = anyEnt.center as { x: number; y: number } | undefined;
        const r = Number(anyEnt.radius ?? 0);
        let a1 = Number(anyEnt.startAngle ?? 0);
        let a2 = Number(anyEnt.endAngle ?? 0);
        if (c && r > 1e-4) {
          // Handle either radians or degrees safely
          if (Math.abs(a1) > Math.PI * 2 + 0.1 || Math.abs(a2) > Math.PI * 2 + 0.1) {
            a1 = (a1 * Math.PI) / 180;
            a2 = (a2 * Math.PI) / 180;
          }
          if (a2 <= a1) a2 += Math.PI * 2;
          const span = a2 - a1;
          const steps = Math.max(4, Math.min(16, Math.ceil(span / (Math.PI / 10))));
          let px = c.x + r * Math.cos(a1);
          let py = c.y + r * Math.sin(a1);
          for (let s = 1; s <= steps; s++) {
            const a = a1 + (span * s) / steps;
            const qx = c.x + r * Math.cos(a);
            const qy = c.y + r * Math.sin(a);
            addSeg(px, py, qx, qy, rawLayer);
            px = qx;
            py = qy;
          }
        }
      } else if (ent.type === 'SOLID') {
        const c1 = anyEnt.corner1 as { x: number; y: number } | undefined;
        const c2 = anyEnt.corner2 as { x: number; y: number } | undefined;
        const c3 = anyEnt.corner3 as { x: number; y: number } | undefined;
        const c4 = (anyEnt.corner4 as { x: number; y: number } | undefined) ?? c3;
        if (c1 && c2 && c3 && c4) {
          // CAD SOLID vertices are bow-tie ordered: c1 -> c2 -> c4 -> c3
          addSeg(c1.x, c1.y, c2.x, c2.y, rawLayer);
          addSeg(c2.x, c2.y, c4.x, c4.y, rawLayer);
          addSeg(c4.x, c4.y, c3.x, c3.y, rawLayer);
          addSeg(c3.x, c3.y, c1.x, c1.y, rawLayer);
        }
      } else if (ent.type === 'TEXT') {
        const text = cleanCadMText(String(anyEnt.text ?? ''));
        const pt = (anyEnt.startPoint ?? anyEnt.endPoint) as { x: number; y: number } | undefined;
        if (text && pt) {
          const p = applyMat(mat, pt.x, pt.y);
          texts.push({ text, x: p.x, y: p.y, layer: rawLayer });
        }
      } else if (ent.type === 'MTEXT') {
        const text = cleanCadMText(String(anyEnt.text ?? ''));
        const pt = anyEnt.insertionPoint as { x: number; y: number } | undefined;
        if (text && pt) {
          const p = applyMat(mat, pt.x, pt.y);
          texts.push({ text, x: p.x, y: p.y, layer: rawLayer });
        }
      } else if (ent.type === 'INSERT') {
        const blkName = String(anyEnt.name ?? '');
        const blk = blockMap.get(blkName);
        const ins = anyEnt.insertionPoint as { x: number; y: number } | undefined;
        if (blk && ins) {
          const sx = Number(anyEnt.xScale ?? 1) || 1;
          const sy = Number(anyEnt.yScale ?? 1) || 1;
          let rot = Number(anyEnt.rotation ?? 0);
          if (Math.abs(rot) > Math.PI * 2 + 0.1) rot = (rot * Math.PI) / 180;
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);
          // Translate(-base) -> Scale -> Rotate -> Translate(ins)
          const tNeg: Mat2D = [1, 0, 0, 1, -blk.basePoint.x, -blk.basePoint.y];
          const sr: Mat2D = [cos * sx, sin * sx, -sin * sy, cos * sy, ins.x, ins.y];
          const childMat = mulMat(mat, mulMat(sr, tNeg));
          emitEntityList(blk.entities, childMat, rawLayer, depth + 1);
        }
      }
    }
  };

  emitEntityList(db.entities ?? [], [1, 0, 0, 1, 0, 0], null, 0);

  const layers = buildLayerSummary(segments);
  const headerUnits = insunitsToMm((db.header as Record<string, unknown> | undefined)?.INSUNITS as number | undefined);
  const defaultScaleToMm = headerUnits ?? guessScaleToMm(segments);
  const ver = db.header?.ACADVER ? ` (${db.header.ACADVER})` : '';

  return {
    sourceKind: 'dwg',
    fileName,
    defaultScaleToMm,
    flipY: true,
    pageCount: 1,
    activePage: 1,
    pageNames: ['Модель'],
    segments,
    texts,
    layers,
    notes: `Бинарный DWG${ver}: извлечено ${segments.length} отрезков на ${layers.length} слоях${
      headerUnits ? `, единицы чертежа учтены автоматически (×${headerUnits} мм)` : ''
    }.`,
  };
}
