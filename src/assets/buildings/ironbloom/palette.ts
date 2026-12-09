/**
 * Ironbloom Syndicate — Authoritative Material Palette & Bespoke Foundry Helpers.
 *
 * Reference Sheet: `docs/art-references/buildings/ironbloom/01_style_anchor.png`
 *
 * Tectonic DNA: Brutalist heavy union blast-foundry — battered riveted blast-plate
 * bunkers, exposed I-beam gantry bridges, open Bessemer converters, cantilevered
 * ochre foreman cabins, twin belching smokestacks, glowing slag troughs, bolted
 * hazard-striped blast doors, and heavy hydraulic pistons.
 *
 * All team-colored surfaces preserve `M.faction1` / `M.faction2` (factionMask 1/2)
 * so 6-player team colors and colorblind modes tint Ironbloom structures cleanly.
 */

import { BLINK_MODE, type MeshBuilder } from '../../../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef, MaterialMap, ModelPart } from '../../models.js';
import { hexToRgb } from '../../palette.js';
import {
  NATIVE_TILE_SIZE,
  addBaseApron,
  addHazardStripes,
  addUpgradeScaffold,
  type BuildingBuilderContext,
  type CardinalFacing,
} from '../primitives.js';

export interface IronbloomPalette {
  /** Primary ferro-slate concrete pad outer apron (#505964) */
  padOuter: MaterialDef;
  /** Light concrete inner deck (#616c78) */
  padInner: MaterialDef;
  /** Asphalt haul-lane / blast-trench apron (#343c47) */
  asphalt: MaterialDef;
  /** Gunmetal primary bunker armor (#465362) */
  gunmetal: MaterialDef;
  /** Deep forged steel girders & framing (#2a333f) */
  deepSteel: MaterialDef;
  /** Heavy dark iron blast-plates & doors (#333842) */
  darkIron: MaterialDef;
  /** Soot-blackened stack crowns & recessed machinery (#1f242c) */
  sootIron: MaterialDef;
  /** Ink-dark deep recesses & shadow vents (#111318) */
  recess: MaterialDef;
  /** Weathered chalk ceramic / cryogenic propellant tanks (#e4dcc8) */
  chalk: MaterialDef;
  /** Warm oxidized rust accents & slag grates (#a84f34) */
  rust: MaterialDef;
  /** Industrial copper coils & transformer windings (#c86d42) */
  copper: MaterialDef;
  /** Union vermilion primary team paint (factionMask 1.0) */
  vermilion: MaterialDef;
  /** Matte union vermilion hull panels (factionMask 1.0) */
  vermilionMatte: MaterialDef;
  /** Hazard ochre secondary team paint (factionMask 2.0) */
  ochre: MaterialDef;
  /** Matte hazard ochre cabins & stripes (factionMask 2.0) */
  ochreMatte: MaterialDef;
  /** Primary molten furnace emissive (#ff7a52) */
  furnaceGlow: MaterialDef;
  /** Intense molten slag / crucible core emissive (#ff801f) */
  slagCore: MaterialDef;
  /** Hot amber inspection slits & foundry lamps (#ffae42) */
  amberLamp: MaterialDef;
  /** Blinking aviation / crane warning beacon (40 cpm) */
  beaconStrobe: MaterialDef;
  /** Sequential rollout / bay door warning strobe */
  rolloutStrobe: MaterialDef;
  /** Pulsing pipeline / furnace pressure indicator */
  pipePulse: MaterialDef;
  /** Electric arc-welder / plasma spark glow (#70ecff) */
  arcSpark: MaterialDef;
  /** Vitrix crystal cargo / vat fluid glow (#3ce86e) */
  vitrixVat: MaterialDef;
  /** Deep viridian Vitrix core (#0f8c54) */
  vitrixDeep: MaterialDef;
  /** Voltaic cyan energy field / radar / aegis projector glow (#2cf6ff) */
  fieldCyan: MaterialDef;
  /** Deep cyan field containment ring (#0c7da6) */
  fieldDeep: MaterialDef;
  /** Molten raw alloy / hot ingot glow (#ff9436) */
  hotIngot: MaterialDef;
}

