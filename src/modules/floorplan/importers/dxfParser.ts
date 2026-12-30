import {
  buildLayerSummary,
  guessScaleToMm,
  ParsedPlanDocument,
  RawVectorSegment,
  RawVectorText,
} from './wallReconstructor';

interface DxfPair {
  code: number;
  value: string;
}

interface DxfBlockDef {
  name: string;
  baseX: number;
  baseY: number;
  segments: RawVectorSegment[];
  texts: RawVectorText[];
}

const INSUNITS_TO_MM: Record<number, number> = {
  1: 25.4, // Inches
  2: 304.8, // Feet
  4: 1, // Millimeters
  5: 10, // Centimeters
  6: 1000, // Meters
};

/** Decodes DXF bytes supporting both UTF-8 and legacy Windows-1251 Cyrillic DXF files */
function decodeDxfBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // If UTF-8 produced replacement chars (U+FFFD), fallback to Windows-1251 (common in Russian CAD)
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1251').decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

/** Strips DXF MTEXT formatting codes like {\fArial|...;Текст}, \P, \H2.5x; */
function cleanDxfText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%[cCdDpP]/g, (m) => (m.toLowerCase() === '%%d' ? '°' : ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDxfPairs(text: string): DxfPair[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: DxfPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }
  return pairs;
}

function pushArcSegments(
  out: RawVectorSegment[],
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  layer: string
) {
  if (r <= 0) return;
  let sweep = endDeg - startDeg;
  while (sweep <= 0) sweep += 360;
  const steps = Math.max(4, Math.min(20, Math.ceil(sweep / 22)));
  let px = cx + r * Math.cos((startDeg * Math.PI) / 180);
  let py = cy + r * Math.sin((startDeg * Math.PI) / 180);
  for (let i = 1; i <= steps; i++) {
    const deg = startDeg + (sweep * i) / steps;
    const nx = cx + r * Math.cos((deg * Math.PI) / 180);
    const ny = cy + r * Math.sin((deg * Math.PI) / 180);
    out.push({ x1: px, y1: py, x2: nx, y2: ny, layer });
    px = nx;
    py = ny;
  }
}

interface InsertRecord {
  blockName: string;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rotDeg: number;
  layer: string;
}

