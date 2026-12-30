import { resolveDinTemplate } from './catalog';
import {
  DinModuleTemplate,
  DinTerminalRef,
  DinWire,
  EnclosureConfig,
  OutgoingCable,
  PhaseId,
  PlacedDinModule,
  WireGroup,
  WireRole,
} from './types';

export const BUS_N_ID = '__bus_n__';
export const BUS_PE_ID = '__bus_pe__';
export const IN_FEED_ID = '__in_feed__';
export const IN_RESERVE_FEED_ID = '__in_reserve_feed__';
export const OUT_CABLE_PREFIX = 'out:';

export function panelHasReserveFeed(modules: PlacedDinModule[]): boolean {
  return modules.some((m) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'ats' || k === 'ats-controller' || k === 'transfer-switch';
  });
}

export function isOutgoingCableRef(moduleId: string): boolean {
  return moduleId.startsWith(OUT_CABLE_PREFIX);
}

export function getOutgoingCableId(moduleId: string): string {
  return moduleId.slice(OUT_CABLE_PREFIX.length);
}

export function makeOutgoingCableModuleId(cableId: string): string {
  return `${OUT_CABLE_PREFIX}${cableId}`;
}

export const WIRE_ROLE_COLORS: Record<WireRole, string> = {
  L1: '#4a2511', // Тёмно-коричневый / L1 (ГОСТ 33542)
  L2: '#1e293b', // Чёрный / L2
  L3: '#dc2626', // Красный / L3
  N: '#2563eb',  // Синий / N
  PE: '#84cc16', // Жёлто-зелёный / PE
};

/**
 * Resolves the exact electrical conductor role (L1 / L2 / L3 / N / PE) of any module or busbar terminal.
 */
export function resolveTerminalRole(
  ref: DinTerminalRef,
  modules: PlacedDinModule[]
): WireRole {
  if (ref.moduleId === BUS_N_ID) return 'N';
  if (ref.moduleId === BUS_PE_ID) return 'PE';
  if (
    ref.moduleId === IN_FEED_ID ||
    ref.moduleId === IN_RESERVE_FEED_ID ||
    isOutgoingCableRef(ref.moduleId)
  ) {
    const tid = ref.terminalId.toLowerCase();
    if (tid.endsWith('-l2')) return 'L2';
    if (tid.endsWith('-l3')) return 'L3';
    if (tid.endsWith('-n')) return 'N';
    if (tid.endsWith('-pe')) return 'PE';
    return 'L1';
  }
  const mod = modules.find((m) => m.id === ref.moduleId);
  if (!mod) return 'L1';
  const tpl = resolveDinTemplate(mod.templateId);
  if (!tpl) return 'L1';

  const poleIdx = Math.min(
    Math.max(0, tpl.widthM - 1),
    Math.max(0, parseInt(ref.terminalId.split('-')[1] ?? '0', 10) || 0)
  );
  const terminals = getModuleTerminals(mod, tpl);
  const found = terminals.find((t) => t.id === ref.terminalId) ?? terminals.find((t) => t.poleIndex === poleIdx);
  return found?.defaultRole ?? 'L1';
}

/**
 * Validates whether two terminals can be legally & safely connected per ПУЭ / short-circuit safety.
 */
export function checkTerminalCompatibility(
  from: DinTerminalRef,
  to: DinTerminalRef,
  modules: PlacedDinModule[]
): { ok: true; role: WireRole } | { ok: false; reason: string } {
  if (from.moduleId === to.moduleId && from.terminalId === to.terminalId) {
    return { ok: false, reason: 'Нельзя соединить клемму саму с собой' };
  }
  if (from.moduleId === to.moduleId) {
    return { ok: false, reason: 'Нельзя закорачивать клеммы одного и того же аппарата' };
  }

  const roleA = resolveTerminalRole(from, modules);
  const roleB = resolveTerminalRole(to, modules);

  // PE break prohibition (ПУЭ 1.7.145)
  if (roleA === 'PE' || roleB === 'PE') {
    const otherModId = roleA === 'PE' ? to.moduleId : from.moduleId;
    if (
      otherModId !== BUS_PE_ID &&
      otherModId !== IN_FEED_ID &&
      otherModId !== IN_RESERVE_FEED_ID &&
      !isOutgoingCableRef(otherModId)
    ) {
      const targetMod = modules.find((m) => m.id === otherModId);
      const tpl = targetMod ? resolveDinTemplate(targetMod.templateId) : null;
      if (
        tpl &&
        tpl.kind !== 'busbar-pe' &&
        tpl.kind !== 'spd' &&
        tpl.kind !== 'din-psu' &&
        tpl.kind !== 'din-terminal'
      ) {
        return {
          ok: false,
          reason:
            'ЗАПРЕЩЕНО ПУЭ 1.7.145: защитный проводник PE нельзя заводить в автомат, УЗО или рубильник!',
        };
      }
    }
  }

  if (roleA === roleB) {
    return { ok: true, role: roleA };
  }

  // Cross-conductor short circuit / safety blocks
  const pair = new Set<WireRole>([roleA, roleB]);
  if (pair.has('N') && pair.has('PE')) {
    return {
      ok: false,
      reason:
        'ЗАПРЕЩЕНО ПУЭ 1.7.135: нельзя соединять рабочий ноль N и защитный проводник PE!',
    };
  }
  if (pair.has('N')) {
    const ph = roleA === 'N' ? roleB : roleA;
    return {
      ok: false,
      reason: `КОРОТКОЕ ЗАМЫКАНИЕ 230В: нельзя соединять фазу ${ph} с нулём N!`,
    };
  }
  if (pair.has('PE')) {
    const ph = roleA === 'PE' ? roleB : roleA;
    return {
      ok: false,
      reason: `КЗ НА ЗЕМЛЮ: нельзя соединять фазу ${ph} с шиной заземления PE!`,
    };
  }
  return {
    ok: false,
    reason: `МЕЖФАЗНОЕ КЗ 380В: нельзя соединять разные фазы ${roleA} и ${roleB}!`,
  };
}