export function createIronbloomPalette(M: MaterialMap): IronbloomPalette {
  return {
    padOuter: { color: hexToRgb('#505964'), specHatch: 0.08, emissive: 0.0, factionMask: 0.0 },
    padInner: { color: hexToRgb('#616c78'), specHatch: 0.06, emissive: 0.0, factionMask: 0.0 },
    asphalt: M.asphalt,
    gunmetal: { color: hexToRgb('#465362'), specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
    deepSteel: { color: hexToRgb('#2a333f'), specHatch: 0.78, emissive: 0.0, factionMask: 0.0 },
    darkIron: { color: hexToRgb('#333842'), specHatch: 0.72, emissive: 0.0, factionMask: 0.0 },
    sootIron: { color: hexToRgb('#1f242c'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
    recess: M.recess,
    chalk: { color: hexToRgb('#e4dcc8'), specHatch: 0.28, emissive: 0.0, factionMask: 0.0 },
    rust: { color: hexToRgb('#a84f34'), specHatch: 0.44, emissive: 0.0, factionMask: 0.0 },
    copper: { color: hexToRgb('#c86d42'), specHatch: 0.76, emissive: 0.0, factionMask: 0.0 },
    vermilion: M.faction1,
    vermilionMatte: M.faction1Matte,
    ochre: M.faction2,
    ochreMatte: M.faction2Matte,
    furnaceGlow: { color: hexToRgb('#ff7a52'), specHatch: 0.55, emissive: 1.45, factionMask: 0.0 },
    slagCore: { color: hexToRgb('#ff801f'), specHatch: 0.6, emissive: 1.55, factionMask: 0.0 },
    amberLamp: { color: hexToRgb('#ffae42'), specHatch: 0.45, emissive: 1.28, factionMask: 0.0 },
    beaconStrobe: {
      color: hexToRgb('#ff5a36'),
      specHatch: 0.5,
      emissive: 1.45,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.BEACON_40CPM,
    },
    rolloutStrobe: {
      color: hexToRgb('#ffb830'),
      specHatch: 0.5,
      emissive: 1.42,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.SEQUENTIAL_STROBE,
    },
    pipePulse: {
      color: hexToRgb('#ff801f'),
      specHatch: 0.55,
      emissive: 1.35,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.PIPELINE_PULSE,
    },
    arcSpark: { color: hexToRgb('#70ecff'), specHatch: 0.85, emissive: 1.55, factionMask: 0.0 },
    vitrixVat: { color: hexToRgb('#3ce86e'), specHatch: 0.72, emissive: 1.05, factionMask: 0.0 },
    vitrixDeep: { color: hexToRgb('#0f8c54'), specHatch: 0.65, emissive: 0.52, factionMask: 0.0 },
    fieldCyan: { color: hexToRgb('#2cf6ff'), specHatch: 0.82, emissive: 1.42, factionMask: 0.0 },
    fieldDeep: { color: hexToRgb('#0c7da6'), specHatch: 0.7, emissive: 0.92, factionMask: 0.0 },
    hotIngot: { color: hexToRgb('#ff9436'), specHatch: 0.58, emissive: 1.18, factionMask: 0.0 },
  };
}

/**
 * Standard Ironbloom foundry plinth with recessed drainage grates and bolted corner bollards.
 * Strictly within ±(wTiles - 0.07) x ±(hTiles - 0.07) world units.
 */
export function addIronApron(mb: MeshBuilder, wTiles: number, hTiles: number, p: IronbloomPalette): number {
  const y0 = addBaseApron(mb, wTiles, hTiles, p.padOuter, p.padInner, p.darkIron, 'industrial');
  if (wTiles >= 2 && hTiles >= 2) {
    const hx = wTiles * NATIVE_TILE_SIZE * 0.5 - 0.42;
    const hz = hTiles * NATIVE_TILE_SIZE * 0.5 - 0.42;
    // Recessed corner steel ventilation grates
    mb.addBox(-hx, y0 + 0.012, hz, 0.36, 0.025, 0.26, p.recess);
    mb.addBox(hx, y0 + 0.012, -hz, 0.36, 0.025, 0.26, p.recess);
  }
  return y0;
}

/**
 * Battered external steel/vermilion structural buttress ribs along a bunker wall.
 */
export function addButtressRibs(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  span: number,
  depth: number,
  height: number,
  count: number,
  axis: 'x' | 'z',
  ribMat: MaterialDef,
  capMat: MaterialDef
): void {
  const n = Math.max(1, count);
  const step = n > 1 ? span / (n - 1) : 0;
  const start = n > 1 ? -span * 0.5 : 0;
  for (let i = 0; i < n; i++) {
    const off = start + i * step;
    const x = axis === 'x' ? cx + off : cx;
    const z = axis === 'z' ? cz + off : cz;
    const w = axis === 'x' ? 0.18 : depth;
    const d = axis === 'z' ? 0.18 : depth;
    mb.addBeveledBox(x, baseY + height * 0.48, z, w, height * 0.96, d, 0.03, ribMat);
    mb.addBox(x, baseY + height * 0.98, z, w * 1.12, 0.1, d * 1.06, capMat);
  }
}

/**
 * Heavy bolted Ironbloom blast door with dark steel frame, split seam, hazard lintel, and furnace lamp.
 */
export function addBlastDoor(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  h: number,
  facing: CardinalFacing,
  p: IronbloomPalette
): void {
  const alongX = facing === '+z' || facing === '-z';
  const sign = facing === '+z' || facing === '+x' ? 1 : -1;
  const frameD = 0.22;
  const leafOff = sign * 0.09;
  const lampOff = sign * 0.14;

  if (alongX) {
    mb.addBeveledBox(cx, baseY + h * 0.5, cz, w + 0.24, h + 0.14, frameD, 0.03, p.darkIron);
    mb.addBox(cx, baseY + h * 0.47, cz + leafOff, w * 0.9, h * 0.86, 0.06, p.deepSteel);
    mb.addBox(cx, baseY + h * 0.47, cz + leafOff + sign * 0.035, 0.05, h * 0.84, 0.03, p.recess);
    addHazardStripes(mb, cx, baseY + h + 0.1, cz + lampOff * 0.8, w + 0.2, 0.1, 0.08, 6, 'x', p.ochre, p.recess);
    mb.addBox(cx, baseY + h + 0.22, cz + lampOff, w * 0.42, 0.07, 0.06, p.furnaceGlow);
  } else {
    mb.addBeveledBox(cx, baseY + h * 0.5, cz, frameD, h + 0.14, w + 0.24, 0.03, p.darkIron);
    mb.addBox(cx + leafOff, baseY + h * 0.47, cz, 0.06, h * 0.86, w * 0.9, p.deepSteel);
    mb.addBox(cx + leafOff + sign * 0.035, baseY + h * 0.47, cz, 0.03, h * 0.84, 0.05, p.recess);
    addHazardStripes(mb, cx + lampOff * 0.8, baseY + h + 0.1, cz, w + 0.2, 0.1, 0.08, 6, 'z', p.ochre, p.recess);
    mb.addBox(cx + lampOff, baseY + h + 0.22, cz, 0.06, 0.07, w * 0.42, p.furnaceGlow);
  }
}

/**
 * Glowing molten slag discharge chute pouring into a recessed floor grate.
 */
export function addSlagTrough(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  len: number,
  w: number,
  facing: CardinalFacing,
  p: IronbloomPalette
): void {
  const alongZ = facing === '+z' || facing === '-z';
  const sign = facing === '+z' || facing === '+x' ? 1 : -1;
  if (alongZ) {
    mb.addBox(cx, baseY + 0.04, cz, w + 0.22, 0.08, len, p.darkIron);
    mb.addBox(cx, baseY + 0.09, cz, w, 0.04, len * 0.9, p.slagCore);
    // Arch furnace mouth pouring down into trough
    mb.addBeveledBox(cx, baseY + 0.42, cz - sign * (len * 0.44), w + 0.28, 0.72, 0.24, 0.03, p.deepSteel);
    mb.addBox(cx, baseY + 0.36, cz - sign * (len * 0.36), w * 0.82, 0.56, 0.14, p.furnaceGlow);
  } else {
    mb.addBox(cx, baseY + 0.04, cz, len, 0.08, w + 0.22, p.darkIron);
    mb.addBox(cx, baseY + 0.09, cz, len * 0.9, 0.04, w, p.slagCore);
    mb.addBeveledBox(cx - sign * (len * 0.44), baseY + 0.42, cz, 0.24, 0.72, w + 0.28, 0.03, p.deepSteel);
    mb.addBox(cx - sign * (len * 0.36), baseY + 0.36, cz, 0.14, 0.56, w * 0.82, p.furnaceGlow);
  }
}

/**
 * Signature Ironbloom cantilevered ochre-yellow foreman control cabin with recessed amber glass.
 */
export function addForemanCabin(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  p: IronbloomPalette
): void {
  // Support struts under cabin
  mb.addBox(cx, cy - h * 0.48, cz, w * 0.74, 0.12, d * 0.74, p.deepSteel);
  // Main ochre armored shell
  mb.addBeveledBox(cx, cy, cz, w, h, d, 0.04, p.ochre);
  // Roof overhang cap
  mb.addBox(cx, cy + h * 0.54, cz, w + 0.12, 0.09, d + 0.12, p.darkIron);
  // Wraparound glowing amber observation glass
  mb.addBox(cx, cy + h * 0.08, cz, w + 0.04, h * 0.36, d * 0.76, p.recess);
  mb.addBox(cx, cy + h * 0.08, cz, w * 0.76, h * 0.36, d + 0.04, p.recess);
  mb.addBox(cx, cy + h * 0.08, cz, w + 0.06, h * 0.24, d * 0.64, p.amberLamp);
  mb.addBox(cx, cy + h * 0.08, cz, w * 0.64, h * 0.24, d + 0.06, p.amberLamp);
}

/**
 * Octagonal bolted Ironbloom foundry vat/pressure tank with vermilion collar rings and glowing viewport.
 */
export function addFoundryVat(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  r: number,
  h: number,
  p: IronbloomPalette,
  glowMat: MaterialDef = p.furnaceGlow
): void {
  mb.addPrism(cx, baseY + 0.12, cz, 8, r * 1.06, r * 1.12, 0.24, p.darkIron);
  mb.addPrism(cx, baseY + h * 0.5, cz, 8, r, r, h * 0.82, p.gunmetal);
  // Vermilion upper and lower reinforcement bands
  mb.addPrism(cx, baseY + h * 0.24, cz, 8, r * 1.05, r * 1.05, 0.14, p.vermilion);
  mb.addPrism(cx, baseY + h * 0.78, cz, 8, r * 1.05, r * 1.05, 0.14, p.vermilion);
  // Tapered domed bolted cap
  mb.addPrism(cx, baseY + h * 0.94, cz, 8, r * 0.66, r * 0.98, h * 0.18, p.deepSteel);
  mb.addCylinder(cx, baseY + h + 0.08, cz, r * 0.32, r * 0.36, 0.12, 8, p.darkIron);
  // Vertical glowing level/furnace viewport on +Z and +X faces
  mb.addBox(cx, baseY + h * 0.52, cz + r * 0.92, r * 0.28, h * 0.36, 0.1, glowMat);
  mb.addBox(cx + r * 0.92, baseY + h * 0.52, cz, 0.1, h * 0.36, r * 0.28, glowMat);
}

/**
 * Tilted open-mouth Bessemer converter crucible pouring a glowing molten alloy stream downward.
 */
export function addBessemerCrucible(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  pourDrop: number,
  p: IronbloomPalette
): void {
  // Trunnion A-frame cradle piers
  for (const sx of [-1, 1]) {
    mb.addBox(cx + sx * (r * 1.25), cy - r * 0.42, cz, 0.16, r * 1.15, 0.24, p.deepSteel);
  }
  // Tilted drum body
  mb.addCylinder(cx, cy, cz, r * 0.78, r * 1.02, r * 1.9, 10, { ...p.gunmetal, rot: [0.68, 0, 0] });
  mb.addCylinder(cx, cy + 0.06, cz + r * 0.12, r * 1.08, r * 1.08, 0.16, 10, {
    ...p.vermilion,
    rot: [0.68, 0, 0],
  });
  // Glowing molten mouth + falling slag stream
  mb.addCylinder(cx, cy + r * 0.54, cz + r * 0.58, r * 0.6, r * 0.6, 0.12, 8, {
    ...p.slagCore,
    rot: [0.68, 0, 0],
  });
  mb.addCylinder(cx, cy + r * 0.42 - pourDrop * 0.5, cz + r * 0.82, 0.09, 0.14, pourDrop, 6, p.slagCore);
  mb.addBox(cx, cy + r * 0.42 - pourDrop, cz + r * 0.82, 0.42, 0.08, 0.42, p.furnaceGlow);
}

/**
 * Crisp perimeter industrial safety handrail around a flat roof deck.
 */
export function addRoofCatwalk(
  mb: MeshBuilder,
  cx: number,
  y: number,
  cz: number,
  w: number,
  d: number,
  p: IronbloomPalette
): void {
  const hx = w * 0.5;
  const hz = d * 0.5;
  const rh = 0.24;
  mb.addBox(cx, y + rh, cz + hz, w, 0.04, 0.04, p.ochre);
  mb.addBox(cx, y + rh, cz - hz, w, 0.04, 0.04, p.ochre);
  mb.addBox(cx + hx, y + rh, cz, 0.04, 0.04, d, p.ochre);
  mb.addBox(cx - hx, y + rh, cz, 0.04, 0.04, d, p.ochre);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(cx + sx * hx, y + rh * 0.5, cz + sz * hz, 0.05, rh, 0.05, p.deepSteel);
    }
  }
}

/**
 * Builds an Ironbloom `upgradeRig` part anchored at `[0, 0, 0]` so `sy` scaling smoothly lifts it.
 */
export function makeIronUpgradeRig(
  ctx: BuildingBuilderContext,
  wTiles: number,
  hTiles: number,
  y0: number,
  height: number,
  p: IronbloomPalette
): ModelPart<CpuMesh> {
  const rig = new ctx.MeshBuilder();
  addUpgradeScaffold(rig, wTiles - 0.04, hTiles - 0.04, y0, height, p.ochre, p.furnaceGlow, 'industrial');
  return ctx.makePart(rig, [0, 0, 0]);
}