function readEntityChunk(
  pairs: DxfPair[],
  startIdx: number,
  endIdx: number,
  segments: RawVectorSegment[],
  texts: RawVectorText[],
  inserts: InsertRecord[]
) {
  let i = startIdx;
  while (i < endIdx) {
    if (pairs[i].code !== 0) {
      i++;
      continue;
    }
    const entityType = pairs[i].value.toUpperCase();
    i++;

    // Collect group codes until next code === 0
    const entStart = i;
    while (i < endIdx && pairs[i].code !== 0) {
      i++;
    }
    const entEnd = i;

    const getStr = (code: number, def = ''): string => {
      for (let k = entStart; k < entEnd; k++) {
        if (pairs[k].code === code) return pairs[k].value;
      }
      return def;
    };
    const getNum = (code: number, def = 0): number => {
      const v = getStr(code, '');
      const n = Number(v);
      return v !== '' && Number.isFinite(n) ? n : def;
    };

    const layer = getStr(8, '0') || '0';

    if (entityType === 'LINE') {
      const x1 = getNum(10);
      const y1 = getNum(20);
      const x2 = getNum(11);
      const y2 = getNum(21);
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-6) {
        segments.push({ x1, y1, x2, y2, layer });
      }
    } else if (entityType === 'LWPOLYLINE') {
      const flags = getNum(70, 0);
      const closed = (flags & 1) !== 0;
      const verts: Array<{ x: number; y: number }> = [];
      let curX: number | null = null;
      for (let k = entStart; k < entEnd; k++) {
        if (pairs[k].code === 10) {
          curX = Number(pairs[k].value);
        } else if (pairs[k].code === 20 && curX !== null) {
          const cy = Number(pairs[k].value);
          if (Number.isFinite(curX) && Number.isFinite(cy)) {
            verts.push({ x: curX, y: cy });
          }
          curX = null;
        }
      }
      for (let v = 0; v + 1 < verts.length; v++) {
        segments.push({
          x1: verts[v].x,
          y1: verts[v].y,
          x2: verts[v + 1].x,
          y2: verts[v + 1].y,
          layer,
        });
      }
      if (closed && verts.length >= 3) {
        segments.push({
          x1: verts[verts.length - 1].x,
          y1: verts[verts.length - 1].y,
          x2: verts[0].x,
          y2: verts[0].y,
          layer,
        });
      }
    } else if (entityType === 'POLYLINE') {
      const flags = getNum(70, 0);
      const closed = (flags & 1) !== 0;
      const verts: Array<{ x: number; y: number }> = [];
      while (i < endIdx) {
        if (pairs[i].code === 0) {
          const subType = pairs[i].value.toUpperCase();
          i++;
          const subStart = i;
          while (i < endIdx && pairs[i].code !== 0) i++;
          if (subType === 'SEQEND') break;
          if (subType === 'VERTEX') {
            let vx = 0;
            let vy = 0;
            for (let k = subStart; k < i; k++) {
              if (pairs[k].code === 10) vx = Number(pairs[k].value) || 0;
              if (pairs[k].code === 20) vy = Number(pairs[k].value) || 0;
            }
            verts.push({ x: vx, y: vy });
          }
        } else {
          i++;
        }
      }
      for (let v = 0; v + 1 < verts.length; v++) {
        segments.push({
          x1: verts[v].x,
          y1: verts[v].y,
          x2: verts[v + 1].x,
          y2: verts[v + 1].y,
          layer,
        });
      }
      if (closed && verts.length >= 3) {
        segments.push({
          x1: verts[verts.length - 1].x,
          y1: verts[verts.length - 1].y,
          x2: verts[0].x,
          y2: verts[0].y,
          layer,
        });
      }
    } else if (entityType === 'ARC') {
      pushArcSegments(
        segments,
        getNum(10),
        getNum(20),
        getNum(40),
        getNum(50, 0),
        getNum(51, 90),
        layer
      );
    } else if (entityType === 'SOLID' || entityType === '3DFACE') {
      const pts = [
        { x: getNum(10), y: getNum(20) },
        { x: getNum(11), y: getNum(21) },
        { x: getNum(12), y: getNum(22) },
        { x: getNum(13, getNum(12)), y: getNum(23, getNum(22)) },
      ];
      for (let p = 0; p < 4; p++) {
        const a = pts[p];
        const b = pts[(p + 1) % 4];
        if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) {
          segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, layer });
        }
      }
    } else if (entityType === 'TEXT' || entityType === 'MTEXT') {
      let full = '';
      for (let k = entStart; k < entEnd; k++) {
        if (pairs[k].code === 3 || pairs[k].code === 1) {
          full += pairs[k].value;
        }
      }
      const cleaned = cleanDxfText(full);
      if (cleaned) {
        texts.push({
          text: cleaned,
          x: getNum(10),
          y: getNum(20),
          layer,
        });
      }
    } else if (entityType === 'INSERT') {
      const blockName = getStr(2);
      if (blockName) {
        inserts.push({
          blockName,
          x: getNum(10),
          y: getNum(20),
          sx: getNum(41, 1) || 1,
          sy: getNum(42, 1) || 1,
          rotDeg: getNum(50, 0),
          layer,
        });
      }
    }
  }
}

/**
 * Pure zero-dependency ASCII DXF parser supporting HEADER ($INSUNITS), BLOCKS + INSERT transforms,
 * LINE, LWPOLYLINE, POLYLINE/VERTEX, ARC, SOLID, TEXT & MTEXT with UTF-8/CP1251 detection.
 */
