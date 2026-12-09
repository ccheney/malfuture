/**
 * Aurelia Directorate (`aurelia`) architectural material palette & bespoke aerospace helpers.
 *
 * Authoritative style anchor: `docs/art-references/buildings/aurelia/01_style_anchor.png`.
 *
 * Tectonic DNA:
 *   Executive orbital aerospace & solar-shield campus — sculpted aerodynamic pearl-white
 *   composite shells (`#dce8f5` / `#e8eff7`), silver-pearl trim (`#cfdbe8`), deep orbital-navy
 *   recessed cores (`#1a2d4a`), brushed executive gold collars (`#f2c144` + `M.faction2`),
 *   Solaris cyan emissives (`#38e8ff`), and golden hardlight fabrication halos.
 */

import type { MeshBuilder } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { addBaseApron, addHoloRingAssembly } from '../primitives.js';

export interface AureliaPalette {
  readonly pearl: MaterialDef;
  readonly pearlBright: MaterialDef;
  readonly silverPearl: MaterialDef;
  readonly plazaTile: MaterialDef;
  readonly navy: MaterialDef;
  readonly navyDeep: MaterialDef;
  readonly navySlate: MaterialDef;
  readonly gold: MaterialDef;
  readonly goldDeep: MaterialDef;
  readonly factionPanel: MaterialDef;
  readonly factionPanelMatte: MaterialDef;
  readonly factionGold: MaterialDef;
  readonly factionGoldMatte: MaterialDef;
  readonly solarisGlow: MaterialDef;
  readonly solarisSoft: MaterialDef;
  readonly hardlightGold: MaterialDef;
  readonly vitrixGlow: MaterialDef;
  readonly bullionGlow: MaterialDef;
  readonly strobeWarn: MaterialDef;
  readonly recess: MaterialDef;
}

