/**
 * Wave 7 Border & Security Prop Models (#73) for MALFUTURE: Neon Monolith.
 * Reference sheet: docs/references/ref_w7_border_security_{day,night}.png
 *
 * Props:
 *   - borderWallSegment
 *   - searchlightWatchtower
 *   - securityBarrierArm
 *   - chevronPostRow
 *   - tankTrapCluster
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const BORDER_SECURITY_PASSABLE_PROP_TYPES: ReadonlyArray<string> = ['chevronPostRow'];

export const BORDER_SECURITY_NON_SHADOW_PROP_TYPES: ReadonlyArray<string> = ['chevronPostRow'];

export const BORDER_SECURITY_NON_BUILDING_PROP_TYPES: ReadonlyArray<string> = [
  'borderWallSegment',
  'searchlightWatchtower',
  'securityBarrierArm',
  'chevronPostRow',
  'tankTrapCluster',
];

export const BORDER_SECURITY_RECOLORABLE_PROP_TYPES: ReadonlyArray<string> = [];

export const BORDER_SECURITY_PROP_STATS: Record<string, Wave7CityPropStat> = {
  borderWallSegment: { hp: 280, radius: 1.55, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  searchlightWatchtower: { hp: 240, radius: 1.35, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  securityBarrierArm: { hp: 130, radius: 1.3, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  chevronPostRow: {
    hp: 90,
    radius: 1.05,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  tankTrapCluster: { hp: 320, radius: 1.35, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
};

export const BORDER_SECURITY_PROP_SPECS = BORDER_SECURITY_PROP_STATS;

const [amberR, amberG, amberB] = PALETTE.fx.gold;
const [strobeR, strobeG, strobeB] = PALETTE.fx.attackRed;

export const BORDER_SECURITY_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  searchlightWatchtower: { r: amberR, g: amberG, b: amberB, rad: 14.0, y: 3.1, intensity: 1.0 },
  securityBarrierArm: { r: strobeR, g: strobeG, b: strobeB, rad: 8.5, y: 1.3, intensity: 0.82 },
};

export function buildBorderSecurityProps({ MeshBuilder, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // Strict PALETTE-sourced matte/metal/emissive materials (factionMask: 0 keeps true palette colors)
  const concreteWall: MaterialDef = {
    color: PALETTE.terrain.ramp,
    specHatch: 0.05,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const concreteTrim: MaterialDef = {
    color: PALETTE.terrain.concreteLight,
    specHatch: 0.08,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const armorSteel: MaterialDef = {
    color: PALETTE.metal.gunmetal,
    specHatch: 0.62,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const deepSteel: MaterialDef = {
    color: PALETTE.metal.deepSteel,
    specHatch: 0.72,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const inkDark: MaterialDef = {
    color: PALETTE.ink,
    specHatch: 0.12,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const chalkStripe: MaterialDef = {
    color: PALETTE.metal.chalk,
    specHatch: 0.22,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const hazardRed: MaterialDef = {
    color: PALETTE.factions.ironbloom.primary,
    specHatch: 0.35,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const hazardOchre: MaterialDef = {
    color: PALETTE.factions.ironbloom.secondary,
    specHatch: 0.28,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const searchlightAmber: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.55,
    emissive: 1.4,
    factionMask: 0.0,
  };
  const strobeRed: MaterialDef = {
    color: PALETTE.fx.attackRed,
    specHatch: 0.5,
    emissive: 1.5,
    factionMask: 0.0,
    blinkMode: 1,
  };

  // 1. borderWallSegment: Sloped concrete Jersey barrier wall with steel buttresses & razor-wire rack
  const borderWallSegment = new MeshBuilder();
  borderWallSegment.addBeveledBox(0, 0.12, 0, 2.75, 0.24, 0.88, 0.04, concreteTrim);
  borderWallSegment.addBeveledBox(0, 0.48, 0, 2.66, 0.52, 0.62, 0.05, concreteWall);
  borderWallSegment.addBeveledBox(0, 0.88, 0, 2.62, 0.38, 0.38, 0.04, concreteWall);
  borderWallSegment.addBox(0, 1.1, 0, 2.68, 0.08, 0.42, armorSteel);
  // Two heavy sloped steel buttress piers
  for (const bx of [-0.66, 0.66]) {
    borderWallSegment.addBox(bx, 0.56, 0, 0.22, 0.96, 0.66, deepSteel);
    borderWallSegment.addBox(bx, 0.42, 0.36, 0.18, 0.62, 0.16, { ...armorSteel, rot: [-0.28, 0, 0] });
    borderWallSegment.addBox(bx, 0.42, -0.36, 0.18, 0.62, 0.16, { ...armorSteel, rot: [0.28, 0, 0] });
  }
  // Top razor-wire fence posts and wire rails
  for (const px of [-1.18, -0.4, 0.4, 1.18]) {
    borderWallSegment.addBox(px, 1.32, 0.12, 0.06, 0.42, 0.06, { ...deepSteel, rot: [0.22, 0, 0] });
    borderWallSegment.addBox(px, 1.32, -0.12, 0.06, 0.42, 0.06, { ...deepSteel, rot: [-0.22, 0, 0] });
  }
  for (const wy of [1.26, 1.44]) {
    borderWallSegment.addBox(0, wy, 0.15, 2.52, 0.03, 0.03, armorSteel);
    borderWallSegment.addBox(0, wy, -0.15, 2.52, 0.03, 0.03, armorSteel);
  }

  // 2. searchlightWatchtower: Concrete pedestal, X-braced steel lattice, armored booth, searchlight & strobe
  const searchlightWatchtower = new MeshBuilder();
  // Flared concrete base pedestal
  searchlightWatchtower.addBeveledBox(0, 0.12, 0, 1.24, 0.24, 1.24, 0.04, concreteTrim);
  searchlightWatchtower.addPrism(0, 0.52, 0, 4, 0.64, 0.82, 0.56, concreteWall);
  // 4 corner lattice posts + diagonal X-braces
  for (const sx of [-0.38, 0.38]) {
    for (const sz of [-0.38, 0.38]) {
      searchlightWatchtower.addBox(sx, 1.36, sz, 0.11, 1.16, 0.11, deepSteel);
    }
  }
  for (const sz of [-0.38, 0.38]) {
    searchlightWatchtower.addBox(0, 1.36, sz, 0.06, 1.22, 0.06, { ...armorSteel, rot: [0, 0, 0.62] });
    searchlightWatchtower.addBox(0, 1.36, sz, 0.06, 1.22, 0.06, { ...armorSteel, rot: [0, 0, -0.62] });
  }
  for (const sx of [-0.38, 0.38]) {
    searchlightWatchtower.addBox(sx, 1.36, 0, 0.06, 1.22, 0.06, { ...armorSteel, rot: [0.62, 0, 0] });
    searchlightWatchtower.addBox(sx, 1.36, 0, 0.06, 1.22, 0.06, { ...armorSteel, rot: [-0.62, 0, 0] });
  }
  // Observation cabin + recessed vision slit + sloped hip roof
  searchlightWatchtower.addBeveledBox(0, 2.02, 0, 1.08, 0.16, 1.08, 0.04, deepSteel);
  searchlightWatchtower.addBeveledBox(0, 2.38, 0, 1.2, 0.6, 1.2, 0.06, armorSteel);
  searchlightWatchtower.addBox(0, 2.44, 0, 1.24, 0.16, 1.04, inkDark);
  searchlightWatchtower.addBox(0, 2.44, 0, 1.04, 0.16, 1.24, inkDark);
  searchlightWatchtower.addPrism(0, 2.82, 0, 4, 0.42, 0.92, 0.32, deepSteel);
  // Roof swivel searchlight + red warning strobe beacon
  searchlightWatchtower.addBox(0.14, 3.04, 0.14, 0.14, 0.16, 0.14, armorSteel);
  searchlightWatchtower.addCylinder(0.18, 3.16, 0.24, 0.14, 0.16, 0.32, 8, {
    ...deepSteel,
    rot: [Math.PI * 0.5 + 0.25, 0.35, 0],
  });
  searchlightWatchtower.addCylinder(0.24, 3.12, 0.38, 0.11, 0.11, 0.08, 8, {
    ...searchlightAmber,
    rot: [Math.PI * 0.5 + 0.25, 0.35, 0],
  });
  searchlightWatchtower.addCylinder(-0.18, 3.06, -0.18, 0.06, 0.08, 0.16, 6, deepSteel);
  searchlightWatchtower.addCylinder(-0.18, 3.19, -0.18, 0.075, 0.09, 0.12, 6, strobeRed);

  // 3. securityBarrierArm: Motorized gate cabinet with strobe, concrete catch stanchion, striped boom arm
  const securityBarrierArm = new MeshBuilder();
  // Gate cabinet plinth + armored housing + panel recess + red strobe
  securityBarrierArm.addBeveledBox(0.95, 0.1, 0, 0.72, 0.2, 0.72, 0.04, concreteWall);
  securityBarrierArm.addBeveledBox(0.95, 0.64, 0, 0.54, 0.92, 0.52, 0.05, armorSteel);
  securityBarrierArm.addBox(0.95, 0.58, 0.27, 0.36, 0.54, 0.04, deepSteel);
  securityBarrierArm.addBox(0.95, 0.88, 0.27, 0.24, 0.1, 0.04, inkDark);
  securityBarrierArm.addCylinder(0.95, 1.14, 0, 0.07, 0.09, 0.08, 6, deepSteel);
  securityBarrierArm.addCylinder(0.95, 1.24, 0, 0.08, 0.09, 0.13, 6, strobeRed);
  // Left concrete catch stanchion + steel fork cradle
  securityBarrierArm.addBeveledBox(-1.05, 0.1, 0, 0.56, 0.2, 0.56, 0.04, concreteTrim);
  securityBarrierArm.addBeveledBox(-1.05, 0.42, 0, 0.36, 0.52, 0.36, 0.04, concreteWall);
  securityBarrierArm.addBox(-1.05, 0.72, -0.1, 0.18, 0.14, 0.06, deepSteel);
  securityBarrierArm.addBox(-1.05, 0.72, 0.1, 0.18, 0.14, 0.06, deepSteel);
  // Boom pivot + alternating striped barrier arm
  securityBarrierArm.addCylinder(0.64, 0.74, 0, 0.11, 0.11, 0.16, 8, { ...deepSteel, axis: 'z' });
  const stripeCount = 7;
  const armStart = 0.58;
  const armEnd = -1.08;
  const segLen = (armStart - armEnd) / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const sx = armStart - (i + 0.5) * segLen;
    const mat = i % 2 === 0 ? chalkStripe : i % 4 === 1 ? hazardRed : deepSteel;
    securityBarrierArm.addBox(sx, 0.74, 0, segLen - 0.01, 0.11, 0.09, mat);
  }

  // 4. chevronPostRow: Low concrete curb strip with 5 upright hazard-ochre & ink chevron bollards (passable)
  const chevronPostRow = new MeshBuilder();
  chevronPostRow.addBeveledBox(0, 0.08, 0, 2.52, 0.16, 0.46, 0.03, concreteWall);
  for (let i = 0; i < 5; i++) {
    const px = -0.96 + i * 0.48;
    chevronPostRow.addBox(px, 0.19, 0, 0.22, 0.06, 0.26, concreteTrim);
    chevronPostRow.addPrism(px, 0.46, 0, 4, 0.085, 0.115, 0.52, hazardOchre);
    chevronPostRow.addBox(px, 0.36, 0, 0.17, 0.08, 0.17, { ...inkDark, rot: [0.18, 0, 0.22] });
    chevronPostRow.addBox(px, 0.54, 0, 0.15, 0.08, 0.15, { ...inkDark, rot: [0.18, 0, 0.22] });
  }

  // 5. tankTrapCluster: Cluster of 4 bolted steel Czech-hedgehog anti-tank obstacles
  const addHedgehog = (mb: MeshBuilderType, hx: number, hz: number, yaw: number): void => {
    const sub = new MeshBuilder();
    sub.addBox(0, 0, 0, 0.14, 1.02, 0.14, { ...deepSteel, rot: [0.58, 0, 0.58] });
    sub.addBox(0, 0, 0, 0.14, 1.02, 0.14, { ...armorSteel, rot: [-0.58, 0, 0.58] });
    sub.addBox(0, 0, 0, 0.14, 1.02, 0.14, { ...deepSteel, rot: [0.58, 0, -0.58] });
    sub.addBox(0, 0, 0, 0.22, 0.22, 0.22, armorSteel);
    sub.addBox(0, 0.26, 0, 0.08, 0.08, 0.08, hazardRed);
    mb.merge(sub, hx, 0.38, hz, 0, yaw, 0);
  };
  const tankTrapCluster = new MeshBuilder();
  addHedgehog(tankTrapCluster, -0.52, -0.32, 0.2);
  addHedgehog(tankTrapCluster, 0.54, -0.26, 0.85);
  addHedgehog(tankTrapCluster, -0.22, 0.46, 1.25);
  addHedgehog(tankTrapCluster, 0.48, 0.48, 0.45);

  return {
    borderWallSegment: wrap('borderWallSegment', borderWallSegment),
    searchlightWatchtower: wrap('searchlightWatchtower', searchlightWatchtower),
    securityBarrierArm: wrap('securityBarrierArm', securityBarrierArm),
    chevronPostRow: wrap('chevronPostRow', chevronPostRow),
    tankTrapCluster: wrap('tankTrapCluster', tankTrapCluster),
  };
}