export function parseDxfArrayBuffer(buffer: ArrayBuffer, fileName: string): ParsedPlanDocument {
  const rawText = decodeDxfBuffer(buffer);
  const pairs = parseDxfPairs(rawText);

  let insUnits = 0;
  const blocks = new Map<string, DxfBlockDef>();
  const segments: RawVectorSegment[] = [];
  const texts: RawVectorText[] = [];
  const inserts: InsertRecord[] = [];

  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'SECTION') {
      i++;
      const secName = pairs[i]?.code === 2 ? pairs[i].value.toUpperCase() : '';
      i++;
      const secStart = i;
      while (i < pairs.length && !(pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'ENDSEC')) {
        i++;
      }
      const secEnd = i;

      if (secName === 'HEADER') {
        for (let k = secStart; k + 1 < secEnd; k++) {
          if (pairs[k].code === 9 && pairs[k].value.toUpperCase() === '$INSUNITS') {
            insUnits = parseInt(pairs[k + 1].value, 10) || 0;
          }
        }
      } else if (secName === 'BLOCKS') {
        let k = secStart;
        while (k < secEnd) {
          if (pairs[k].code === 0 && pairs[k].value.toUpperCase() === 'BLOCK') {
            k++;
            let bName = '';
            let baseX = 0;
            let baseY = 0;
            while (k < secEnd && pairs[k].code !== 0) {
              if (pairs[k].code === 2) bName = pairs[k].value;
              if (pairs[k].code === 10) baseX = Number(pairs[k].value) || 0;
              if (pairs[k].code === 20) baseY = Number(pairs[k].value) || 0;
              k++;
            }
            const bEntStart = k;
            while (k < secEnd && !(pairs[k].code === 0 && pairs[k].value.toUpperCase() === 'ENDBLK')) {
              k++;
            }
            const bSegs: RawVectorSegment[] = [];
            const bTexts: RawVectorText[] = [];
            const bIns: InsertRecord[] = [];
            readEntityChunk(pairs, bEntStart, k, bSegs, bTexts, bIns);
            if (bName && !bName.startsWith('*Paper_Space')) {
              blocks.set(bName, { name: bName, baseX, baseY, segments: bSegs, texts: bTexts });
            }
          } else {
            k++;
          }
        }
      } else if (secName === 'ENTITIES') {
        readEntityChunk(pairs, secStart, secEnd, segments, texts, inserts);
      }
    }
    i++;
  }

  // Expand top-level INSERT block references into world segments/texts
  for (const ins of inserts) {
    const blk = blocks.get(ins.blockName);
    if (!blk || blk.segments.length > 2500) continue;
    const rad = (ins.rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const xf = (x: number, y: number) => {
      const lx = (x - blk.baseX) * ins.sx;
      const ly = (y - blk.baseY) * ins.sy;
      return {
        x: ins.x + lx * cos - ly * sin,
        y: ins.y + lx * sin + ly * cos,
      };
    };
    for (const s of blk.segments) {
      const p1 = xf(s.x1, s.y1);
      const p2 = xf(s.x2, s.y2);
      segments.push({
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        layer: s.layer === '0' ? ins.layer : s.layer,
      });
    }
    for (const t of blk.texts) {
      const p = xf(t.x, t.y);
      texts.push({
        text: t.text,
        x: p.x,
        y: p.y,
        layer: t.layer === '0' ? ins.layer : t.layer,
      });
    }
  }

  const defaultScaleToMm = INSUNITS_TO_MM[insUnits] ?? guessScaleToMm(segments);
  const layers = buildLayerSummary(segments);

  return {
    sourceKind: 'dxf',
    fileName,
    defaultScaleToMm,
    flipY: true,
    pageCount: 1,
    activePage: 1,
    pageNames: ['Модель'],
    segments,
    texts,
    layers,
    notes:
      segments.length === 0
        ? 'В DXF не найдено векторных примитивов LINE/POLYLINE (возможно, бинарный DXF — пересохраните в ASCII DXF).'
        : undefined,
  };
}