export function createAureliaPalette(M: MaterialMap): AureliaPalette {
  return {
    pearl: { color: hexToRgb('#dce8f5'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
    pearlBright: { color: hexToRgb('#e8eff7'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    silverPearl: { color: hexToRgb('#cfdbe8'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    plazaTile: { color: hexToRgb('#bccde0'), specHatch: 0.34, emissive: 0.0, factionMask: 0.0 },
    navy: { color: hexToRgb('#1a2d4a'), specHatch: 0.76, emissive: 0.0, factionMask: 0.0 },
    navyDeep: { color: hexToRgb('#111f35'), specHatch: 0.72, emissive: 0.0, factionMask: 0.0 },
    navySlate: { color: hexToRgb('#2a4266'), specHatch: 0.66, emissive: 0.0, factionMask: 0.0 },
    gold: { color: hexToRgb('#f2c144'), specHatch: 0.86, emissive: 0.12, factionMask: 0.0 },
    goldDeep: { color: hexToRgb('#c4952a'), specHatch: 0.78, emissive: 0.04, factionMask: 0.0 },
    factionPanel: M.faction1,
    factionPanelMatte: M.faction1Matte,
    factionGold: M.faction2,
    factionGoldMatte: M.faction2Matte,
    solarisGlow: { color: hexToRgb('#38e8ff'), specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
    solarisSoft: { color: hexToRgb('#22b8d8'), specHatch: 0.72, emissive: 0.92, factionMask: 0.0 },
    hardlightGold: { color: hexToRgb('#ffe066'), specHatch: 0.7, emissive: 1.32, factionMask: 0.0 },
    vitrixGlow: M.greenGlow,
    bullionGlow: M.amberGlow,
    strobeWarn: { color: hexToRgb('#ffcf4d'), specHatch: 0.55, emissive: 1.35, factionMask: 0.0, blinkMode: 2 },
    recess: M.recess,
  };
}

/**
 * Standard manicured Aurelia orbital hover-pad plaza strictly inside `±(wTiles - 0.07)` x `±(hTiles - 0.07)`.
 */
export function addAureliaPad(mb: MeshBuilder, wTiles: number, hTiles: number, P: AureliaPalette): number {
  return addBaseApron(mb, wTiles, hTiles, P.navy, P.plazaTile, P.factionGold, 'orbital');
}

/**
 * Elevated hexagonal executive satellite landing / emitter pad (seen on `01_style_anchor.png` & `07_orbital_tech_wonder.png`).
 */
export function addAureliaHexPad(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  radius: number,
  height: number,
  P: AureliaPalette,
  glowCenter = false
): void {
  mb.addPrism(cx, y0 + height * 0.4, cz, 6, radius * 0.78, radius * 0.92, height * 0.8, P.navy);
  mb.addPrism(cx, y0 + height * 0.88, cz, 6, radius, radius * 0.96, height * 0.24, P.pearlBright);
  mb.addPrism(cx, y0 + height + 0.02, cz, 6, radius * 0.82, radius * 0.84, 0.04, P.factionGold);
  if (glowCenter) {
    mb.addPrism(cx, y0 + height + 0.05, cz, 6, radius * 0.56, radius * 0.58, 0.03, P.solarisGlow);
  } else {
    mb.addPrism(cx, y0 + height + 0.05, cz, 6, radius * 0.66, radius * 0.68, 0.03, P.silverPearl);
  }
}

/**
 * Sculpted stepped pearl-white & gold vertical buttress rib used on Citadel, Spire, Refinery, and Obelisk corners.
 */
export function addAureliaButtress(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  angleY: number,
  height: number,
  depth: number,
  width: number,
  P: AureliaPalette,
  withGlow = true
): void {
  const ca = Math.cos(angleY);
  const sa = Math.sin(angleY);
  // Lower foot & upper tapered gold fin oriented outward along (ca, sa)
  mb.addBeveledBox(
    cx + ca * depth * 0.35,
    y0 + height * 0.22,
    cz + sa * depth * 0.35,
    depth * 0.78,
    height * 0.44,
    width * 1.15,
    0.04,
    {
      ...P.pearl,
      rot: [0, -angleY, 0],
    }
  );
  mb.addBeveledBox(
    cx + ca * depth * 0.16,
    y0 + height * 0.58,
    cz + sa * depth * 0.16,
    depth * 0.46,
    height * 0.78,
    width * 0.78,
    0.03,
    {
      ...P.factionGold,
      rot: [0, -angleY, 0],
    }
  );
  if (withGlow) {
    mb.addBox(cx + ca * depth * 0.46, y0 + height * 0.46, cz + sa * depth * 0.46, 0.07, height * 0.56, width * 0.36, {
      ...P.solarisGlow,
      rot: [0, -angleY, 0],
    });
  }
}

/**
 * Executive stepped staircase ascending from `y0` to `y0 + h` along a cardinal direction.
 */
export function addAureliaSteps(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  steps: number,
  axis: 'x' | 'z',
  dir: 1 | -1,
  P: AureliaPalette
): void {
  const count = Math.max(2, steps);
  for (let i = 0; i < count; i++) {
    const frac = (i + 1) / count;
    const stepH = h * frac;
    const stepSpan = (d / count) * (count - i);
    const offset = -dir * (d - stepSpan) * 0.5;
    if (axis === 'z') {
      mb.addBox(cx, y0 + stepH * 0.5, cz + offset, w, stepH, stepSpan, i % 2 === 0 ? P.silverPearl : P.pearl);
    } else {
      mb.addBox(cx + offset, y0 + stepH * 0.5, cz, stepSpan, stepH, w, i % 2 === 0 ? P.silverPearl : P.pearl);
    }
  }
  // Flanking gold stair balustrades
  const railOff = w * 0.5 + 0.06;
  if (axis === 'z') {
    for (const s of [-1, 1]) {
      mb.addBox(cx + s * railOff, y0 + h * 0.42, cz, 0.1, h * 0.72, d * 0.96, P.factionGold);
    }
  } else {
    for (const s of [-1, 1]) {
      mb.addBox(cx, y0 + h * 0.42, cz + s * railOff, d * 0.96, h * 0.72, 0.1, P.factionGold);
    }
  }
}

/**
 * Hovering golden executive segmented hardlight ring with glowing cyan inlay nodes.
 */
export function addAureliaHardlightHalo(
  mb: MeshBuilder,
  radius: number,
  segs: number,
  thick: number,
  height: number,
  yOff: number,
  P: AureliaPalette,
  withSpokes = false
): void {
  addHoloRingAssembly(mb, radius, segs, thick, height, P.factionGold, yOff);
  addHoloRingAssembly(mb, radius - thick * 0.45, segs, thick * 0.35, height * 0.55, P.solarisGlow, yOff);
  const nodeCount = 4;
  for (let i = 0; i < nodeCount; i++) {
    const a = (i / nodeCount) * Math.PI * 2;
    const nx = Math.cos(a) * radius;
    const nz = Math.sin(a) * radius;
    mb.addBeveledBox(nx, yOff, nz, thick * 1.45, height * 1.25, thick * 1.45, 0.02, {
      ...P.pearlBright,
      rot: [0, -a, 0],
    });
    if (withSpokes) {
      mb.addPipe(
        [
          [nx * 0.92, yOff, nz * 0.92],
          [0, yOff - height * 0.4, 0],
        ],
        thick * 0.24,
        5,
        P.solarisGlow
      );
    }
  }
}

/**
 * Dual-axis interlocking gold armillary ring set (used on `tech`, `radar`, `emptower`, `aegis_dome`).
 */
export function addAureliaArmillaryRing(
  mb: MeshBuilder,
  radius: number,
  segs: number,
  thick: number,
  tiltX: number,
  tiltZ: number,
  P: AureliaPalette
): void {
  const n = Math.max(8, segs);
  const chord = 2 * radius * Math.sin(Math.PI / n) * 1.05;
  const cxT = Math.cos(tiltX);
  const sxT = Math.sin(tiltX);
  const czT = Math.cos(tiltZ);
  const szT = Math.sin(tiltZ);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const lx = Math.cos(a) * radius;
    const lz = Math.sin(a) * radius;
    // Rotate around X then Z
    const y1 = -lz * sxT;
    const z1 = lz * cxT;
    const rx = lx * czT - y1 * szT;
    const ry = lx * szT + y1 * czT;
    mb.addBeveledBox(rx, ry, z1, thick, thick * 0.82, chord, 0.015, {
      ...P.factionGold,
      rot: [tiltX, -a, tiltZ],
    });
  }
}

/**
 * Faceted Solaris cyan plasma core sphere built from paired tapered prisms.
 */
export function addAureliaCoreOrb(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  P: AureliaPalette,
  mat: MaterialDef = P.solarisGlow
): void {
  mb.addPrism(cx, cy - radius * 0.42, cz, 8, radius, radius * 0.46, radius * 0.84, mat);
  mb.addPrism(cx, cy + radius * 0.42, cz, 8, radius * 0.46, radius, radius * 0.84, mat);
}

/**
 * Sleek Aurelia Directorate hover-vehicle hull (`workUnit` on `factory`).
 */
export function addAureliaHoverChassis(mb: MeshBuilder, P: AureliaPalette): void {
  // Lower magnetic hover skirt (navy + cyan underside strip)
  mb.addBeveledBox(0, 0.22, 0, 1.38, 0.24, 2.05, 0.06, P.navy);
  mb.addBox(0, 0.14, 0, 1.24, 0.08, 1.88, P.solarisGlow);
  // Sculpted pearl-white aerodynamic main hull
  mb.addBeveledBox(0, 0.46, -0.05, 1.26, 0.34, 1.82, 0.08, P.pearlBright);
  mb.addBeveledBox(0, 0.52, 0.72, 0.92, 0.22, 0.55, 0.06, P.factionPanel);
  // Twin side executive gold nacelle trims
  for (const sx of [-0.62, 0.62]) {
    mb.addBeveledBox(sx, 0.38, 0.05, 0.18, 0.2, 1.65, 0.04, P.factionGold);
  }
  // Low-profile rail turret + barrel
  mb.addPrism(0, 0.76, -0.1, 6, 0.36, 0.46, 0.26, P.pearl);
  mb.addBox(0, 0.78, 0.62, 0.16, 0.12, 1.15, P.navy);
  mb.addBox(0, 0.81, 0.66, 0.06, 0.06, 1.05, P.solarisGlow);
}
