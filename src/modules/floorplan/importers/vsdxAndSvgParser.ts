import { strFromU8, unzipSync } from 'fflate';
import {
  buildLayerSummary,
  guessScaleToMm,
  ParsedPlanDocument,
  RawVectorSegment,
  RawVectorText,
} from './wallReconstructor';

interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY: Mat2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

function getDirectCells(el: Element): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < el.children.length; i++) {
    const ch = el.children[i];
    if (ch.localName === 'Cell') {
      const n = ch.getAttribute('N');
      const v = ch.getAttribute('V');
      if (n && v !== null) map.set(n, v);
    }
  }
  return map;
}

function parseVsdxShapeRecursive(
  shapeEl: Element,
  parentMat: Mat2D,
  layerNames: Map<string, string>,
  segments: RawVectorSegment[],
  texts: RawVectorText[]
) {
  const cells = getDirectCells(shapeEl);
  const pinX = Number(cells.get('PinX') ?? 0) || 0;
  const pinY = Number(cells.get('PinY') ?? 0) || 0;
  const locPinX = Number(cells.get('LocPinX') ?? 0) || 0;
  const locPinY = Number(cells.get('LocPinY') ?? 0) || 0;
  const width = Number(cells.get('Width') ?? 0) || 0;
  const height = Number(cells.get('Height') ?? 0) || 0;
  const angle = Number(cells.get('Angle') ?? 0) || 0;
  const beginXStr = cells.get('BeginX');
  const beginYStr = cells.get('BeginY');
  const endXStr = cells.get('EndX');
  const endYStr = cells.get('EndY');

  // Resolve layer name from LayerMem cell (semicolon-separated indices)
  let layer = 'Схема';
  const layerMem = cells.get('LayerMem');
  if (layerMem) {
    const firstIdx = layerMem.split(';')[0]?.trim();
    if (firstIdx && layerNames.has(firstIdx)) {
      layer = layerNames.get(firstIdx)!;
    }
  } else {
    const nm = shapeEl.getAttribute('NameU') || shapeEl.getAttribute('Name') || '';
    if (/wall|стен|перегород/i.test(nm)) layer = 'Стены';
  }

  // Build local-to-parent affine transform: translate(pinX, pinY) * rotate(angle) * translate(-locPinX, -locPinY)
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const localMat: Mat2D = {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: pinX - (cos * locPinX - sin * locPinY),
    f: pinY - (sin * locPinX + cos * locPinY),
  };
  const worldMat = mulMat(parentMat, localMat);

  // 1D connector / wall shape with explicit BeginX/EndX
  let emittedGeometry = false;
  if (
    beginXStr !== undefined &&
    beginYStr !== undefined &&
    endXStr !== undefined &&
    endYStr !== undefined
  ) {
    const bx = Number(beginXStr);
    const by = Number(beginYStr);
    const ex = Number(endXStr);
    const ey = Number(endYStr);
    if (Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(ex) && Number.isFinite(ey)) {
      const p1 = applyMat(parentMat, bx, by);
      const p2 = applyMat(parentMat, ex, ey);
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (len > 0.02) {
        segments.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          layer,
          knownWidthUnits: height > 0.01 && height < len * 0.45 ? height : undefined,
        });
        emittedGeometry = true;
      }
    }
  }

  // Geometry sections (MoveTo / LineTo / RelMoveTo / RelLineTo)
  if (!emittedGeometry) {
    for (let i = 0; i < shapeEl.children.length; i++) {
      const ch = shapeEl.children[i];
      if (ch.localName !== 'Section' || ch.getAttribute('N') !== 'Geometry') continue;
      let curX: number | null = null;
      let curY: number | null = null;
      for (let r = 0; r < ch.children.length; r++) {
        const row = ch.children[r];
        if (row.localName !== 'Row') continue;
        const rType = row.getAttribute('T') || '';
        const rCells = getDirectCells(row);
        const rawX = Number(rCells.get('X'));
        const rawY = Number(rCells.get('Y'));
        if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;

        const isRel = rType.startsWith('Rel');
        const lx = isRel ? rawX * width : rawX;
        const ly = isRel ? rawY * height : rawY;

        if (rType === 'MoveTo' || rType === 'RelMoveTo') {
          curX = lx;
          curY = ly;
        } else if (
          (rType === 'LineTo' ||
            rType === 'RelLineTo' ||
            rType === 'ArcTo' ||
            rType === 'EllipticalArcTo' ||
            rType === 'RelQuadBezTo' ||
            rType === 'RelCubBezTo') &&
          curX !== null &&
          curY !== null
        ) {
          const p1 = applyMat(worldMat, curX, curY);
          const p2 = applyMat(worldMat, lx, ly);
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.015) {
            segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
            emittedGeometry = true;
          }
          curX = lx;
          curY = ly;
        }
      }
    }
  }

  // Fallback for master-based wall rectangles whose Geometry lives in masters/*.xml (long thin box!)
  if (!emittedGeometry && width > 0.05 && height > 0.05) {
    const ratio = Math.max(width / height, height / width);
    const nameAttr = (shapeEl.getAttribute('NameU') || shapeEl.getAttribute('Name') || '').toLowerCase();
    const isWallLike = ratio >= 2.6 || /wall|стен|room|помещ/i.test(nameAttr);
    if (isWallLike) {
      if (ratio >= 3.2) {
        // Long slim wall bar -> emit centerline with known thickness!
        const horiz = width >= height;
        const p1 = applyMat(worldMat, horiz ? 0 : width / 2, horiz ? height / 2 : 0);
        const p2 = applyMat(worldMat, horiz ? width : width / 2, horiz ? height / 2 : height);
        segments.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          layer: 'Стены',
          knownWidthUnits: Math.min(width, height),
        });
      } else {
        // Room outline rectangle -> emit 4 edges
        const c0 = applyMat(worldMat, 0, 0);
        const c1 = applyMat(worldMat, width, 0);
        const c2 = applyMat(worldMat, width, height);
        const c3 = applyMat(worldMat, 0, height);
        segments.push(
          { x1: c0.x, y1: c0.y, x2: c1.x, y2: c1.y, layer },
          { x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, layer },
          { x1: c2.x, y1: c2.y, x2: c3.x, y2: c3.y, layer },
          { x1: c3.x, y1: c3.y, x2: c0.x, y2: c0.y, layer }
        );
      }
    }
  }

  // Extract shape text label (room names)
  for (let i = 0; i < shapeEl.children.length; i++) {
    const ch = shapeEl.children[i];
    if (ch.localName === 'Text') {
      const txt = (ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length >= 2) {
        const center = applyMat(worldMat, width / 2, height / 2);
        texts.push({ text: txt, x: center.x, y: center.y, layer });
      }
    } else if (ch.localName === 'Shapes') {
      for (let j = 0; j < ch.children.length; j++) {
        const childShape = ch.children[j];
        if (childShape.localName === 'Shape') {
          parseVsdxShapeRecursive(childShape, worldMat, layerNames, segments, texts);
        }
      }
    }
  }
}

