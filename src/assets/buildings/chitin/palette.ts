/**
 * Chitin Covenant — Locked Palette Tokens & Organic Bio-Architecture Helpers.
 *
 * Authoritative Art Reference:
 *   `docs/art-references/buildings/chitin/01_style_anchor.png`
 *
 * Visual DNA:
 *   Living bio-cybernetic Vitrix organism — overlapping dark-violet faceted carapace plates,
 *   curved calcified bio-bone rib arches, translucent pulsing orchid-violet gestation sacs,
 *   radiating mycelial root mats, serrated chitinous mandibles & claws, bioluminescent
 *   acid-chartreuse crystal growths & digestive maws. Zero concrete slabs or rectangular steel.
 *
 * Locked Hex Tokens:
 *   Deep carapace     #2b1c3b
 *   Chitin plate      #4a3063
 *   Bio-bone          #8f8099
 *   Orchid violet     #c842ff (M.faction1 for team-tinted carapace crests)
 *   Acid chartreuse   #9eff38 (M.faction2 for team-tinted bio-veins)
 *   Luminous membrane #e07bff
 */

import { MeshBuilder, BLINK_MODE } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { RGB } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { addBaseApron, addBioSac, addRibbedArch, addUpgradeScaffold } from '../primitives.js';

export interface ChitinCrystalColors {
  readonly coreColor: RGB;
  readonly midColor: RGB;
  readonly deepColor: RGB;
}

export const CHITIN_ACID_CRYSTALS: ChitinCrystalColors = {
  coreColor: hexToRgb('#c8ff78'),
  midColor: hexToRgb('#9eff38'),
  deepColor: hexToRgb('#3d7a16'),
};

export const CHITIN_ORCHID_CRYSTALS: ChitinCrystalColors = {
  coreColor: hexToRgb('#f0b2ff'),
  midColor: hexToRgb('#c842ff'),
  deepColor: hexToRgb('#4a1c78'),
};

export const CHITIN_DUAL_CRYSTALS: ChitinCrystalColors = {
  coreColor: hexToRgb('#baff66'),
  midColor: hexToRgb('#c842ff'),
  deepColor: hexToRgb('#3a155c'),
};

export interface ChitinPalette {
  readonly carapaceDeep: MaterialDef;
  readonly carapace: MaterialDef;
  readonly chitinPlate: MaterialDef;
  readonly chitinRidge: MaterialDef;
  readonly myceliumMat: MaterialDef;
  readonly myceliumVein: MaterialDef;
  readonly bioBone: MaterialDef;
  readonly bioBoneLight: MaterialDef;
  readonly bioBoneDark: MaterialDef;
  readonly membrane: MaterialDef;
  readonly membraneGlow: MaterialDef;
  readonly membranePulse: MaterialDef;
  readonly orchidGlow: MaterialDef;
  readonly orchidPulse: MaterialDef;
  readonly acidGlow: MaterialDef;
  readonly acidCore: MaterialDef;
  readonly acidPool: MaterialDef;
  readonly acidPulse: MaterialDef;
  readonly mawRecess: MaterialDef;
  readonly alloyCalc: MaterialDef;
  readonly faction1: MaterialDef;
  readonly faction2: MaterialDef;
  readonly faction1Matte: MaterialDef;
  readonly faction2Matte: MaterialDef;
}