export interface TerminalLocalInfo {
  id: string;
  side: 'top' | 'bot';
  poleIndex: number;
  label: string;
  defaultRole: WireRole;
}

/**
 * Returns the physical screw terminals (top & bottom) for any DIN module.
 */
export function getModuleTerminals(
  mod: PlacedDinModule,
  tpl: DinModuleTemplate
): TerminalLocalInfo[] {
  if (tpl.kind === 'blank') return [];
  const count = Math.max(1, tpl.widthM);
  const res: TerminalLocalInfo[] = [];

  const poleRole = (idx: number): WireRole => {
    if (tpl.kind === 'busbar-n') return 'N';
    if (tpl.kind === 'busbar-pe') return 'PE';
    if (tpl.kind === 'rcd' || tpl.kind === 'rcbo' || tpl.kind === 'voltage-relay' || tpl.kind === 'spd') {
      if (idx === count - 1) return 'N';
    }
    if (tpl.kind === 'mcb' && tpl.poles === 2 && idx === 1) return 'N';
    if (tpl.kind === 'load-switch' && (tpl.poles === 2 || tpl.poles === 4) && idx === count - 1) return 'N';
    if (tpl.poles >= 3 || mod.phase === '3P') {
      return idx === 0 ? 'L1' : idx === 1 ? 'L2' : idx === 2 ? 'L3' : 'N';
    }
    return mod.phase === 'L2' ? 'L2' : mod.phase === 'L3' ? 'L3' : 'L1';
  };

  for (let i = 0; i < count; i++) {
    const role = poleRole(i);
    res.push({
      id: `top-${i}`,
      side: 'top',
      poleIndex: i,
      label: `Вход ${i + 1} (${role})`,
      defaultRole: role,
    });
    res.push({
      id: `bot-${i}`,
      side: 'bot',
      poleIndex: i,
      label: `Выход ${i + 1} (${role})`,
      defaultRole: role,
    });
  }
  return res;
}

function phaseToRole(phase: PhaseId): WireRole {
  if (phase === 'L2') return 'L2';
  if (phase === 'L3') return 'L3';
  return 'L1';
}

/**
 * Generates a realistic, factory-quality internal PuGV wiring harness & copper comb busbars
 * matching the logical electrical topology of the panel:
 * Input MCB -> RKN -> Cross-module / Master Switch -> RCDs -> Group MCBs (via PIN comb busbars)
 * plus Blue N links from RCDs to top Neutral busbar.
 */
/**
 * Generates default outgoing cables (ВВГнг-LS) matching all outgoing group MCBs / RCBOs.
 */
function findInputBreaker(modules: PlacedDinModule[]): PlacedDinModule | undefined {
  const isSwitch = (m: PlacedDinModule) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'mcb' || k === 'load-switch';
  };
  return (
    modules.find(
      (m) =>
        isSwitch(m) &&
        (m.zone === 'Ввод' || m.label.toLowerCase().includes('ввод'))
    ) ?? modules.find((m) => m.railIndex === 0 && m.slotM === 0 && isSwitch(m))
  );
}