/**
 * Pure offline .vsdx parser (ZIP + XML via fflate + DOMParser):
 * Extracts multi-page list, drawing scale (inches * DrawingScale/PageScale -> mm),
 * wall geometries, rectangular wall masters, layers, and room labels.
 */
export function parseVsdxArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  pageNumber = 1
): ParsedPlanDocument {
  const archive = unzipSync(new Uint8Array(buffer));
  const parser = new DOMParser();

  // Discover pages and their targets from visio/pages/pages.xml & _rels/pages.xml.rels
  const pageEntries: Array<{ name: string; targetPath: string; scaleRatio: number }> = [];
  const relsMap = new Map<string, string>();

  const relsBytes = archive['visio/pages/_rels/pages.xml.rels'];
  if (relsBytes) {
    const relsDoc = parser.parseFromString(strFromU8(relsBytes), 'application/xml');
    const relEls = relsDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relEls.length; i++) {
      const id = relEls[i].getAttribute('Id');
      const target = relEls[i].getAttribute('Target');
      if (id && target) {
        const clean = target.replace(/^\/+/, '');
        relsMap.set(id, clean.startsWith('visio/') ? clean : `visio/pages/${clean}`);
      }
    }
  }

  const pagesBytes = archive['visio/pages/pages.xml'];
  if (pagesBytes) {
    const pagesDoc = parser.parseFromString(strFromU8(pagesBytes), 'application/xml');
    const pageEls = pagesDoc.getElementsByTagName('Page');
    for (let i = 0; i < pageEls.length; i++) {
      const pEl = pageEls[i];
      const name = pEl.getAttribute('Name') || pEl.getAttribute('NameU') || `Лист ${i + 1}`;
      let drawingScale = 1;
      let pageScale = 1;
      const sheet = pEl.getElementsByTagName('PageSheet')[0];
      if (sheet) {
        const cells = getDirectCells(sheet);
        drawingScale = Number(cells.get('DrawingScale') ?? 1) || 1;
        pageScale = Number(cells.get('PageScale') ?? 1) || 1;
      }
      const relEl = pEl.getElementsByTagName('Rel')[0];
      const relId =
        relEl?.getAttribute('r:id') ||
        relEl?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
        '';
      const targetPath = relsMap.get(relId) ?? `visio/pages/page${i + 1}.xml`;
      pageEntries.push({
        name,
        targetPath,
        scaleRatio: pageScale > 0 ? drawingScale / pageScale : 1,
      });
    }
  }

  // Fallback scan if pages.xml was non-standard
  if (pageEntries.length === 0) {
    Object.keys(archive)
      .filter((k) => /^visio\/pages\/page\d+\.xml$/i.test(k))
      .sort()
      .forEach((k, idx) => {
        pageEntries.push({ name: `Лист ${idx + 1}`, targetPath: k, scaleRatio: 1 });
      });
  }

  const safeIdx = Math.max(0, Math.min(pageEntries.length - 1, pageNumber - 1));
  const activeEntry = pageEntries[safeIdx];
  const segments: RawVectorSegment[] = [];
  const texts: RawVectorText[] = [];

  if (activeEntry && archive[activeEntry.targetPath]) {
    const xmlDoc = parser.parseFromString(strFromU8(archive[activeEntry.targetPath]), 'application/xml');

    // Parse optional Layer table
    const layerNames = new Map<string, string>();
    const sections = xmlDoc.getElementsByTagName('Section');
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getAttribute('N') === 'Layer') {
        const rows = sections[i].getElementsByTagName('Row');
        for (let r = 0; r < rows.length; r++) {
          const ix = rows[r].getAttribute('IX');
          const rCells = getDirectCells(rows[r]);
          const nm = rCells.get('Name');
          if (ix !== null && nm) layerNames.set(ix, nm);
        }
      }
    }

    const shapesRoot = xmlDoc.getElementsByTagName('Shapes')[0];
    if (shapesRoot) {
      for (let i = 0; i < shapesRoot.children.length; i++) {
        const ch = shapesRoot.children[i];
        if (ch.localName === 'Shape') {
          parseVsdxShapeRecursive(ch, IDENTITY, layerNames, segments, texts);
        }
      }
    }
  }

  // Visio native internal units are inches (25.4 mm) multiplied by DrawingScale / PageScale
  const scaleFromPage = 25.4 * (activeEntry?.scaleRatio ?? 1);
  const defaultScaleToMm =
    scaleFromPage >= 25 && scaleFromPage <= 50000 ? scaleFromPage : guessScaleToMm(segments);

  return {
    sourceKind: 'vsdx',
    fileName,
    defaultScaleToMm,
    flipY: true,
    pageCount: Math.max(1, pageEntries.length),
    activePage: safeIdx + 1,
    pageNames: pageEntries.length > 0 ? pageEntries.map((p) => p.name) : ['Лист 1'],
    segments,
    texts,
    layers: buildLayerSummary(segments),
    notes:
      segments.length === 0
        ? 'На выбранном листе .vsdx не найдено векторных стен (попробуйте переключить лист или откалибруйте масштаб).'
        : undefined,
  };
}

