import * as THREE from 'three';

let cachedPowderBump: THREE.CanvasTexture | null = null;
let cachedBrushedMetal: THREE.CanvasTexture | null = null;
let cachedVentGrille: THREE.CanvasTexture | null = null;
let cachedBrushGrommet: THREE.CanvasTexture | null = null;

function drawHexagon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i + Math.PI / 6;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Generates a tileable alphaMap for perforated metal mesh doors (hexagonal honeycomb grid).
 * White = opaque metal web, Black = transparent ventilation cutout (~72% open area).
 */
export function createMeshDoorAlphaTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const w = 64;
  const h = 110;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#000000';
  const r = 15.2;
  const centers: [number, number][] = [
    [0, 0],
    [w, 0],
    [w / 2, h / 2],
    [0, h],
    [w, h],
  ];
  for (const [cx, cy] of centers) {
    drawHexagon(ctx, cx, cy, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.set(Math.max(10, repeatX * 0.72), Math.max(12, repeatY * 0.42));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable alphaMap for perforated 19" blanking panels (TSMO FP-1.4 style).
 * Fine uniform round perforation array across the steel face.
 */
export function createBlankPerforationTexture(uHeight: number): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#000000';
  const r = 8.4;
  const centers: [number, number][] = [
    [16, 16],
    [48, 16],
    [0, 48],
    [32, 48],
    [64, 48],
  ];
  for (const [cx, cy] of centers) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.set(22, Math.max(2, uHeight * 2.2));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared fine powder-coat micro-grain bump texture for server cabinet steel and painted chassis.
 */
export function getPowderCoatBumpTexture(): THREE.CanvasTexture {
  if (cachedPowderBump) return cachedPowderBump;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 112 + Math.floor(rand() * 32);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  cachedPowderBump = tex;
  return tex;
}

/**
 * Shared brushed anodized metal texture for faceplates, 19" rack ears and aluminum chassis.
 */
export function getBrushedMetalTexture(): THREE.CanvasTexture {
  if (cachedBrushedMetal) return cachedBrushedMetal;
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const lum = 116 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
    ctx.fillRect(0, y, w, 1);
    for (let s = 0; s < 3; s++) {
      const sx = Math.floor(rand() * w);
      const sw = 12 + Math.floor(rand() * 38);
      const sl = 104 + Math.floor(rand() * 48);
      ctx.fillStyle = `rgba(${sl},${sl},${sl},0.35)`;
      ctx.fillRect(sx, y, sw, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  cachedBrushedMetal = tex;
  return tex;
}

/**
 * Shared dark hexagonal ventilation grille texture for chassis side walls, rear exhausts & PSU grilles.
 */
export function getVentGrilleTexture(): THREE.CanvasTexture {
  if (cachedVentGrille) return cachedVentGrille;
  const w = 64;
  const h = 110;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d3542';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#090c11';
  const r = 13.8;
  const centers: [number, number][] = [
    [0, 0],
    [w, 0],
    [w / 2, h / 2],
    [0, h],
    [w, h],
  ];
  for (const [cx, cy] of centers) {
    drawHexagon(ctx, cx, cy, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.set(8, 3);
  tex.needsUpdate = true;
  cachedVentGrille = tex;
  return tex;
}

/**
 * Shared brush-strip cable entry texture for cabinet roof cable grommets.
 */
export function getBrushGrommetTexture(): THREE.CanvasTexture {
  if (cachedBrushGrommet) return cachedBrushGrommet;
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, w, h);

  // Fine nylon bristles meeting at the horizontal centerline
  for (let x = 0; x < w; x += 2) {
    const shade = 24 + ((x * 7) % 18);
    ctx.strokeStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h / 2 - 1);
    ctx.moveTo(x + 1, h);
    ctx.lineTo(x + 1, h / 2 + 1);
    ctx.stroke();
  }
  // Center parting seam
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, h / 2 - 2, w, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedBrushGrommet = tex;
  return tex;
}

/**
 * Generates an EIA-310 19" mounting rail perforation texture:
 * 3 square cage-nut holes (9.5mm) per 1U along the rail strip.
 */
export function createRailSquareHolesTexture(units: number): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base galvanized/painted steel rail surface
  ctx.fillStyle = '#475262';
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic vertical highlight
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 3 EIA-310 square mounting holes per 1U along the inner edge (leaves room for U-label on outer half)
  const holeSize = 15;
  const holeX = 6;
  const holeYs = [14, 56, 98];
  for (const hy of holeYs) {
    // Beveled bright inner rim
    ctx.fillStyle = '#64748b';
    ctx.fillRect(holeX - 1, hy - 1, holeSize + 2, holeSize + 2);
    // Dark punched square cutout
    ctx.fillStyle = '#0c1017';
    ctx.fillRect(holeX, hy, holeSize, holeSize);
  }

  // Thin horizontal U-boundary hairline
  ctx.fillStyle = 'rgba(203,213,225,0.22)';
  ctx.fillRect(0, 0, w, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.set(1, units);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Single high-DPI transparent CanvasTexture replacing up to 188+ individual <Text> and tick meshes
 * on 19" rails (reduces rail markings from ~380 draw calls down to 4 draw calls).
 */
export function createRailUnitMarkingsTexture(
  units: number,
  showLabels: boolean,
  isRear: boolean
): THREE.CanvasTexture {
  const pxPerU = units > 30 ? 40 : 48;
  const w = 80;
  const h = Math.max(64, units * pxPerU);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  const tickColor = isRear ? '#94a3b8' : '#cbd5e1';
  const textColor = isRear ? '#cbd5e1' : '#f8fafc';

  // Top closing divider tick
  ctx.fillStyle = tickColor;
  ctx.fillRect(6, 0, w - 12, 3);

  ctx.font = `700 ${Math.round(pxPerU * 0.44)}px "JetBrains Mono", Consolas, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Canvas Y=0 is TOP (unit = units), Y=h is BOTTOM (unit = 1)
  for (let u = 1; u <= units; u++) {
    const slotTop = (units - u) * pxPerU;
    const slotBot = slotTop + pxPerU;

    // Divider tick at bottom boundary of unit u
    ctx.fillStyle = tickColor;
    ctx.fillRect(6, Math.min(h - 3, slotBot - 2), w - 12, 3);

    if (showLabels) {
      const cy = slotTop + pxPerU / 2;
      ctx.fillStyle = textColor;
      ctx.fillText(`${u}U`, w / 2 + 4, cy);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