export function buildDefaultOutgoingCables(modules: PlacedDinModule[]): OutgoingCable[] {
  const inputMod = findInputBreaker(modules);
  const cables: OutgoingCable[] = [];
  for (const mod of modules) {
    if (inputMod && mod.id === inputMod.id) continue; // skip main input breaker (left OR right!)
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl || (tpl.kind !== 'mcb' && tpl.kind !== 'rcbo')) continue;
    const is3P = tpl.poles >= 3 || mod.phase === '3P';
    const lbl = mod.label.toLowerCase();
    const defaultApps: OutgoingCable['appliances'] = [];
    if (lbl.includes('свет')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'led-light', name: 'Освещение LED', powerW: 250, active: true });
    } else if (lbl.includes('кухн') || lbl.includes('фартук')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'kettle', name: 'Электрочайник', powerW: 2200, active: true });
      defaultApps.push({ id: `ap-${mod.id}-2`, presetId: 'microwave', name: 'Микроволновка', powerW: 1400, active: false });
    } else if (lbl.includes('духов')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'oven', name: 'Духовой шкаф', powerW: 3200, active: true });
    } else if (lbl.includes('вароч')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'cooktop', name: 'Варочная панель', powerW: 5200, active: true });
    } else if (lbl.includes('стирал')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'washer', name: 'Стиральная машина', powerW: 2100, active: true });
    } else if (lbl.includes('бойлер') || lbl.includes('водонаг')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'boiler', name: 'Бойлер', powerW: 2000, active: true });
    } else if (lbl.includes('холодил')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'fridge', name: 'Холодильник', powerW: 350, active: true });
      defaultApps.push({ id: `ap-${mod.id}-2`, presetId: 'router-nas', name: 'Роутер / NAS', powerW: 80, active: true });
    } else if (lbl.includes('посудом')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'dishwasher', name: 'Посудомойка', powerW: 2000, active: true });
    } else if (lbl.includes('кондиц')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'ac', name: 'Кондиционер', powerW: 1400, active: true });
    } else if (lbl.includes('розет')) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'pc', name: 'ПК + Монитор', powerW: 600, active: true });
      defaultApps.push({ id: `ap-${mod.id}-2`, presetId: 'iron', name: 'Утюг', powerW: 2400, active: false });
    } else if (mod.loadW && mod.loadW > 0) {
      defaultApps.push({ id: `ap-${mod.id}-1`, presetId: 'custom', name: mod.label, powerW: mod.loadW, active: true });
    }

    cables.push({
      id: `cab-${mod.id}`,
      name: mod.label,
      exitSide: 'top',
      phases: is3P ? 3 : 1,
      gaugeMm2: mod.cableMm2 ?? (tpl.ratedA && tpl.ratedA <= 10 ? 1.5 : 2.5),
      isWetZone: mod.isWetZone,
      linkedModuleId: mod.id,
      appliances: defaultApps,
    });
  }
  return cables;
}