export function createChitinPalette(M: MaterialMap): ChitinPalette {
  return {
    carapaceDeep: { color: hexToRgb('#1c1129'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    carapace: { color: hexToRgb('#2b1c3b'), specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
    chitinPlate: { color: hexToRgb('#4a3063'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    chitinRidge: { color: hexToRgb('#644284'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    myceliumMat: { color: hexToRgb('#332046'), specHatch: 0.25, emissive: 0.0, factionMask: 0.0 },
    myceliumVein: { color: hexToRgb('#5c387e'), specHatch: 0.35, emissive: 0.14, factionMask: 0.0 },
    bioBone: { color: hexToRgb('#8f8099'), specHatch: 0.32, emissive: 0.0, factionMask: 0.0 },
    bioBoneLight: { color: hexToRgb('#b6a8c0'), specHatch: 0.36, emissive: 0.0, factionMask: 0.0 },
    bioBoneDark: { color: hexToRgb('#6b5d75'), specHatch: 0.28, emissive: 0.0, factionMask: 0.0 },
    membrane: { color: hexToRgb('#b04ce8'), specHatch: 0.42, emissive: 0.55, factionMask: 0.0 },
    membraneGlow: { color: hexToRgb('#e07bff'), specHatch: 0.55, emissive: 1.28, factionMask: 0.0 },
    membranePulse: {
      color: hexToRgb('#e07bff'),
      specHatch: 0.55,
      emissive: 1.35,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.PIPELINE_PULSE,
    },
    orchidGlow: { color: hexToRgb('#c842ff'), specHatch: 0.72, emissive: 1.4, factionMask: 0.0 },
    orchidPulse: {
      color: hexToRgb('#c842ff'),
      specHatch: 0.72,
      emissive: 1.48,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.BEACON_40CPM,
    },
    acidGlow: { color: hexToRgb('#9eff38'), specHatch: 0.68, emissive: 1.36, factionMask: 0.0 },
    acidCore: { color: hexToRgb('#c8ff78'), specHatch: 0.75, emissive: 1.62, factionMask: 0.0 },
    acidPool: { color: hexToRgb('#59a624'), specHatch: 0.48, emissive: 0.78, factionMask: 0.0 },
    acidPulse: {
      color: hexToRgb('#9eff38'),
      specHatch: 0.7,
      emissive: 1.45,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.VALVE_INDICATOR,
    },
    mawRecess: { color: hexToRgb('#130a1c'), specHatch: 0.15, emissive: 0.0, factionMask: 0.0 },
    alloyCalc: { color: hexToRgb('#a498b4'), specHatch: 0.72, emissive: 0.08, factionMask: 0.0 },
    faction1: M.faction1,
    faction2: M.faction2,
    faction1Matte: M.faction1Matte,
    faction2Matte: M.faction2Matte,
  };
}

/**
 * Full-footprint Chitin organic mycelial root mat grounded via `addBaseApron(..., 'organic')`
 * strictly within `±(wTiles - 0.07)` x `±(hTiles - 0.07)`.
 */
export function addChitinPad(
  mb: MeshBuilder,
  wTiles: number,
  hTiles: number,
  pal: ChitinPalette,
  withCornerCrystals = false,
  crystalSeed = 101
): number {
  const y0 = addBaseApron(mb, wTiles, hTiles, pal.carapaceDeep, pal.myceliumMat, pal.bioBoneDark, 'organic');
  const hx = wTiles - 0.12;
  const hz = hTiles - 0.12;
  const rad = Math.min(hx, hz);

  // Radiating pulsing bio-root tendrils gripping the earth
  const veinCount = wTiles >= 4 || hTiles >= 4 ? 8 : wTiles >= 2 || hTiles >= 2 ? 6 : 4;
  for (let i = 0; i < veinCount; i++) {
    const a = (i / veinCount) * Math.PI * 2 + Math.PI / veinCount;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const vx = ca * hx * 0.76;
    const vz = sa * hz * 0.76;
    const len = Math.min(0.68, rad * 0.34);
    mb.addBox(vx, y0 + 0.025, vz, 0.09, 0.04, len, {
      ...(i % 2 === 0 ? pal.orchidGlow : pal.acidGlow),
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  // Optional flanking bioluminescent acid-chartreuse crystal sprouts (signature Chitin silhouette detail)
  if (withCornerCrystals && wTiles >= 2 && hTiles >= 2) {
    const cx = hx * 0.72;
    const cz = hz * 0.68;
    mb.addCrystalCluster(-cx, y0, cz, 3, 0.28, 0.62, {
      ...CHITIN_ACID_CRYSTALS,
      seed: crystalSeed,
      emissive: 1.38,
    });
    mb.addCrystalCluster(cx, y0, -cz * 0.85, 3, 0.24, 0.52, {
      ...CHITIN_ACID_CRYSTALS,
      seed: crystalSeed + 17,
      emissive: 1.32,
    });
  }
  return y0;
}

/**
 * Multi-segment curved bio-bone / carapace claw or horn curving inward (`reach < 0`) or outward (`reach > 0`).
 */
export function addCurvedClaw(
  mb: MeshBuilder,
  baseX: number,
  baseY: number,
  baseZ: number,
  yaw: number,
  height: number,
  reach: number,
  baseWidth: number,
  baseMat: MaterialDef,
  tipMat: MaterialDef,
  veinMat?: MaterialDef
): void {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const segs = 3;
  let prevX = baseX;
  let prevY = baseY;
  let prevZ = baseZ;

  for (let i = 0; i < segs; i++) {
    const t1 = (i + 1) / segs;
    const rOff = reach * (t1 * t1 * 0.72 + t1 * 0.28);
    const nx = baseX + cy * rOff;
    const ny = baseY + height * (t1 - 0.08 * t1 * t1);
    const nz = baseZ + sy * rOff;

    const dx = nx - prevX;
    const dy = ny - prevY;
    const dz = nz - prevZ;
    const segLen = Math.hypot(dx, dy, dz);
    const mx = (prevX + nx) * 0.5;
    const my = (prevY + ny) * 0.5;
    const mz = (prevZ + nz) * 0.5;
    const horiz = Math.hypot(dx, dz);
    const pitch = Math.atan2(horiz, Math.max(0.001, dy)) * (reach >= 0 ? 1 : -1);
    const w = baseWidth * (1 - i * 0.26);
    const mat = i === segs - 1 ? tipMat : baseMat;

    mb.addBox(mx, my, mz, w * 0.86, segLen * 1.08, w * 1.12, {
      ...mat,
      rot: [pitch, -yaw + Math.PI * 0.5, 0],
    });
    if (veinMat && i < segs - 1) {
      mb.addBox(mx - cy * w * 0.34, my, mz - sy * w * 0.34, w * 0.32, segLen * 0.8, w * 0.32, {
        ...veinMat,
        rot: [pitch, -yaw + Math.PI * 0.5, 0],
      });
    }
    prevX = nx;
    prevY = ny;
    prevZ = nz;
  }
}

/**
 * Overlapping segmented dark-violet dorsal carapace shell with spiny vertebrate ridge
 * (signature silhouette from `01_style_anchor.png`, `03_refinery_t1_t3.png`, `04_extractor_t1_t3.png`).
 */
export function addSegmentedCarapaceShell(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  width: number,
  length: number,
  height: number,
  segments: number,
  pal: ChitinPalette,
  accentMat: MaterialDef = pal.faction1
): void {
  const n = Math.max(3, segments);
  const stepZ = length / n;
  const startZ = cz - length * 0.5 + stepZ * 0.5;
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1);
    const archScale = 0.72 + 0.28 * Math.sin(t * Math.PI);
    const segW = width * archScale;
    const segH = height * (0.78 + 0.22 * Math.sin(t * Math.PI));
    const pz = startZ + i * stepZ;
    const plateMat = i % 2 === 0 ? pal.carapace : pal.chitinPlate;
    // Overlapping sloped carapace segment
    mb.addPrism(cx, y0 + segH * 0.5, pz, 6, segW * 0.34, segW * 0.54, segH, {
      ...plateMat,
      aspectX: 1.0,
      aspectZ: (stepZ * 1.25) / Math.max(0.1, segW * 0.54),
      rot: [-0.08, 0, 0],
    });
    // Dorsal crest spine ridge
    mb.addCone(cx, y0 + segH + 0.14, pz - 0.04, 0.11, 0.34, 4, {
      ...(i === Math.floor(n / 2) ? accentMat : pal.chitinRidge),
      rot: [-0.28, 0, 0],
    });
  }
}

/**
 * Curved calcified bio-bone ribcage arch with dorsal vertebra crest and optional glowing inner membrane vein.
 */
export function addVertebraRibArch(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  spanX: number,
  height: number,
  thick: number,
  pal: ChitinPalette,
  glowMat?: MaterialDef
): void {
  addRibbedArch(mb, cx, y0, cz, spanX, height, thick, pal.bioBone, glowMat);
  // Dorsal spinal fin atop the bone rib arch
  mb.addBox(cx, y0 + height + thick * 0.65, cz, thick * 0.75, thick * 1.25, thick * 1.15, pal.bioBoneLight);
  for (const sx of [-1, 1]) {
    mb.addCone(cx + sx * spanX * 0.48, y0 + height * 0.42, cz, thick * 0.42, thick * 1.2, 5, {
      ...pal.bioBoneDark,
      rot: [0, 0, -sx * 0.72],
    });
  }
}

/**
 * Heavy tiered insectoid carapace buttress leg gripping the ground (signature of T3/T4 Yard, Wonder, Spire).
 */
export function addCarapaceButtressLeg(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  yaw: number,
  reach: number,
  height: number,
  width: number,
  pal: ChitinPalette,
  accentMat: MaterialDef = pal.faction1
): void {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  // Upper carapace haunch sloping out
  mb.addBox(cx + cy * reach * 0.35, y0 + height * 0.68, cz + sy * reach * 0.35, width, height * 0.56, width * 1.25, {
    ...pal.chitinPlate,
    rot: [0.42, -yaw + Math.PI * 0.5, 0],
  });
  // Lower armored tibia plating
  mb.addBox(
    cx + cy * reach * 0.72,
    y0 + height * 0.3,
    cz + sy * reach * 0.72,
    width * 0.84,
    height * 0.64,
    width * 1.1,
    {
      ...pal.carapace,
      rot: [-0.24, -yaw + Math.PI * 0.5, 0],
    }
  );
  // Ground-piercing bone talon & dorsal accent stripe
  mb.addCone(cx + cy * reach * 0.94, y0 + height * 0.14, cz + sy * reach * 0.94, width * 0.34, height * 0.42, 5, {
    ...pal.bioBoneLight,
    rot: [0.35, -yaw + Math.PI * 0.5, 0],
  });
  mb.addBox(
    cx + cy * reach * 0.42,
    y0 + height * 0.84,
    cz + sy * reach * 0.42,
    width * 0.36,
    height * 0.32,
    width * 0.5,
    {
      ...accentMat,
      rot: [0.42, -yaw + Math.PI * 0.5, 0],
    }
  );
}

/**
 * Bioluminescent Vitrix digestive sphincter maw with ring of calcified bio-bone teeth.
 */
export function addDigestiveMaw(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  radius: number,
  pal: ChitinPalette,
  poolMat: MaterialDef = pal.acidGlow,
  teethCount = 7
): void {
  mb.addPrism(cx, y0 + 0.15, cz, 8, radius * 0.92, radius * 1.08, 0.3, pal.carapace);
  mb.addPrism(cx, y0 + 0.28, cz, 8, radius * 0.76, radius * 0.9, 0.1, pal.chitinPlate);
  mb.addCylinder(cx, y0 + 0.3, cz, radius * 0.66, radius * 0.66, 0.06, 8, pal.mawRecess);
  mb.addCylinder(cx, y0 + 0.33, cz, radius * 0.54, radius * 0.54, 0.05, 8, poolMat);
  for (let i = 0; i < teethCount; i++) {
    const a = (i / teethCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    mb.addCone(cx + ca * radius * 0.76, y0 + 0.46, cz + sa * radius * 0.76, radius * 0.12, radius * 0.42, 5, {
      ...pal.bioBoneLight,
      rot: [0.44, -a + Math.PI * 0.5, 0],
    });
  }
}

/**
 * Faceted orchid-over-chartreuse crystal spire cradled by 4 curved bone calyx claws
 * (signature crown on T4 Yard, T3 Extractor, Relay Pylon, Wonder).
 */
export function addCrystalCalyxCrown(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  radius: number,
  height: number,
  pal: ChitinPalette,
  topMat: MaterialDef = pal.membraneGlow,
  baseGlowMat: MaterialDef = pal.acidGlow
): void {
  // Glowing chartreuse calyx collar
  mb.addPrism(cx, y0 + height * 0.22, cz, 6, radius * 0.68, radius * 0.46, height * 0.44, {
    ...baseGlowMat,
    capTop: false,
  });
  // Faceted upper orchid crystal prism + pointed apex
  mb.addPrism(cx, y0 + height * 0.58, cz, 6, radius * 0.56, radius * 0.68, height * 0.34, {
    ...topMat,
    capTop: false,
    capBottom: false,
  });
  mb.addPrism(cx, y0 + height * 0.9, cz, 6, 0, radius * 0.56, height * 0.34, {
    ...topMat,
    capBottom: false,
  });
  // 4 curving bone calyx claws cradling the crystal
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addCurvedClaw(
      mb,
      cx + Math.cos(a) * radius * 0.92,
      y0,
      cz + Math.sin(a) * radius * 0.92,
      a,
      height * 0.85,
      -radius * 0.28,
      radius * 0.34,
      pal.carapace,
      pal.bioBoneLight
    );
  }
}

/**
 * Curved organic bio-spore vent stack (returns exact top world Y for `smokeAnchors` alignment).
 */
export function addSporeVentStack(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  height: number,
  radius: number,
  pal: ChitinPalette
): number {
  mb.addPrism(cx, y0 + height * 0.42, cz, 6, radius * 0.72, radius * 1.15, height * 0.84, pal.carapace);
  mb.addPrism(cx, y0 + height * 0.74, cz, 6, radius * 0.84, radius * 0.88, height * 0.16, pal.chitinPlate);
  mb.addPrism(cx, y0 + height * 0.9, cz, 6, radius * 0.96, radius * 0.74, height * 0.16, pal.bioBoneDark);
  mb.addCylinder(cx, y0 + height * 0.96, cz, radius * 0.62, radius * 0.62, 0.08, 6, pal.acidGlow);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    mb.addCone(
      cx + Math.cos(a) * radius * 0.84,
      y0 + height + 0.08,
      cz + Math.sin(a) * radius * 0.84,
      radius * 0.2,
      0.28,
      5,
      {
        ...pal.bioBoneLight,
        rot: [-0.32, -a + Math.PI * 0.5, 0],
      }
    );
  }
  return y0 + height + 0.08;
}

/**
 * Webbed calcified-bone peristaltic root-dock ramp for Myriapod Grazers / Carrion Scarabs.
 */
export function addPeristalticDock(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  d: number,
  facing: '+z' | '-z' | '+x' | '-x',
  pal: ChitinPalette
): void {
  const rotY = facing === '+z' ? 0 : facing === '-z' ? Math.PI : facing === '+x' ? Math.PI * 0.5 : -Math.PI * 0.5;
  const sub = new MeshBuilder();
  sub.addBox(0, 0.05, 0, w, 0.1, d, pal.bioBoneDark);
  // Peristaltic cross-ribs along ramp floor
  for (let i = -2; i <= 2; i++) {
    const rz = i * (d * 0.2);
    sub.addBox(0, 0.11, rz, w * 0.78, 0.05, 0.08, i === 2 ? pal.acidPulse : pal.bioBone);
  }
  // Flanking gripping carapace rail ridges & bone tusks
  for (const sx of [-1, 1]) {
    sub.addBox(sx * (w * 0.48), 0.24, 0, 0.18, 0.42, d * 0.94, {
      ...pal.chitinPlate,
      rot: [0, 0, sx * 0.2],
    });
    sub.addCone(sx * (w * 0.5), 0.5, d * 0.34, 0.09, 0.32, 5, {
      ...pal.bioBoneLight,
      rot: [0.35, 0, sx * 0.18],
    });
  }
  mb.merge(sub, cx, y0, cz, 0, rotY, 0);
}

/**
 * Builds an organic chitinous upgrade scaffold cocoon (`upgradeRig` role).
 */
export function buildChitinUpgradeRig(
  wTiles: number,
  hTiles: number,
  y0: number,
  height: number,
  pal: ChitinPalette
): MeshBuilder {
  const mb = new MeshBuilder();
  addUpgradeScaffold(mb, wTiles - 0.14, hTiles - 0.14, y0, height, pal.bioBone, pal.acidPulse, 'organic');
  return mb;
}

/**
 * Recognizable insectoid winged symbiont mend-drone for Repair Bay `droneSlot0..5`
 * (matches `05_factory_and_bays.png` bottom-right).
 */
export function addSymbiontDroneMesh(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  pal: ChitinPalette
): void {
  const s = scale;
  mb.addPrism(cx, cy, cz, 6, 0.17 * s, 0.21 * s, 0.28 * s, { ...pal.carapace, axis: 'z' });
  mb.addPrism(cx, cy + 0.03 * s, cz - 0.24 * s, 6, 0.09 * s, 0.17 * s, 0.26 * s, { ...pal.orchidGlow, axis: 'z' });
  mb.addBox(cx, cy + 0.02 * s, cz + 0.2 * s, 0.2 * s, 0.14 * s, 0.16 * s, pal.faction1);
  for (const sx of [-1, 1]) {
    // Glowing chartreuse gossamer insect wings
    mb.addBox(cx + sx * 0.3 * s, cy + 0.14 * s, cz - 0.02 * s, 0.42 * s, 0.035 * s, 0.22 * s, {
      ...pal.acidGlow,
      rot: [0, sx * 0.22, sx * 0.32],
    });
    mb.addCone(cx + sx * 0.08 * s, cy - 0.02 * s, cz + 0.33 * s, 0.04 * s, 0.14 * s, 4, {
      ...pal.bioBoneLight,
      axis: 'z',
    });
  }
}

/**
 * Convenience wrapper re-exporting `addBioSac` with a pulsing top membrane cap for Chitin vesicles.
 */
export function addOrchidBioSac(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  pal: ChitinPalette,
  sacMat: MaterialDef = pal.membraneGlow,
  ribMat: MaterialDef = pal.bioBone
): void {
  addBioSac(mb, cx, cy, cz, rx, ry, rz, sacMat, ribMat);
  mb.addPrism(cx, cy + ry * 0.62, cz, 7, rx * 0.18, rx * 0.44, ry * 0.22, {
    ...pal.orchidGlow,
    aspectZ: rz / Math.max(0.05, rx),
  });
}