// ==================== SVG Vector Parser ====================

function parseSvgTransform(attr: string | null): Mat2D {
  if (!attr) return IDENTITY;
  let m = IDENTITY;
  const re = /(translate|scale|rotate|matrix)\s*\(([^)]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2]
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    if (fn === 'translate' && nums.length >= 1) {
      m = mulMat(m, { a: 1, b: 0, c: 0, d: 1, e: nums[0], f: nums[1] ?? 0 });
    } else if (fn === 'scale' && nums.length >= 1) {
      m = mulMat(m, { a: nums[0], b: 0, c: 0, d: nums[1] ?? nums[0], e: 0, f: 0 });
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        m = mulMat(m, { a: 1, b: 0, c: 0, d: 1, e: cx, f: cy });
        m = mulMat(m, { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
        m = mulMat(m, { a: 1, b: 0, c: 0, d: 1, e: -cx, f: -cy });
      } else {
        m = mulMat(m, { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
      }
    } else if (fn === 'matrix' && nums.length >= 6) {
      m = mulMat(m, { a: nums[0], b: nums[1], c: nums[2], d: nums[3], e: nums[4], f: nums[5] });
    }
  }
  return m;
}

function parseSvgPathData(d: string, mat: Mat2D, layer: string, out: RawVectorSegment[]) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return;
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const nextNum = () => Number(tokens[i++]) || 0;
  const emit = (x1: number, y1: number, x2: number, y2: number) => {
    const p1 = applyMat(mat, x1, y1);
    const p2 = applyMat(mat, x2, y2);
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.1) {
      out.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
    }
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'M' || cmd === 'm') {
      const nx = nextNum() + (cmd === 'm' ? cx : 0);
      const ny = nextNum() + (cmd === 'm' ? cy : 0);
      cx = sx = nx;
      cy = sy = ny;
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const nx = nextNum() + (cmd === 'l' ? cx : 0);
      const ny = nextNum() + (cmd === 'l' ? cy : 0);
      emit(cx, cy, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd === 'H' || cmd === 'h') {
      const nx = nextNum() + (cmd === 'h' ? cx : 0);
      emit(cx, cy, nx, cy);
      cx = nx;
    } else if (cmd === 'V' || cmd === 'v') {
      const ny = nextNum() + (cmd === 'v' ? cy : 0);
      emit(cx, cy, cx, ny);
      cy = ny;
    } else if (cmd === 'C' || cmd === 'c') {
      const rel = cmd === 'c';
      nextNum();
      nextNum();
      nextNum();
      nextNum();
      const nx = nextNum() + (rel ? cx : 0);
      const ny = nextNum() + (rel ? cy : 0);
      emit(cx, cy, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd === 'Q' || cmd === 'q') {
      const rel = cmd === 'q';
      nextNum();
      nextNum();
      const nx = nextNum() + (rel ? cx : 0);
      const ny = nextNum() + (rel ? cy : 0);
      emit(cx, cy, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd === 'Z' || cmd === 'z') {
      emit(cx, cy, sx, sy);
      cx = sx;
      cy = sy;
      cmd = '';
    } else {
      i++;
    }
  }
}

export function parseSvgText(svgText: string, fileName: string): ParsedPlanDocument {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const segments: RawVectorSegment[] = [];
  const texts: RawVectorText[] = [];

  const walk = (el: Element, parentMat: Mat2D, parentLayer: string) => {
    const tag = el.localName.toLowerCase();
    const curMat = mulMat(parentMat, parseSvgTransform(el.getAttribute('transform')));
    const layer =
      (tag === 'g'
        ? el.getAttribute('inkscape:label') || el.getAttribute('data-layer') || el.getAttribute('id')
        : null) || parentLayer;

    if (tag === 'line') {
      const p1 = applyMat(curMat, Number(el.getAttribute('x1')) || 0, Number(el.getAttribute('y1')) || 0);
      const p2 = applyMat(curMat, Number(el.getAttribute('x2')) || 0, Number(el.getAttribute('y2')) || 0);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.1) {
        segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
      }
    } else if (tag === 'rect') {
      const x = Number(el.getAttribute('x')) || 0;
      const y = Number(el.getAttribute('y')) || 0;
      const w = Number(el.getAttribute('width')) || 0;
      const h = Number(el.getAttribute('height')) || 0;
      if (w > 0.1 && h > 0.1) {
        const c0 = applyMat(curMat, x, y);
        const c1 = applyMat(curMat, x + w, y);
        const c2 = applyMat(curMat, x + w, y + h);
        const c3 = applyMat(curMat, x, y + h);
        segments.push(
          { x1: c0.x, y1: c0.y, x2: c1.x, y2: c1.y, layer },
          { x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, layer },
          { x1: c2.x, y1: c2.y, x2: c3.x, y2: c3.y, layer },
          { x1: c3.x, y1: c3.y, x2: c0.x, y2: c0.y, layer }
        );
      }
    } else if (tag === 'polyline' || tag === 'polygon') {
      const raw = (el.getAttribute('points') || '').trim();
      const nums = raw.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
      const pts: Array<{ x: number; y: number }> = [];
      for (let k = 0; k + 1 < nums.length; k += 2) {
        pts.push(applyMat(curMat, nums[k], nums[k + 1]));
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        segments.push({ x1: pts[k].x, y1: pts[k].y, x2: pts[k + 1].x, y2: pts[k + 1].y, layer });
      }
      if (tag === 'polygon' && pts.length >= 3) {
        segments.push({
          x1: pts[pts.length - 1].x,
          y1: pts[pts.length - 1].y,
          x2: pts[0].x,
          y2: pts[0].y,
          layer,
        });
      }
    } else if (tag === 'path') {
      const d = el.getAttribute('d');
      if (d) parseSvgPathData(d, curMat, layer, segments);
    } else if (tag === 'text') {
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length >= 2) {
        const p = applyMat(curMat, Number(el.getAttribute('x')) || 0, Number(el.getAttribute('y')) || 0);
        texts.push({ text: txt, x: p.x, y: p.y, layer });
      }
    }

    for (let i = 0; i < el.children.length; i++) {
      walk(el.children[i], curMat, layer);
    }
  };

  if (doc.documentElement) {
    walk(doc.documentElement, IDENTITY, 'SVG');
  }

  return {
    sourceKind: 'svg',
    fileName,
    defaultScaleToMm: guessScaleToMm(segments),
    flipY: false,
    pageCount: 1,
    activePage: 1,
    pageNames: ['SVG'],
    segments,
    texts,
    layers: buildLayerSummary(segments),
  };
}
