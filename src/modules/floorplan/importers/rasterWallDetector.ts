import { buildLayerSummary, ParsedPlanDocument, RawVectorSegment } from './wallReconstructor';

export interface RasterDetectOptions {
  /** Luminance threshold [40..235]: pixels darker than this count as ink/walls (auto-inverts on dark bg) */
  brightnessThreshold: number;
  /** Minimum wall stroke width in pixels on the normalized analysis canvas (default 3) */
  minWallPx: number;
  /** Minimum wall segment length in pixels (default 22) */
  minRunPx: number;
}

export const DEFAULT_RASTER_DETECT_OPTS: RasterDetectOptions = {
  brightnessThreshold: 170,
  minWallPx: 3,
  minRunPx: 22,
};

const MAX_ANALYSIS_SIDE_PX = 1400;

interface BandRun {
  /** Axis start/end along the run direction (X for horizontal, Y for vertical) */
  a1: number;
  a2: number;
  /** Cross-axis span (Y for horizontal, X for vertical) */
  c1: number;
  c2: number;
  /** Accumulated weighted cross-axis centers */
  samples: number;
}

/**
 * Extracts thick straight horizontal or vertical wall bands from a binary mask using
 * run-length encoding + adjacent scanline band merging.
 */
function extractAxisBands(
  mask: Uint8Array,
  width: number,
  height: number,
  horizontal: boolean,
  minRunPx: number,
  minThickPx: number,
  maxThickPx: number
): Array<{ x1: number; y1: number; x2: number; y2: number; thick: number }> {
  const outerLen = horizontal ? height : width;
  const innerLen = horizontal ? width : height;

  const active: BandRun[] = [];
  const finished: BandRun[] = [];

  for (let c = 0; c < outerLen; c++) {
    // 1. Collect runs along this scanline
    const runs: Array<{ a1: number; a2: number }> = [];
    let start = -1;
    let gap = 0;
    const maxGap = 2;

    for (let a = 0; a < innerLen; a++) {
      const idx = horizontal ? c * width + a : a * width + c;
      const on = mask[idx] === 1;
      if (on) {
        if (start < 0) start = a;
        gap = 0;
      } else if (start >= 0) {
        gap++;
        if (gap > maxGap) {
          const end = a - gap;
          if (end - start + 1 >= minRunPx) {
            runs.push({ a1: start, a2: end });
          }
          start = -1;
          gap = 0;
        }
      }
    }
    if (start >= 0) {
      const end = innerLen - 1 - gap;
      if (end - start + 1 >= minRunPx) {
        runs.push({ a1: start, a2: end });
      }
    }

    // 2. Match scanline runs to active bands from previous scanline
    const matchedActive = new Set<number>();
    const nextRuns: BandRun[] = [];

    for (const r of runs) {
      let bestIdx = -1;
      let bestOverlap = 0;
      const rLen = r.a2 - r.a1 + 1;

      for (let i = 0; i < active.length; i++) {
        if (matchedActive.has(i)) continue;
        const b = active[i];
        const ov = Math.min(b.a2, r.a2) - Math.max(b.a1, r.a1) + 1;
        if (ov <= 0) continue;
        const bLen = b.a2 - b.a1 + 1;
        const ratio = ov / Math.max(rLen, bLen);
        if (ratio >= 0.65 && ov > bestOverlap) {
          bestOverlap = ov;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        matchedActive.add(bestIdx);
        const b = active[bestIdx];
        // Blend endpoints slightly to avoid jagged bevel artifacts while keeping wall length accurate
        b.a1 = Math.min(b.a1, r.a1);
        b.a2 = Math.max(b.a2, r.a2);
        b.c2 = c;
        b.samples += 1;
      } else {
        nextRuns.push({ a1: r.a1, a2: r.a2, c1: c, c2: c, samples: 1 });
      }
    }

    // Close unmatched active bands
    for (let i = active.length - 1; i >= 0; i--) {
      if (!matchedActive.has(i)) {
        finished.push(active[i]);
        active.splice(i, 1);
      }
    }
    for (const nr of nextRuns) active.push(nr);
  }

  for (const b of active) finished.push(b);

  const out: Array<{ x1: number; y1: number; x2: number; y2: number; thick: number }> = [];
  for (const b of finished) {
    const thick = b.c2 - b.c1 + 1;
    const len = b.a2 - b.a1 + 1;
    if (thick < minThickPx || thick > maxThickPx) continue;
    // Aspect ratio guard: reject square blobs/furniture icons
    if (len < Math.max(minRunPx, thick * 1.9)) continue;
    const midC = (b.c1 + b.c2) / 2;
    if (horizontal) {
      out.push({ x1: b.a1, y1: midC, x2: b.a2, y2: midC, thick });
    } else {
      out.push({ x1: midC, y1: b.a1, x2: midC, y2: b.a2, thick });
    }
  }
  return out;
}

/**
 * Fast separable box morphological erosion or dilation on a binary mask (0/1).
 * Erosion removes thin text/dimension lines; dilation restores wall body thickness.
 */
function morphSeparable(
  src: Uint8Array,
  width: number,
  height: number,
  radius: number,
  isErode: boolean
): Uint8Array {
  if (radius <= 0) return new Uint8Array(src);
  const tmp = new Uint8Array(width * height);
  const dst = new Uint8Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      let val = isErode ? 1 : 0;
      for (let k = x0; k <= x1; k++) {
        const px = src[row + k];
        if (isErode) {
          if (px === 0) {
            val = 0;
            break;
          }
        } else if (px === 1) {
          val = 1;
          break;
        }
      }
      tmp[row + x] = val;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      let val = isErode ? 1 : 0;
      for (let k = y0; k <= y1; k++) {
        const px = tmp[k * width + x];
        if (isErode) {
          if (px === 0) {
            val = 0;
            break;
          }
        } else if (px === 1) {
          val = 1;
          break;
        }
      }
      dst[y * width + x] = val;
    }
  }
  return dst;
}