export function autoGeneratePanelWires(
  enclosure: EnclosureConfig,
  modules: PlacedDinModule[],
  outgoingCables: OutgoingCable[] = []
): DinWire[] {
  if (modules.length === 0) return [];
  const wires: DinWire[] = [];
  let seq = 1;

  const pushWire = (
    from: DinTerminalRef,
    to: DinTerminalRef,
    role: WireRole,
    gaugeMm2: number,
    kind: 'wire' | 'comb' = 'wire',
    label?: string
  ) => {
    wires.push({
      id: `w-auto-${seq++}`,
      from,
      to,
      kind,
      role,
      gaugeMm2,
      color: WIRE_ROLE_COLORS[role],
      label,
      autoGenerated: true,
    });
  };

  const sorted = [...modules].sort((a, b) =>
    a.railIndex !== b.railIndex ? a.railIndex - b.railIndex : a.slotM - b.slotM
  );
  const gaugeMain = enclosure.internalWireMm2 || 6;
  const is3P = enclosure.supplyType === '3p-400';

  const inputMod = findInputBreaker(sorted);
  const atsMod = sorted.find((m) => {
    const k = resolveDinTemplate(m.templateId)?.kind;
    return k === 'ats' || k === 'transfer-switch';
  });
  const rknMod = sorted.find((m) => resolveDinTemplate(m.templateId)?.kind === 'voltage-relay');
  const crossMod = sorted.find((m) => resolveDinTemplate(m.templateId)?.kind === 'cross-module');
  const masterMod = sorted.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== inputMod?.id
  );
  const rcdMods = sorted.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'rcd');
  const rcboMods = sorted.filter((m) => resolveDinTemplate(m.templateId)?.kind === 'rcbo');

  // Helper to connect multi-pole L (+ optional N) between two upstream modules (bottom -> top)
  const linkUpstream = (src: PlacedDinModule, dst: PlacedDinModule, label: string) => {
    const srcTpl = resolveDinTemplate(src.templateId);
    const dstTpl = resolveDinTemplate(dst.templateId);
    if (!srcTpl || !dstTpl) return;
    const polesToLink = Math.min(srcTpl.widthM, dstTpl.widthM);
    for (let p = 0; p < polesToLink; p++) {
      let role: WireRole = 'L1';
      if (is3P && polesToLink >= 3) {
        role = p === 0 ? 'L1' : p === 1 ? 'L2' : p === 2 ? 'L3' : 'N';
      } else if (p === polesToLink - 1 && polesToLink >= 2) {
        role = 'N';
      } else {
        role = phaseToRole(dst.phase);
      }
      pushWire(
        { moduleId: src.id, terminalId: `bot-${p}` },
        { moduleId: dst.id, terminalId: `top-${p}` },
        role,
        gaugeMain,
        'wire',
        label
      );
    }
  };

  // 0. Incoming Feeder Cable (Top-Left Gland) -> Main Input Breaker + Bottom PE Busbar!
  if (inputMod) {
    const inTpl = resolveDinTemplate(inputMod.templateId);
    const inGauge = enclosure.incomingCableMm2 || gaugeMain;
    if (is3P) {
      const poles = Math.min(3, inTpl?.widthM ?? 3);
      (['L1', 'L2', 'L3'] as WireRole[]).slice(0, poles).forEach((role, pIdx) => {
        pushWire(
          { moduleId: IN_FEED_ID, terminalId: `in-${role.toLowerCase()}` },
          { moduleId: inputMod.id, terminalId: `top-${pIdx}` },
          role,
          inGauge,
          'wire',
          `Ввод ${role}`
        );
      });
      // Incoming N -> 4th pole of 4P input OR directly to Blue N Busbar
      if (inTpl && inTpl.widthM >= 4) {
        pushWire(
          { moduleId: IN_FEED_ID, terminalId: 'in-n' },
          { moduleId: inputMod.id, terminalId: 'top-3' },
          'N',
          inGauge,
          'wire',
          'Ввод N'
        );
      } else {
        pushWire(
          { moduleId: IN_FEED_ID, terminalId: 'in-n' },
          { moduleId: BUS_N_ID, terminalId: 'n-0' },
          'N',
          inGauge,
          'wire',
          'Ввод N → шина N'
        );
      }
    } else {
      pushWire(
        { moduleId: IN_FEED_ID, terminalId: 'in-l1' },
        { moduleId: inputMod.id, terminalId: 'top-0' },
        'L1',
        inGauge,
        'wire',
        'Ввод L1'
      );
      if (inTpl && inTpl.widthM >= 2) {
        pushWire(
          { moduleId: IN_FEED_ID, terminalId: 'in-n' },
          { moduleId: inputMod.id, terminalId: 'top-1' },
          'N',
          inGauge,
          'wire',
          'Ввод N'
        );
      } else {
        pushWire(
          { moduleId: IN_FEED_ID, terminalId: 'in-n' },
          { moduleId: BUS_N_ID, terminalId: 'n-0' },
          'N',
          inGauge,
          'wire',
          'Ввод N → шина N'
        );
      }
    }

    // Incoming PE -> Bottom PE busbar (when not 2-wire TN-C old fund!)
    if (enclosure.earthing !== 'tn-c') {
      pushWire(
        { moduleId: IN_FEED_ID, terminalId: 'in-pe' },
        { moduleId: BUS_PE_ID, terminalId: 'pe-0' },
        'PE',
        inGauge,
        'wire',
        'Ввод PE → шина PE'
      );
    }
  }

  // 0b. ATS / Transfer Switch Reserve Feed (Ввод 2 — Резерв / Генератор) -> right half of ATS top terminals
  if (atsMod) {
    const atsTpl = resolveDinTemplate(atsMod.templateId);
    const resGauge = enclosure.reserveCableMm2 || enclosure.incomingCableMm2 || gaugeMain;
    const halfOffset = Math.max(1, Math.floor((atsTpl?.widthM ?? 4) / 2));
    if (is3P) {
      (['L1', 'L2', 'L3'] as WireRole[]).forEach((role, idx) => {
        const pIdx = Math.min((atsTpl?.widthM ?? 8) - 1, halfOffset + idx);
        pushWire(
          { moduleId: IN_RESERVE_FEED_ID, terminalId: `in-${role.toLowerCase()}` },
          { moduleId: atsMod.id, terminalId: `top-${pIdx}` },
          role,
          resGauge,
          'wire',
          `Резерв Ввод 2 (${role})`
        );
      });
      if ((atsTpl?.widthM ?? 0) >= halfOffset + 4) {
        pushWire(
          { moduleId: IN_RESERVE_FEED_ID, terminalId: 'in-n' },
          { moduleId: atsMod.id, terminalId: `top-${halfOffset + 3}` },
          'N',
          resGauge,
          'wire',
          'Резерв Ввод 2 (N)'
        );
      }
    } else {
      pushWire(
        { moduleId: IN_RESERVE_FEED_ID, terminalId: 'in-l1' },
        { moduleId: atsMod.id, terminalId: `top-${halfOffset}` },
        'L1',
        resGauge,
        'wire',
        'Резерв Ввод 2 (L1)'
      );
      if ((atsTpl?.widthM ?? 0) > halfOffset + 1) {
        pushWire(
          { moduleId: IN_RESERVE_FEED_ID, terminalId: 'in-n' },
          { moduleId: atsMod.id, terminalId: `top-${halfOffset + 1}` },
          'N',
          resGauge,
          'wire',
          'Резерв Ввод 2 (N)'
        );
      }
    }
  }

  // 1. Main Backbone Chain: Input -> ATS (if present) -> RKN -> Cross -> Master Switch
  let mainFeedNode: PlacedDinModule | undefined = inputMod;

  if (mainFeedNode && atsMod) {
    linkUpstream(mainFeedNode, atsMod, 'Ввод 1 → АВР');
    mainFeedNode = atsMod;
  } else if (!mainFeedNode && atsMod) {
    mainFeedNode = atsMod;
  }

  if (mainFeedNode && rknMod) {
    linkUpstream(mainFeedNode, rknMod, 'Ввод → РКН');
    mainFeedNode = rknMod;
  }

  // Non-disconnectable RCBOs branch BEFORE Master Switch
  const nonDiscMods = rcboMods.filter((m) => m.isNonDisconnectable);
  for (const nd of nonDiscMods) {
    if (mainFeedNode) {
      const role = phaseToRole(nd.phase);
      pushWire(
        { moduleId: mainFeedNode.id, terminalId: 'bot-0' },
        { moduleId: nd.id, terminalId: 'top-0' },
        role,
        Math.min(gaugeMain, 4),
        'wire',
        'Неотключаемая (L)'
      );
      const srcTpl = resolveDinTemplate(mainFeedNode.templateId);
      const nPole = srcTpl && srcTpl.widthM >= 2 ? srcTpl.widthM - 1 : -1;
      if (nPole >= 0) {
        pushWire(
          { moduleId: mainFeedNode.id, terminalId: `bot-${nPole}` },
          { moduleId: nd.id, terminalId: 'top-1' },
          'N',
          Math.min(gaugeMain, 4),
          'wire',
          'Неотключаемая (N)'
        );
      }
    }
  }

  if (mainFeedNode && crossMod) {
    linkUpstream(mainFeedNode, crossMod, 'РКН → Кросс-модуль');
    mainFeedNode = crossMod;
  }

  if (mainFeedNode && masterMod) {
    linkUpstream(mainFeedNode, masterMod, 'Питание Мастер-выкл.');
    mainFeedNode = masterMod;
  }

  // 2. Main Feed -> Top of Neutral Busbar (for main N distribution)
  if (mainFeedNode) {
    const mfTpl = resolveDinTemplate(mainFeedNode.templateId);
    if (mfTpl && mfTpl.widthM >= 2) {
      pushWire(
        { moduleId: mainFeedNode.id, terminalId: `bot-${mfTpl.widthM - 1}` },
        { moduleId: BUS_N_ID, terminalId: 'n-0' },
        'N',
        gaugeMain,
        'wire',
        'Ноль на шину N'
      );
    }
  }

  // 3. Distribute from Main Feed -> Every RCD + Every Disconnectable RCBO
  const distTargets = [
    ...rcdMods,
    ...rcboMods.filter((m) => !m.isNonDisconnectable),
  ];

  distTargets.forEach((dst, idx) => {
    const dstTpl = resolveDinTemplate(dst.templateId);
    if (!dstTpl || !mainFeedNode) return;
    const mfTpl = resolveDinTemplate(mainFeedNode.templateId);
    if (!mfTpl) return;

    if (dstTpl.poles >= 3 && mfTpl.widthM >= 3) {
      linkUpstream(mainFeedNode, dst, `Питание ${dst.label}`);
    } else {
      const phRole = is3P ? phaseToRole(dst.phase) : 'L1';
      const srcPole =
        is3P && mfTpl.widthM >= 3
          ? dst.phase === 'L2'
            ? 1
            : dst.phase === 'L3'
              ? 2
              : 0
          : 0;
      pushWire(
        { moduleId: mainFeedNode.id, terminalId: `bot-${srcPole}` },
        { moduleId: dst.id, terminalId: 'top-0' },
        phRole,
        gaugeMain,
        'wire',
        `Фаза → ${dst.label}`
      );
      // Connect N to right pole of 2P RCD/RCBO
      if (dstTpl.widthM >= 2) {
        pushWire(
          { moduleId: BUS_N_ID, terminalId: `n-${Math.min(7, idx + 1)}` },
          { moduleId: dst.id, terminalId: `top-${dstTpl.widthM - 1}` },
          'N',
          gaugeMain,
          'wire',
          `Ноль → ${dst.label}`
        );
      }
    }

    // For RCD: route its bottom N pole to its dedicated isolated N-bus slot
    if (dstTpl.kind === 'rcd' && dstTpl.widthM >= 2) {
      pushWire(
        { moduleId: dst.id, terminalId: `bot-${dstTpl.widthM - 1}` },
        { moduleId: BUS_N_ID, terminalId: `n-${Math.min(7, idx + 4)}` },
        'N',
        gaugeMain,
        'wire',
        `Выход N (${dst.neutralBusId ?? 'N'})`
      );
    }
  });

  // 4. RCD bottom -> Group MCBs (first MCB via PuGV jumper, adjacent MCBs via solid Copper Comb Busbar!)
  for (const rcd of rcdMods) {
    const rcdTpl = resolveDinTemplate(rcd.templateId);
    if (!rcdTpl) continue;
    const groupMcbs = sorted.filter(
      (m) => m.rcdGroupId === rcd.id && resolveDinTemplate(m.templateId)?.kind === 'mcb'
    );
    if (groupMcbs.length === 0) continue;

    // Feeder wire from RCD bottom -> first MCB top
    const firstMcb = groupMcbs[0];
    const firstTpl = resolveDinTemplate(firstMcb.templateId);
    if (firstTpl) {
      const poles = Math.min(rcdTpl.widthM, firstTpl.widthM);
      for (let p = 0; p < poles; p++) {
        const role: WireRole =
          poles >= 3 ? (p === 0 ? 'L1' : p === 1 ? 'L2' : 'L3') : phaseToRole(firstMcb.phase);
        pushWire(
          { moduleId: rcd.id, terminalId: `bot-${p}` },
          { moduleId: firstMcb.id, terminalId: `top-${p}` },
          role,
          gaugeMain,
          'wire',
          `${rcd.label} → ${firstMcb.label}`
        );
      }
    }

    // Bridge consecutive MCBs in the same RCD group
    for (let i = 0; i < groupMcbs.length - 1; i++) {
      const a = groupMcbs[i];
      const b = groupMcbs[i + 1];
      const wa = resolveDinTemplate(a.templateId)?.widthM ?? 1;
      const sameRailAdjacent = a.railIndex === b.railIndex && b.slotM === a.slotM + wa;
      const role = phaseToRole(b.phase);
      pushWire(
        { moduleId: a.id, terminalId: 'top-0' },
        { moduleId: b.id, terminalId: 'top-0' },
        role,
        gaugeMain,
        sameRailAdjacent ? 'comb' : 'wire',
        sameRailAdjacent ? 'Гребёнка PIN' : 'Перемычка ПуГВ'
      );
    }
  }

  // 5. Ungrouped MCBs (e.g. manually added without RCD) -> feed from mainFeedNode
  const ungroupedMcbs = sorted.filter(
    (m) =>
      m.id !== inputMod?.id &&
      !m.rcdGroupId &&
      resolveDinTemplate(m.templateId)?.kind === 'mcb'
  );
  for (const mcb of ungroupedMcbs) {
    if (!mainFeedNode) break;
    pushWire(
      { moduleId: mainFeedNode.id, terminalId: 'bot-0' },
      { moduleId: mcb.id, terminalId: 'top-0' },
      phaseToRole(mcb.phase),
      Math.min(gaugeMain, 4),
      'wire',
      `Прямое питание ${mcb.label}`
    );
  }

  // 6. Outgoing Consumer Cables (ВВГнг-LS) -> Linked MCB / RCBO bottom + N busbar + PE busbar
  outgoingCables.forEach((cab, idx) => {
    if (!cab.linkedModuleId) return;
    const mod = modules.find((m) => m.id === cab.linkedModuleId);
    if (!mod) return;
    const tpl = resolveDinTemplate(mod.templateId);
    if (!tpl) return;
    const cabModId = makeOutgoingCableModuleId(cab.id);

    if (cab.phases === 3 && tpl.widthM >= 3) {
      (['L1', 'L2', 'L3'] as WireRole[]).forEach((role, pIdx) => {
        pushWire(
          { moduleId: mod.id, terminalId: `bot-${pIdx}` },
          { moduleId: cabModId, terminalId: `out-${role.toLowerCase()}` },
          role,
          cab.gaugeMm2,
          'wire',
          `Отходящий ${cab.name} (${role})`
        );
      });
    } else {
      const phRole = phaseToRole(mod.phase);
      pushWire(
        { moduleId: mod.id, terminalId: 'bot-0' },
        { moduleId: cabModId, terminalId: `out-${phRole.toLowerCase()}` },
        phRole,
        cab.gaugeMm2,
        'wire',
        `Отходящий ${cab.name} (${phRole})`
      );
    }

    // Outgoing N -> RCBO bottom N terminal OR bottom blue N busbar
    if (tpl.kind === 'rcbo' && tpl.widthM >= 2) {
      pushWire(
        { moduleId: mod.id, terminalId: `bot-${tpl.widthM - 1}` },
        { moduleId: cabModId, terminalId: 'out-n' },
        'N',
        cab.gaugeMm2,
        'wire',
        `Отходящий ${cab.name} (N)`
      );
    } else {
      pushWire(
        { moduleId: BUS_N_ID, terminalId: `n-${Math.min(9, (idx % 8) + 2)}` },
        { moduleId: cabModId, terminalId: 'out-n' },
        'N',
        cab.gaugeMm2,
        'wire',
        `Отходящий ${cab.name} (N)`
      );
    }

    // Outgoing PE -> bottom brass PE busbar (when earthing has PE)
    if (enclosure.earthing !== 'tn-c') {
      pushWire(
        { moduleId: BUS_PE_ID, terminalId: `pe-${Math.min(9, (idx % 8) + 1)}` },
        { moduleId: cabModId, terminalId: 'out-pe' },
        'PE',
        cab.gaugeMm2,
        'wire',
        `Отходящий ${cab.name} (PE)`
      );
    }
  });

  return wires;
}

