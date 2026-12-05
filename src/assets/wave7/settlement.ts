/**
 * Wave 7 Settlement Prop Family (#72).
 * Reference sheets: docs/references/ref_w7_settlement_{day,night}.png
 *
 * Props (8):
 *   - shantyHutA (2-story asymmetric corrugated scrap shanty with tarp roof, AC units & warm windows)
 *   - shantyHutB (tall stacked corrugated shanty with roll-up shutter, porch roof & warm windows)
 *   - marketStall (tarp-roofed roadside vendor stall with crates, counter & illuminated sign mount)
 *   - stringLightPole (utility pole with angled arm, droop wire & warm glowing bulb string)
 *   - frontierGreenhouseTunnel (hoop-house tunnel with raised crop beds & green/magenta grow strips)
 *   - waterCollector (elevated X-braced steel trestle with ribbed water drum & standpipes)
 *   - frontierBrazier (ribbed burn-barrel brazier with glowing ember bed)
 *   - shrineGate (passable neon-trimmed Torii shrine gate with cyan plinths & amber/cyan lintels)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

// Small pieces (a pole, a brazier) are walked past, not around (#75): they block no tile.
export const SETTLEMENT_PASSABLE_PROP_TYPES: readonly string[] = ['shrineGate', 'stringLightPole', 'frontierBrazier'];

export const SETTLEMENT_NON_SHADOW_PROP_TYPES: readonly string[] = ['stringLightPole', 'frontierBrazier'];

export const SETTLEMENT_NON_BUILDING_PROP_TYPES: readonly string[] = [
  'shantyHutA',
  'shantyHutB',
  'marketStall',
  'stringLightPole',
  'frontierGreenhouseTunnel',
  'waterCollector',
  'frontierBrazier',
  'shrineGate',
];

export const SETTLEMENT_COLORED_PROP_TYPES: readonly string[] = [];

export const SETTLEMENT_PROP_STATS: Record<string, Wave7CityPropStat> = {
  shantyHutA: {
    hp: 150,
    radius: 1.55,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    nonBuilding: true,
  },
  shantyHutB: {
    hp: 155,
    radius: 1.5,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    nonBuilding: true,
  },
  marketStall: {
    hp: 115,
    radius: 1.35,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    nonBuilding: true,
  },
  stringLightPole: {
    hp: 80,
    radius: 0.75,
    footprint: 1,
    explosive: false,
    passable: true,
    kind: 'civic',
    nonBuilding: true,
  },
  frontierGreenhouseTunnel: {
    hp: 140,
    radius: 1.65,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    nonBuilding: true,
  },
  waterCollector: {
    hp: 165,
    radius: 1.15,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  frontierBrazier: {
    hp: 75,
    radius: 0.65,
    footprint: 1,
    explosive: false,
    passable: true,
    kind: 'civic',
    nonBuilding: true,
  },
  shrineGate: {
    hp: 190,
    radius: 1.55,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
};

export const SETTLEMENT_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  shantyHutA: { r: 0.96, g: 0.77, b: 0.22, rad: 9.5, y: 1.4, intensity: 0.75 },
  shantyHutB: { r: 0.96, g: 0.77, b: 0.22, rad: 9.5, y: 1.5, intensity: 0.75 },
  marketStall: { r: 0.96, g: 0.77, b: 0.22, rad: 9.5, y: 1.8, intensity: 0.82 },
  stringLightPole: { r: 0.96, g: 0.77, b: 0.22, rad: 10.5, y: 2.3, intensity: 0.78 },
  frontierGreenhouseTunnel: { r: 0.66, g: 1.0, b: 0.35, rad: 10.5, y: 1.3, intensity: 0.82 },
  frontierBrazier: { r: 1.0, g: 0.45, b: 0.17, rad: 8.5, y: 1.0, intensity: 0.85 },
  shrineGate: { r: 0.17, g: 0.72, b: 1.0, rad: 10.5, y: 2.3, intensity: 0.8 },
};

export function buildSettlementProps({ MeshBuilder, M, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const tarpMat: MaterialDef = {
    color: PALETTE.metal.chalk,
    specHatch: 0.04,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const timberMat: MaterialDef = {
    color: PALETTE.terrain.dirtDark,
    specHatch: 0.05,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const warmWin: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.3,
    emissive: 1.25,
    factionMask: 0.0,
  };
  const growGreen: MaterialDef = {
    color: PALETTE.vitrix.viridianCore,
    specHatch: 0.5,
    emissive: 1.3,
    factionMask: 0.0,
  };
  const growMagenta: MaterialDef = {
    color: PALETTE.factions.chitin.primary,
    specHatch: 0.5,
    emissive: 1.3,
    factionMask: 0.0,
  };
  const emberBed: MaterialDef = {
    color: PALETTE.fx.explosionOrange,
    specHatch: 0.3,
    emissive: 1.45,
    factionMask: 0.0,
  };
  const shrineCyan: MaterialDef = {
    color: PALETTE.vitrix.voltaicMid,
    specHatch: 0.7,
    emissive: 1.35,
    factionMask: 0.0,
  };

  const addAcBox = (mb: MeshBuilderType, x: number, y: number, z: number): void => {
    mb.addBox(x, y, z, 0.32, 0.24, 0.24, tarpMat);
    mb.addBox(x, y, z + 0.13, 0.22, 0.14, 0.03, M.recess);
  };

  // 1. shantyHutA: Asymmetric 2-story corrugated scrap shanty with tarp roof & warm windows
  const shantyHutA = new MeshBuilder();
  shantyHutA.addBox(0, 0.08, 0, 2.35, 0.16, 1.85, M.concrete);
  // Ground-floor wings
  shantyHutA.addBox(-0.34, 0.68, 0, 1.46, 1.04, 1.48, M.rust);
  shantyHutA.addBox(0.56, 0.58, 0.06, 0.92, 0.84, 1.32, M.terracotta);
  shantyHutA.addBox(-0.34, 1.24, 0, 1.62, 0.1, 1.64, { ...M.gunmetal, rot: [0.16, 0, 0] });
  shantyHutA.addBox(0.56, 1.05, 0.06, 1.08, 0.09, 1.46, { ...M.steel, rot: [0.18, 0, -0.14] });
  // Upper offset loft & draped canvas tarp roof
  shantyHutA.addBox(-0.18, 1.68, -0.14, 1.18, 0.86, 1.06, M.rust);
  shantyHutA.addPrism(-0.18, 2.28, -0.14, 4, 0.28, 0.92, 0.36, tarpMat);
  // Warm glowing windows & doorway
  shantyHutA.addBox(-0.46, 0.72, 0.75, 0.68, 0.22, 0.05, warmWin);
  shantyHutA.addBox(0.56, 0.68, 0.73, 0.56, 0.18, 0.05, warmWin);
  shantyHutA.addBox(-0.18, 1.72, 0.4, 0.48, 0.16, 0.05, warmWin);
  shantyHutA.addBox(-1.08, 0.72, 0, 0.05, 0.2, 0.56, warmWin);
  shantyHutA.addBox(0.16, 0.58, 0.75, 0.28, 0.74, 0.06, M.steel);
  addAcBox(shantyHutA, 0.44, 1.56, 0.16);
  addAcBox(shantyHutA, -0.82, 1.52, 0.22);

  // 2. shantyHutB: Tall compact stacked shanty with roll-up shutter, porch roof & tarp top
  const shantyHutB = new MeshBuilder();
  shantyHutB.addBox(0, 0.08, 0, 1.95, 0.16, 1.95, M.concrete);
  shantyHutB.addBox(0, 0.72, 0, 1.62, 1.12, 1.52, M.rust);
  shantyHutB.addBox(-0.28, 0.62, 0.78, 0.56, 0.88, 0.06, M.steel);
  shantyHutB.addBox(0, 1.32, 0.18, 1.78, 0.1, 1.72, { ...M.gunmetal, rot: [0.14, 0, 0] });
  // Upper shack module & tarp canopy
  shantyHutB.addBox(0.06, 1.78, -0.1, 1.34, 0.88, 1.24, M.terracotta);
  shantyHutB.addPrism(0.06, 2.38, -0.1, 4, 0.26, 1.02, 0.34, tarpMat);
  // Warm windows & side AC unit
  shantyHutB.addBox(0.38, 0.78, 0.77, 0.44, 0.18, 0.05, warmWin);
  shantyHutB.addBox(0.82, 0.8, 0, 0.05, 0.2, 0.54, warmWin);
  shantyHutB.addBox(0.24, 1.84, 0.53, 0.52, 0.18, 0.05, warmWin);
  addAcBox(shantyHutB, -0.66, 1.76, 0.12);

  // 3. marketStall: Tarp-roofed kiosk stall with crates, counter & illuminated overhead sign
  const marketStall = new MeshBuilder();
  for (const sx of [-0.92, 0.92]) {
    for (const sz of [-0.62, 0.62]) {
      marketStall.addBox(sx, 0.88, sz, 0.1, 1.76, 0.1, timberMat);
    }
  }
  // Counter table & wares
  marketStall.addBox(0, 0.44, 0.16, 1.72, 0.56, 0.64, timberMat);
  marketStall.addBox(0, 0.74, 0.16, 1.78, 0.06, 0.72, tarpMat);
  marketStall.addBox(-0.62, 0.22, 0.68, 0.36, 0.36, 0.34, M.rust);
  marketStall.addBox(0.64, 0.2, 0.66, 0.34, 0.32, 0.32, timberMat);
  marketStall.addBox(0.24, 0.9, 0.12, 0.28, 0.24, 0.26, M.gunmetal);
  // Sloped corrugated + tarp awning
  marketStall.addBox(0, 1.78, -0.08, 2.15, 0.08, 1.65, { ...M.rust, rot: [0.24, 0, 0] });
  marketStall.addBox(0, 1.64, 0.52, 2.08, 0.08, 0.58, { ...tarpMat, rot: [0.36, 0, 0] });
  // Overhead glowing market sign frame
  marketStall.addBox(0, 1.78, 0.76, 0.98, 0.4, 0.08, M.steel);
  marketStall.addBox(0, 1.78, 0.81, 0.86, 0.28, 0.04, warmWin);

  // 4. stringLightPole: Tapered pole with cross-arm, droop wire & 5 warm bulbs (NON_SHADOW)
  const stringLightPole = new MeshBuilder();
  stringLightPole.addBox(0, 0.1, 0, 0.36, 0.2, 0.36, M.concrete);
  stringLightPole.addCylinder(-0.65, 1.35, 0, 0.06, 0.09, 2.5, 6, M.steel);
  stringLightPole.addBox(-0.46, 2.36, 0, 0.52, 0.08, 0.08, M.gunmetal);
  const wirePts: Array<[number, number, number]> = [
    [-0.24, 2.34, 0],
    [0.14, 2.08, 0],
    [0.54, 1.94, 0],
    [0.94, 1.98, 0],
    [1.26, 2.18, 0],
  ];
  stringLightPole.addPipe(wirePts, 0.025, 4, M.recess);
  for (let i = 0; i < wirePts.length; i++) {
    const [bx, by, bz] = wirePts[i];
    stringLightPole.addPrism(bx, by - 0.1, bz, 5, 0.06, 0.09, 0.14, warmWin);
  }

  // 5. frontierGreenhouseTunnel: Hoop-house with crop beds & green/magenta grow-light strips
  const frontierGreenhouseTunnel = new MeshBuilder();
  frontierGreenhouseTunnel.addBox(-1.12, 0.08, 0, 0.24, 0.16, 2.95, M.concrete);
  frontierGreenhouseTunnel.addBox(1.12, 0.08, 0, 0.24, 0.16, 2.95, M.concrete);
  // 4 arched hoop ribs along Z
  for (const rz of [-1.28, -0.42, 0.42, 1.28]) {
    frontierGreenhouseTunnel.addBox(-1.12, 0.72, rz, 0.1, 1.28, 0.1, M.steel);
    frontierGreenhouseTunnel.addBox(1.12, 0.72, rz, 0.1, 1.28, 0.1, M.steel);
    frontierGreenhouseTunnel.addBox(-0.66, 1.56, rz, 1.06, 0.1, 0.1, { ...tarpMat, rot: [0, 0, 0.46] });
    frontierGreenhouseTunnel.addBox(0.66, 1.56, rz, 1.06, 0.1, 0.1, { ...tarpMat, rot: [0, 0, -0.46] });
  }
  // Translucent-look pale tarp side eaves + ridge beam
  frontierGreenhouseTunnel.addBox(-0.76, 1.52, 0, 0.88, 0.05, 2.75, { ...tarpMat, rot: [0, 0, 0.46] });
  frontierGreenhouseTunnel.addBox(0.76, 1.52, 0, 0.88, 0.05, 2.75, { ...tarpMat, rot: [0, 0, -0.46] });
  frontierGreenhouseTunnel.addBox(0, 1.78, 0, 0.14, 0.12, 2.82, M.steel);
  // Interior raised planter beds & lush green crops
  for (const bx of [-0.58, 0.58]) {
    frontierGreenhouseTunnel.addBox(bx, 0.18, 0, 0.56, 0.32, 2.55, timberMat);
    frontierGreenhouseTunnel.addBox(bx, 0.42, 0, 0.44, 0.22, 2.38, M.foliageSun);
  }
  // Green & magenta grow-light strips under the roof hoops
  frontierGreenhouseTunnel.addBox(-0.46, 1.38, 0, 0.12, 0.06, 2.52, growGreen);
  frontierGreenhouseTunnel.addBox(0.46, 1.38, 0, 0.12, 0.06, 2.52, growMagenta);

  // 6. waterCollector: Elevated X-braced steel lattice trestle with ribbed water drum & pipes (unlit)
  const waterCollector = new MeshBuilder();
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      waterCollector.addBox(sx, 0.72, sz, 0.1, 1.44, 0.1, M.steel);
    }
  }
  waterCollector.addBox(0, 0.72, 0.46, 1.18, 0.07, 0.07, { ...M.gunmetal, rot: [0, 0, 0.78] });
  waterCollector.addBox(0, 0.72, -0.46, 1.18, 0.07, 0.07, { ...M.gunmetal, rot: [0, 0, -0.78] });
  waterCollector.addBox(0.46, 0.72, 0, 0.07, 0.07, 1.18, { ...M.gunmetal, rot: [0.78, 0, 0] });
  waterCollector.addBox(-0.46, 0.72, 0, 0.07, 0.07, 1.18, { ...M.gunmetal, rot: [-0.78, 0, 0] });
  waterCollector.addBox(0, 1.42, 0, 1.08, 0.1, 1.08, M.gunmetal);
  // Ribbed water drum tank
  waterCollector.addCylinder(0, 2.02, 0, 0.48, 0.48, 1.1, 8, tarpMat);
  waterCollector.addCylinder(0, 1.78, 0, 0.51, 0.51, 0.08, 8, M.gunmetal);
  waterCollector.addCylinder(0, 2.24, 0, 0.51, 0.51, 0.08, 8, M.gunmetal);
  waterCollector.addCylinder(0, 2.6, 0, 0.2, 0.22, 0.12, 8, M.steel);
  // Catchment standpipes
  waterCollector.addCylinder(-0.58, 0.86, 0.44, 0.055, 0.055, 1.56, 6, M.gunmetal);
  waterCollector.addCylinder(0.58, 0.86, -0.44, 0.055, 0.055, 1.56, 6, M.gunmetal);

  // 7. frontierBrazier: Ribbed iron burn drum with glowing ember bed (NON_SHADOW)
  const frontierBrazier = new MeshBuilder();
  frontierBrazier.addCylinder(0, 0.44, 0, 0.3, 0.3, 0.88, 8, M.rust);
  frontierBrazier.addCylinder(0, 0.26, 0, 0.32, 0.32, 0.08, 8, M.steel);
  frontierBrazier.addCylinder(0, 0.62, 0, 0.32, 0.32, 0.08, 8, M.steel);
  frontierBrazier.addCylinder(0, 0.86, 0, 0.26, 0.26, 0.06, 8, M.recess);
  frontierBrazier.addPrism(0, 0.94, 0, 6, 0.14, 0.24, 0.18, emberBed);
  frontierBrazier.addPrism(0.05, 1.04, -0.03, 5, 0.04, 0.14, 0.22, M.amberGlow);

  // 8. shrineGate: Passable neon-trimmed Torii shrine gate with cyan plinths & amber/cyan lintels
  const shrineGate = new MeshBuilder();
  for (const sx of [-1.38, 1.38]) {
    shrineGate.addBox(sx, 0.14, 0, 0.48, 0.28, 0.48, M.concrete);
    shrineGate.addBox(sx, 0.32, 0, 0.42, 0.1, 0.42, shrineCyan);
    shrineGate.addBox(sx, 1.36, 0, 0.26, 2.02, 0.26, M.basalt);
  }
  // Lower tie beam (nuki) with warm amber trim
  shrineGate.addBox(0, 2.12, 0, 3.25, 0.18, 0.24, M.steel);
  shrineGate.addBox(0, 2.01, 0, 2.75, 0.06, 0.28, warmWin);
  // Central plaque frame (kept clear of upper Torii crown beam cyan underside at y=2.42..2.48)
  shrineGate.addBox(0, 2.31, 0.08, 0.72, 0.24, 0.14, M.steel);
  // Upper Torii crown beam (kasagi) with flared upturned ends & cyan neon underside
  shrineGate.addBox(0, 2.58, 0, 3.65, 0.22, 0.38, M.basalt);
  shrineGate.addBox(-1.95, 2.66, 0, 0.48, 0.18, 0.34, { ...M.basalt, rot: [0, 0, -0.26] });
  shrineGate.addBox(1.95, 2.66, 0, 0.48, 0.18, 0.34, { ...M.basalt, rot: [0, 0, 0.26] });
  shrineGate.addBox(0, 2.45, 0, 3.42, 0.06, 0.4, shrineCyan);

  return {
    shantyHutA: wrap('shantyHutA', shantyHutA),
    shantyHutB: wrap('shantyHutB', shantyHutB),
    marketStall: wrap('marketStall', marketStall),
    stringLightPole: wrap('stringLightPole', stringLightPole),
    frontierGreenhouseTunnel: wrap('frontierGreenhouseTunnel', frontierGreenhouseTunnel),
    waterCollector: wrap('waterCollector', waterCollector),
    frontierBrazier: wrap('frontierBrazier', frontierBrazier),
    shrineGate: wrap('shrineGate', shrineGate),
  };
}