/**
 * Pure TypeScript / TypedArray computer-vision wall detector for floorplan images and scanned PDFs.
 */
export function detectWallsFromImageData(
  imageData: ImageData,
  opts: Partial<RasterDetectOptions> = {}
): { segments: RawVectorSegment[]; isDarkBackground: boolean } {
  const threshold = Math.max(30, Math.min(240, opts.brightnessThreshold ?? DEFAULT_RASTER_DETECT_OPTS.brightnessThreshold));
  const minWallPx = Math.max(1, Math.min(24, Math.round(opts.minWallPx ?? DEFAULT_RASTER_DETECT_OPTS.minWallPx)));
  const minRunPx = Math.max(12, Math.round(opts.minRunPx ?? Math.max(DEFAULT_RASTER_DETECT_OPTS.minRunPx, minWallPx * 4)));

  const { width, height, data } = imageData;
  const total = width * height;
  const lum = new Uint8Array(total);
  let darkCount = 0;

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const a = data[p + 3];
    // Composite transparent pixels over white
    const l =
      a < 16
        ? 255
        : Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    lum[i] = l;
    if (l < 128) darkCount++;
  }

  // Handle dark-mode CAD screenshots automatically
  const isDarkBackground = darkCount > total * 0.58;
  const binary = new Uint8Array(total);
  if (isDarkBackground) {
    const invThr = 255 - threshold;
    for (let i = 0; i < total; i++) {
      binary[i] = lum[i] > invThr ? 1 : 0;
    }
  } else {
    for (let i = 0; i < total; i++) {
      binary[i] = lum[i] < threshold ? 1 : 0;
    }
  }

  // Morphological opening strips thin annotation lines, grid lines, and dimension arrows
  const morphRadius = minWallPx >= 3 ? Math.max(1, Math.floor((minWallPx - 1) / 2)) : 0;
  let cleaned: Uint8Array = binary;
  if (morphRadius > 0) {
    const eroded = morphSeparable(binary, width, height, morphRadius, true);
    cleaned = morphSeparable(eroded, width, height, morphRadius, false);
  }

  const maxWallPx = Math.max(minWallPx * 6, Math.round(Math.min(width, height) * 0.055));

  const horiz = extractAxisBands(cleaned, width, height, true, minRunPx, minWallPx, maxWallPx);
  const vert = extractAxisBands(cleaned, width, height, false, minRunPx, minWallPx, maxWallPx);

  const segments: RawVectorSegment[] = [];
  for (const h of horiz) {
    segments.push({
      x1: h.x1,
      y1: h.y1,
      x2: h.x2,
      y2: h.y2,
      layer: 'CV_Стены_Гориз',
      knownWidthUnits: h.thick,
    });
  }
  for (const v of vert) {
    segments.push({
      x1: v.x1,
      y1: v.y1,
      x2: v.x2,
      y2: v.y2,
      layer: 'CV_Стены_Верт',
      knownWidthUnits: v.thick,
    });
  }

  // If morphological opening wiped out very thin-line raster plans, retry once with raw binary mask
  if (segments.length < 4 && morphRadius > 0) {
    const fallbackH = extractAxisBands(binary, width, height, true, minRunPx, 1, maxWallPx);
    const fallbackV = extractAxisBands(binary, width, height, false, minRunPx, 1, maxWallPx);
    for (const h of fallbackH) {
      segments.push({
        x1: h.x1,
        y1: h.y1,
        x2: h.x2,
        y2: h.y2,
        layer: 'CV_Контуры_Тонкие',
        knownWidthUnits: h.thick,
      });
    }
    for (const v of fallbackV) {
      segments.push({
        x1: v.x1,
        y1: v.y1,
        x2: v.x2,
        y2: v.y2,
        layer: 'CV_Контуры_Тонкие',
        knownWidthUnits: v.thick,
      });
    }
  }

  return { segments, isDarkBackground };
}