export interface ResolvedWireGroup {
  id: string;
  name: string;
  color: string;
  isCustom: boolean;
  /** Optional head breaker/RCD/Master module whose toggle disconnects this entire group */
  controlModuleId?: string;
  isControlOn?: boolean;
  isEnergized: boolean;
  subtitle?: string;
  wires: DinWire[];
}

/**
 * Organizes panel wires into collapsible groups matching real-world circuit disconnection logic:
 * 1. User-created custom groups (wires with explicit wire.groupId)
 * 2. Auto-groups by disconnection hierarchy:
 *    - Main Feed & Backbone (Input -> ATS -> RKN -> Cross -> Master Switch)
 *    - Non-disconnectable lines (bypassed before Master Switch)
 *    - One group per RCD (all downstream MCBs, PIN comb busbars & outgoing cables under that RCD)
 *    - Individual RCBOs (АВДТ)
 *    - Direct lines under Master Switch (MCBs without RCD)
 *    - Common N / PE busbar connections
 */
export function buildWireGroupsByTripLogic(
  wires: DinWire[],
  modules: PlacedDinModule[],
  outgoingCables: OutgoingCable[],
  customGroups: WireGroup[],
  energizedMap: Map<string, boolean>
): ResolvedWireGroup[] {
  const modById = new Map(modules.map((m) => [m.id, m]));
  const cabById = new Map(outgoingCables.map((c) => [c.id, c]));
  const customById = new Map(customGroups.map((g) => [g.id, g]));

  const inputMod = findInputBreaker(modules);
  const masterMod = modules.find(
    (m) => resolveDinTemplate(m.templateId)?.kind === 'load-switch' && m.id !== inputMod?.id
  );

  const backboneIds = new Set<string>();
  for (const m of modules) {
    const k = resolveDinTemplate(m.templateId)?.kind;
    if (
      m.id === inputMod?.id ||
      m.id === masterMod?.id ||
      k === 'ats' ||
      k === 'ats-controller' ||
      k === 'transfer-switch' ||
      k === 'voltage-relay' ||
      k === 'cross-module' ||
      k === 'meter'
    ) {
      backboneIds.add(m.id);
    }
  }

  const buckets = new Map<string, ResolvedWireGroup>();

  const ensureBucket = (spec: Omit<ResolvedWireGroup, 'wires'>): ResolvedWireGroup => {
    const existing = buckets.get(spec.id);
    if (existing) return existing;
    const created: ResolvedWireGroup = { ...spec, wires: [] };
    buckets.set(spec.id, created);
    return created;
  };

  // Pre-seed all user custom groups so empty newly-created groups remain visible for drag/assign
  for (const cg of customGroups) {
    ensureBucket({
      id: cg.id,
      name: cg.name,
      color: cg.color,
      isCustom: true,
      isEnergized: true,
      subtitle: 'Пользовательская группа',
    });
  }

  const resolveLinkedModule = (moduleId: string): PlacedDinModule | undefined => {
    if (isOutgoingCableRef(moduleId)) {
      const cab = cabById.get(getOutgoingCableId(moduleId));
      return cab?.linkedModuleId ? modById.get(cab.linkedModuleId) : undefined;
    }
    return modById.get(moduleId);
  };

  for (const w of wires) {
    // 1. Custom user group takes precedence
    if (w.groupId && customById.has(w.groupId)) {
      buckets.get(w.groupId)!.wires.push(w);
      continue;
    }

    const fromMod = resolveLinkedModule(w.from.moduleId);
    const toMod = resolveLinkedModule(w.to.moduleId);
    const fromIsFeed = w.from.moduleId === IN_FEED_ID || w.from.moduleId === IN_RESERVE_FEED_ID;
    const toIsFeed = w.to.moduleId === IN_FEED_ID || w.to.moduleId === IN_RESERVE_FEED_ID;
    const fromIsBus = w.from.moduleId === BUS_N_ID || w.from.moduleId === BUS_PE_ID;
    const toIsBus = w.to.moduleId === BUS_N_ID || w.to.moduleId === BUS_PE_ID;

    // Helper: pick the "leaf" (more specific downstream) module of the wire
    const leafMod =
      toMod && !backboneIds.has(toMod.id)
        ? toMod
        : fromMod && !backboneIds.has(fromMod.id)
          ? fromMod
          : toMod ?? fromMod;

    // 2. Non-disconnectable lines (bypass Master Switch)
    if (leafMod?.isNonDisconnectable) {
      const ctrlId = leafMod.id;
      const g = ensureBucket({
        id: 'auto-nondisc',
        name: 'Неотключаемые линии',
        color: '#f59e0b',
        isCustom: false,
        controlModuleId: inputMod?.id ?? ctrlId,
        isControlOn: inputMod ? inputMod.isOn : leafMod.isOn,
        isEnergized: energizedMap.get(leafMod.id) ?? true,
        subtitle: 'Мимо Мастер-выключателя',
      });
      g.wires.push(w);
      continue;
    }

    // 3. RCD trip group (either RCD itself on output or any MCB belonging to rcdGroupId)
    const rcdId =
      leafMod?.rcdGroupId ??
      (leafMod && resolveDinTemplate(leafMod.templateId)?.kind === 'rcd' ? leafMod.id : undefined);
    if (rcdId && modById.has(rcdId)) {
      const rcd = modById.get(rcdId)!;
      const g = ensureBucket({
        id: `auto-rcd-${rcd.id}`,
        name: `Группа ${rcd.label}`,
        color: '#0284c7',
        isCustom: false,
        controlModuleId: rcd.id,
        isControlOn: rcd.isOn,
        isEnergized: energizedMap.get(rcd.id) ?? rcd.isOn,
        subtitle: rcd.neutralBusId ? `Шина ${rcd.neutralBusId} · УЗО` : 'Отключается УЗО',
      });
      g.wires.push(w);
      continue;
    }

    // 4. Individual RCBO (АВДТ) independent trip branch
    if (leafMod && resolveDinTemplate(leafMod.templateId)?.kind === 'rcbo') {
      const g = ensureBucket({
        id: `auto-rcbo-${leafMod.id}`,
        name: `АВДТ · ${leafMod.label}`,
        color: '#0d9488',
        isCustom: false,
        controlModuleId: leafMod.id,
        isControlOn: leafMod.isOn,
        isEnergized: energizedMap.get(leafMod.id) ?? leafMod.isOn,
        subtitle: 'Независимый дифавтомат',
      });
      g.wires.push(w);
      continue;
    }

    // 5. Main Input & Backbone (Input Breaker / ATS / RKN / Cross / Master Switch)
    if (
      fromIsFeed ||
      toIsFeed ||
      (fromMod && backboneIds.has(fromMod.id) && (!toMod || backboneIds.has(toMod.id) || toIsBus)) ||
      (toMod && backboneIds.has(toMod.id) && (!fromMod || backboneIds.has(fromMod.id) || fromIsBus))
    ) {
      const g = ensureBucket({
        id: 'auto-backbone',
        name: 'Ввод и магистраль щита',
        color: '#dc2626',
        isCustom: false,
        controlModuleId: inputMod?.id,
        isControlOn: inputMod ? inputMod.isOn : true,
        isEnergized: inputMod ? (energizedMap.get(inputMod.id) ?? inputMod.isOn) : true,
        subtitle: 'Ввод → АВР / РКН / Мастер',
      });
      g.wires.push(w);
      continue;
    }

    // 6. Direct lines under Master Switch (MCBs without RCD)
    if (leafMod && resolveDinTemplate(leafMod.templateId)?.kind === 'mcb') {
      const ctrl = masterMod ?? inputMod;
      const g = ensureBucket({
        id: 'auto-direct',
        name: masterMod ? `Отключаемые (${masterMod.label})` : 'Прямые линии (без УЗО)',
        color: '#6366f1',
        isCustom: false,
        controlModuleId: ctrl?.id,
        isControlOn: ctrl ? ctrl.isOn : true,
        isEnergized: ctrl ? (energizedMap.get(ctrl.id) ?? ctrl.isOn) : true,
        subtitle: masterMod ? 'Отключается Мастер-выкл.' : 'Прямое питание от ввода',
      });
      g.wires.push(w);
      continue;
    }

    // 7. Common N / PE Busbars & Auxiliary
    const g = ensureBucket({
      id: 'auto-bus',
      name: 'Шины N / PE и прочее',
      color: '#64748b',
      isCustom: false,
      isEnergized: inputMod ? (energizedMap.get(inputMod.id) ?? inputMod.isOn) : true,
      subtitle: 'Нулевые и защитные проводники',
    });
    g.wires.push(w);
  }

  // Deterministic clean order: Backbone -> Non-disc -> RCDs -> RCBOs -> Direct -> Bus -> Custom groups
  const orderWeight = (g: ResolvedWireGroup): number => {
    if (g.isCustom) return 10;
    if (g.id === 'auto-backbone') return 1;
    if (g.id === 'auto-nondisc') return 2;
    if (g.id.startsWith('auto-rcd-')) return 3;
    if (g.id.startsWith('auto-rcbo-')) return 4;
    if (g.id === 'auto-direct') return 5;
    return 6;
  };

  return Array.from(buckets.values()).sort((a, b) => orderWeight(a) - orderWeight(b));
}
