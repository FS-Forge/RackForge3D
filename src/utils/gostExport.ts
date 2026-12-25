import { GostSheetFormat } from '../types/rack';

function safeSlug(name: string): string {
  const s = name
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return s || 'gost_drawing';
}

export function getSheetDimensionsMm(format: GostSheetFormat): { w: number; h: number; cssPage: string } {
  switch (format) {
    case 'A4-portrait':
      return { w: 210, h: 297, cssPage: 'A4 portrait' };
    case 'A4-landscape':
      return { w: 297, h: 210, cssPage: 'A4 landscape' };
    case 'A3-landscape':
    default:
      return { w: 420, h: 297, cssPage: 'A3 landscape' };
  }
}

function serializeSvg(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

/** Downloads the exact vector GOST drawing as .svg (ready for Word, CorelDraw, Illustrator, Inkscape) */
export function exportGostSvg(svgEl: SVGSVGElement, title: string) {
  const xml = serializeSvg(svgEl);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${date}_${safeSlug(title)}_GOST.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Renders the vector GOST drawing at crisp 300 DPI and downloads as .png */
export function exportGostPng(
  svgEl: SVGSVGElement,
  format: GostSheetFormat,
  title: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const { w, h } = getSheetDimensionsMm(format);
    // 300 DPI conversion: mm / 25.4 * 300 (capped cleanly for fast export)
    const dpi = format === 'A3-landscape' ? 220 : 300;
    const pxW = Math.round((w / 25.4) * dpi);
    const pxH = Math.round((h / 25.4) * dpi);

    const xml = serializeSvg(svgEl);
    const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pxW, pxH);
      ctx.drawImage(img, 0, 0, pxW, pxH);
      URL.revokeObjectURL(url);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      const date = new Date().toISOString().slice(0, 10);
      a.href = pngUrl;
      a.download = `${date}_${safeSlug(title)}_GOST.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      resolve();
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to rasterize SVG'));
    };

    img.src = url;
  });
}

/** Opens a dedicated marginless print window configured for exact A3/A4 1:1 PDF output */
export function printGostPdf(svgEl: SVGSVGElement, format: GostSheetFormat, title: string) {
  const { w, h, cssPage } = getSheetDimensionsMm(format);
  const xml = serializeSvg(svgEl);
  const win = window.open('', '_blank', 'width=1100,height=800');
  if (!win) return;

  win.document.open();
  win.document.write(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <title>${title} — ГОСТ</title>
  <style>
    @page { size: ${cssPage}; margin: 0; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${w}mm;
      height: ${h}mm;
      background: #fff;
      overflow: hidden;
    }
    svg {
      display: block;
      width: ${w}mm;
      height: ${h}mm;
    }
  </style>
</head>
<body>
  ${xml}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 200);
    };
  </script>
</body>
</html>`);
  win.document.close();
}