/**
 * Runs the CV wall detector directly on an HTMLCanvasElement (used by both image upload and scanned PDF).
 */
export function detectWallsFromCanvas(
  canvas: HTMLCanvasElement,
  fileName: string,
  opts: Partial<RasterDetectOptions> = {},
  extra?: {
    sourceKind?: 'raster' | 'pdf';
    pageCount?: number;
    activePage?: number;
    pageNames?: string[];
    notes?: string;
    underlayDataUrl?: string;
  }
): ParsedPlanDocument {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Не удалось получить 2D-контекст Canvas для анализа изображения');
  }

  const w = canvas.width;
  const h = canvas.height;
  const imageData = ctx.getImageData(0, 0, w, h);
  const { segments, isDarkBackground } = detectWallsFromImageData(imageData, opts);
  const layers = buildLayerSummary(segments);
  for (const l of layers) l.likelyWall = true;

  // Estimate default scale so the longer side of the plan starts around 18 meters (18 000 mm)
  const longerSide = Math.max(w, h, 1);
  const defaultScaleToMm = Number((18000 / longerSide).toFixed(3));
  const underlayDataUrl = extra?.underlayDataUrl ?? canvas.toDataURL('image/png');

  const baseNote =
    extra?.notes ??
    `Растровый анализ (CV): найдено ${segments.length} фрагментов стен${
      isDarkBackground ? ' (тёмный фон инвертирован автоматически)' : ''
    }. Для точных размеров выполните калибровку в 2 клика.`;

  return {
    sourceKind: extra?.sourceKind ?? 'raster',
    fileName,
    defaultScaleToMm,
    flipY: false,
    pageCount: extra?.pageCount ?? 1,
    activePage: extra?.activePage ?? 1,
    pageNames: extra?.pageNames ?? ['Изображение'],
    segments,
    texts: [],
    layers,
    underlayDataUrl,
    underlayWidthUnits: w,
    underlayHeightUnits: h,
    rasterWidthPx: w,
    rasterHeightPx: h,
    notes: baseNote,
  };
}

/**
 * Loads PNG / JPG / WebP file into a normalized analysis canvas and extracts walls.
 */
export async function parseRasterPlanFile(
  file: File,
  opts: Partial<RasterDetectOptions> = {}
): Promise<{ doc: ParsedPlanDocument; canvas: HTMLCanvasElement }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Не удалось декодировать изображение плана'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, MAX_ANALYSIS_SIDE_PX / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(16, Math.round((img.naturalWidth || 800) * scale));
  const h = Math.max(16, Math.round((img.naturalHeight || 600) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Не удалось инициализировать Canvas для анализа растра');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const doc = detectWallsFromCanvas(canvas, file.name, opts, {
    sourceKind: 'raster',
    underlayDataUrl: dataUrl,
  });

  return { doc, canvas };
}
