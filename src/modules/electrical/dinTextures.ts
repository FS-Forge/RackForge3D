import * as THREE from 'three';
import { DinModuleTemplate } from './types';

const textureCache = new Map<string, THREE.CanvasTexture>();

const VENDOR_SERIES: Record<string, Record<string, string>> = {
  IEK: {
    mcb: 'ВА47-29',
    rcd: 'ВД1-63',
    rcbo: 'АВДТ32',
    'voltage-relay': 'РН-263т',
    'load-switch': 'ВН-32',
    contactor: 'КМ20',
    spd: 'ОПС1',
  },
  EKF: {
    mcb: 'PROxima',
    rcd: 'УЗО ЭМ',
    rcbo: 'АВДТ-63',
    'voltage-relay': 'РКН-63',
    'load-switch': 'ВН-63',
  },
  DEKraft: {
    mcb: 'ВА-101',
    rcd: 'УЗО-03',
    rcbo: 'ДИФ-101',
    'load-switch': 'ВН-102',
  },
  CHINT: {
    mcb: 'NB1-63',
    rcd: 'NL1-63',
    rcbo: 'NB1L',
    contactor: 'NCH8',
  },
  'Systeme Electric': {
    mcb: 'City9 Set',
    rcd: 'City9 УЗО',
    rcbo: 'City9 АВДТ',
  },
};

/**
 * Generates a crisp, realistic procedural front faceplate CanvasTexture modeled after
 * real DIN breakers (IEK ВА47-29 / EKF / DEKraft / CHINT / Systeme Electric):
 * brand logo, colored series stripe, rating, 230/400V~, [4500] / [3] boxes,
 * and standard IEC electrical schematic symbol.
 */
export function getDinFaceplateTexture(tpl: DinModuleTemplate): THREE.CanvasTexture {
  const key = `${tpl.id}|${tpl.vendor}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = Math.max(192, tpl.widthM * 160);
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. Clean molded off-white / light-gray polycarbonate base
    ctx.fillStyle = tpl.bodyColor || '#eef2f6';
    ctx.fillRect(0, 0, w, h);

    // Subtle top bevel & side shadows
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.45)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(15,23,42,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Multi-pole vertical molding seams (17.5mm pitch)
    if (tpl.widthM > 1) {
      ctx.strokeStyle = 'rgba(100,116,139,0.35)';
      ctx.lineWidth = 2;
      for (let i = 1; i < tpl.widthM; i++) {
        const sx = (w / tpl.widthM) * i;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
        ctx.stroke();
      }
    }

    const padX = 14;

    // 2. Vendor Logo (bold crisp typography like IEK in reference photo)
    ctx.fillStyle = '#1e293b';
    ctx.font = '900 32px "Segoe UI", Arial, sans-serif';
    ctx.textBaseline = 'top';
    const vendorShort =
      tpl.vendor === 'Systeme Electric' ? 'SE' : tpl.vendor.toUpperCase();
    ctx.fillText(vendorShort, padX, 12);

    // 3. Colored Series Stripe (iconic yellow band on IEK, red on EKF, green on SE, blue on CHINT)
    const stripeY = 52;
    const stripeH = 26;
    ctx.fillStyle = tpl.accentColor || '#f59e0b';
    ctx.fillRect(padX, stripeY, w - padX * 2, stripeH);

    ctx.fillStyle = tpl.vendor === 'IEK' ? '#1e293b' : '#ffffff';
    ctx.font = '700 17px "Segoe UI", Arial, sans-serif';
    const seriesName =
      VENDOR_SERIES[tpl.vendor]?.[tpl.kind] ?? tpl.shortName.slice(0, 10);
    ctx.fillText(seriesName, padX + 6, stripeY + 4);

    // 4. Main Rating Text (e.g. C25, B16, 40A 30mA)
    ctx.fillStyle = '#0f172a';
    const ratingStr =
      tpl.kind === 'mcb'
        ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
        : tpl.kind === 'rcd'
          ? `${tpl.ratedA}A`
          : tpl.kind === 'rcbo'
            ? `${tpl.curve ?? 'C'}${tpl.ratedA}`
            : tpl.ratedA
              ? `${tpl.ratedA}A`
              : tpl.shortName;

    ctx.font = '800 34px "Segoe UI", Arial, sans-serif';
    ctx.fillText(ratingStr, tpl.widthM === 1 ? padX + 58 : padX + 68, 92);

    // Sub-rating for RCD / RCBO (30mA type A)
    if (tpl.diffMa) {
      ctx.fillStyle = '#0369a1';
      ctx.font = '700 20px "Segoe UI", Arial, sans-serif';
      ctx.fillText(`IΔn ${tpl.diffMa}mA  [${tpl.diffType ?? 'A'}]`, padX, 136);
    } else {
      // Voltage text "230/400V~"
      ctx.fillStyle = '#334155';
      ctx.font = '600 18px "Segoe UI", Arial, sans-serif';
      ctx.fillText(tpl.poles >= 3 ? '400V~' : '230/400V~', padX, 136);
    }

    // 5. Breaking capacity box [4500] and Class box [3] (just like reference photo!)
    if (tpl.kind === 'mcb' || tpl.kind === 'rcbo') {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(padX, 166, 62, 26);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 17px Consolas, monospace';
      ctx.fillText('4500', padX + 8, 170);

      ctx.strokeRect(padX + 14, 196, 30, 24);
      ctx.fillText('3', padX + 23, 199);
    }

    // 6. Electrical Schematic Symbol on the right side (1 -> thermal/magnetic -> 2)
    const symX = w - 34;
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#0f172a';
    ctx.lineWidth = 2.4;

    if (tpl.kind === 'mcb' || tpl.kind === 'load-switch') {
      ctx.font = '700 14px Consolas, monospace';
      ctx.fillText('1', symX - 18, 86);
      ctx.fillText('2', symX - 18, 206);
      ctx.beginPath();
      // Top terminal dot + stem
      ctx.arc(symX, 94, 3, 0, Math.PI * 2);
      ctx.moveTo(symX, 94);
      ctx.lineTo(symX, 114);
      // Crossed breaker contact X
      ctx.moveTo(symX - 6, 108);
      ctx.lineTo(symX + 6, 120);
      ctx.moveTo(symX + 6, 108);
      ctx.lineTo(symX - 6, 120);
      // Switch blade
      ctx.moveTo(symX - 10, 120);
      ctx.lineTo(symX, 146);
      // Thermal bimetallic square bump
      ctx.lineTo(symX, 158);
      ctx.lineTo(symX - 9, 158);
      ctx.lineTo(symX - 9, 170);
      ctx.lineTo(symX, 170);
      // Magnetic half-circle bump
      ctx.lineTo(symX, 178);
      ctx.arc(symX, 185, 7, -Math.PI / 2, Math.PI / 2, true);
      ctx.lineTo(symX, 212);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(symX, 212, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (tpl.kind === 'rcd' || tpl.kind === 'rcbo') {
      // Differential toroid coil symbol
      ctx.beginPath();
      ctx.moveTo(symX - 14, 96);
      ctx.lineTo(symX - 14, 210);
      ctx.moveTo(symX + 6, 96);
      ctx.lineTo(symX + 6, 210);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(symX - 4, 178, 18, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}
