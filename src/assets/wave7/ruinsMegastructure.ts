/**
 * Wave 7 Ruins & Megastructure Prop Family (#70).
 * Reference sheets: docs/references/ref_w7_ruins_megastructure_{day,night}.png
 *
 * Props (8):
 *   - megastructureRib (passable hero A-frame arch with surviving cyan light row; hosts fortified_ruin)
 *   - collapsedSpan (fractured V-buckled two-pier overpass span)
 *   - fallenDeckSlab (passable low tilted deck slab with rebar & rubble)
 *   - damSegment (stepped brutalist concrete spillway & recessed steel sluice gate)
 *   - deadBillboardFrame (3-leg skeletal billboard truss with torn dark panels & dead sign mount)
 *   - signBoneyardHeap (stacked discarded sign frames with fallen tubes & dead sign mount)
 *   - ruinedWallCorner (L-shaped broken concrete blast wall with stepped edges & rubble)
 *   - brokenPylon (bent/snapped steel lattice power pylon with asymmetric cross-arms)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const RUINS_MEGASTRUCTURE_PASSABLE_PROP_TYPES: readonly string[] = ['megastructureRib', 'fallenDeckSlab'];

export const RUINS_MEGASTRUCTURE_NON_SHADOW_PROP_TYPES: readonly string[] = ['fallenDeckSlab'];

export const RUINS_MEGASTRUCTURE_NON_BUILDING_PROP_TYPES: readonly string[] = [
  'megastructureRib',
  'collapsedSpan',
  'fallenDeckSlab',
  'damSegment',
  'deadBillboardFrame',
  'signBoneyardHeap',
  'ruinedWallCorner',
  'brokenPylon',
];

export const RUINS_MEGASTRUCTURE_COLORED_PROP_TYPES: readonly string[] = [];

export const RUINS_MEGASTRUCTURE_PROP_STATS: Record<string, Wave7CityPropStat> = {
  megastructureRib: {
    hp: 420,
    radius: 2.1,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  collapsedSpan: {
    hp: 290,
    radius: 1.85,
    footprint: 2,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  fallenDeckSlab: {
    hp: 195,
    radius: 1.55,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  damSegment: {
    hp: 360,
    radius: 1.85,
    footprint: 2,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  deadBillboardFrame: {
    hp: 135,
    radius: 1.45,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  signBoneyardHeap: {
    hp: 145,
    radius: 1.5,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  ruinedWallCorner: {
    hp: 240,
    radius: 1.5,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  brokenPylon: {
    hp: 165,
    radius: 1.25,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
};

export const RUINS_MEGASTRUCTURE_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  megastructureRib: { r: 0.17, g: 0.72, b: 1.0, rad: 11.5, y: 2.9, intensity: 0.78 },
};

export function buildRuinsMegastructureProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // Matte weathered concrete & dark scrap materials strictly from PALETTE
  const darkConcrete: MaterialDef = {
    color: PALETTE.terrain.concrete,
    specHatch: 0.05,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const lightConcrete: MaterialDef = {
    color: PALETTE.terrain.concreteLight,
    specHatch: 0.05,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const survivingCyan: MaterialDef = {
    color: PALETTE.vitrix.voltaicMid,
    specHatch: 0.7,
    emissive: 1.35,
    factionMask: 0.0,
    blinkMode: 2,
  };
  const flickerCyan: MaterialDef = {
    color: PALETTE.vitrix.voltaicDeep,
    specHatch: 0.55,
    emissive: 0.72,
    factionMask: 0.0,
  };

  // 1. megastructureRib: Monumental A-frame concrete arch with upper truss & surviving cyan light row (passable)
  const megastructureRib = new MeshBuilder();
  for (const sx of [-1.62, 1.62]) {
    megastructureRib.addBox(sx, 0.14, 0, 0.86, 0.28, 1.06, darkConcrete);
    megastructureRib.addPrism(sx, 0.56, 0, 6, 0.38, 0.48, 0.62, lightConcrete);
    // Surviving plinth marker strips
    megastructureRib.addBox(sx, 0.56, 0.44, 0.28, 0.08, 0.05, survivingCyan);
    megastructureRib.addBox(sx, 0.56, -0.44, 0.28, 0.08, 0.05, survivingCyan);
  }
  // Angled A-frame legs leaving wide >=2.2u clear drive-through center
  megastructureRib.addBox(-1.14, 1.98, 0, 0.48, 2.75, 0.64, { ...lightConcrete, rot: [0, 0, -0.34] });
  megastructureRib.addBox(1.14, 1.98, 0, 0.48, 2.75, 0.64, { ...lightConcrete, rot: [0, 0, 0.34] });
  // Top lintel & inner steel truss cross-frame
  megastructureRib.addBox(0, 3.24, 0, 1.62, 0.34, 0.68, darkConcrete);
  megastructureRib.addBox(0, 2.72, 0, 1.36, 0.12, 0.28, M.steel);
  megastructureRib.addBox(-0.28, 2.94, 0, 0.08, 0.44, 0.12, { ...M.steel, rot: [0, 0, 0.58] });
  megastructureRib.addBox(0.28, 2.94, 0, 0.08, 0.44, 0.12, { ...M.steel, rot: [0, 0, -0.58] });
  // Surviving light row along top apex lintel & cantilevered gantry walkway
  megastructureRib.addBox(0, 2.81, 0.18, 0.96, 0.07, 0.06, survivingCyan);
  megastructureRib.addBox(0, 2.81, -0.18, 0.96, 0.07, 0.06, survivingCyan);
  megastructureRib.addBox(1.42, 2.28, 0, 0.92, 0.1, 0.44, M.gunmetal);
  megastructureRib.addBox(1.32, 1.96, 0, 0.08, 0.68, 0.1, { ...M.steel, rot: [0, 0, 0.56] });
  megastructureRib.addBox(1.45, 2.36, 0.22, 0.84, 0.05, 0.04, survivingCyan);

  // 2. collapsedSpan: Fractured two-pier elevated highway span buckled down into rubble (unlit)
  const collapsedSpan = new MeshBuilder();
  collapsedSpan.addBox(-1.12, 0.48, 0, 0.46, 0.96, 0.86, darkConcrete);
  collapsedSpan.addBox(1.16, 0.62, 0, 0.46, 1.24, 0.86, darkConcrete);
  // Left slumped road deck slab
  collapsedSpan.addBox(-0.78, 0.66, 0, 1.68, 0.2, 1.32, { ...darkConcrete, rot: [0, 0, 0.42] });
  collapsedSpan.addBox(-0.75, 0.77, 0, 1.56, 0.05, 1.06, { ...M.asphalt, rot: [0, 0, 0.42] });
  collapsedSpan.addBox(-0.75, 0.8, 0, 0.42, 0.03, 0.08, { ...M.chalk, rot: [0, 0, 0.42] });
  collapsedSpan.addBox(-0.76, 0.86, 0.58, 1.56, 0.14, 0.08, { ...M.steel, rot: [0, 0, 0.42] });
  // Right fractured road deck slab
  collapsedSpan.addBox(0.84, 1.18, 0, 1.52, 0.2, 1.32, { ...darkConcrete, rot: [0, 0, -0.22] });
  collapsedSpan.addBox(0.84, 1.29, 0, 1.44, 0.05, 1.06, { ...M.asphalt, rot: [0, 0, -0.22] });
  collapsedSpan.addBox(0.84, 1.32, 0, 0.42, 0.03, 0.08, { ...M.chalk, rot: [0, 0, -0.22] });
  collapsedSpan.addBox(0.84, 1.38, -0.58, 1.44, 0.14, 0.08, { ...M.steel, rot: [0, 0, -0.22] });
  // Rebar stubs & concrete rubble blocks
  collapsedSpan.addBox(-0.08, 0.94, 0.26, 0.28, 0.04, 0.04, { ...M.rust, rot: [0, 0.2, 0.3] });
  collapsedSpan.addBox(0.06, 0.96, -0.22, 0.26, 0.04, 0.04, { ...M.steel, rot: [0, -0.2, -0.25] });
  collapsedSpan.addBox(-1.35, 0.16, 0.56, 0.44, 0.32, 0.38, { ...lightConcrete, rot: [0.1, 0.35, -0.12] });
  collapsedSpan.addBox(0.18, 0.18, 0.48, 0.42, 0.36, 0.34, { ...darkConcrete, rot: [-0.12, -0.4, 0.15] });
  collapsedSpan.addBox(-0.32, 0.14, -0.52, 0.36, 0.28, 0.34, { ...lightConcrete, rot: [0.14, 0.2, 0.1] });

  // 3. fallenDeckSlab: Passable low-profile fallen highway slab with asphalt stripe & rebar (unlit)
  const fallenDeckSlab = new MeshBuilder();
  fallenDeckSlab.addBox(0, 0.22, 0, 2.35, 0.18, 1.56, { ...darkConcrete, rot: [0.06, 0.08, 0.14] });
  fallenDeckSlab.addBox(0, 0.32, 0, 2.22, 0.04, 1.32, { ...M.asphalt, rot: [0.06, 0.08, 0.14] });
  fallenDeckSlab.addBox(-0.48, 0.4, 0, 0.52, 0.03, 0.08, { ...M.chalk, rot: [0.06, 0.08, 0.14] });
  fallenDeckSlab.addBox(0.42, 0.28, 0, 0.52, 0.03, 0.08, { ...M.chalk, rot: [0.06, 0.08, 0.14] });
  fallenDeckSlab.addBox(0, 0.36, 0.68, 2.15, 0.1, 0.09, { ...M.steel, rot: [0.06, 0.08, 0.14] });
  fallenDeckSlab.addBox(-1.18, 0.42, -0.22, 0.32, 0.04, 0.04, { ...M.rust, rot: [0, 0.15, 0.24] });
  fallenDeckSlab.addBox(-1.15, 0.4, 0.24, 0.28, 0.04, 0.04, { ...M.steel, rot: [0, -0.18, 0.2] });
  fallenDeckSlab.addBox(1.05, 0.14, -0.62, 0.38, 0.24, 0.34, { ...lightConcrete, rot: [0.08, 0.4, -0.08] });

  // 4. damSegment: Brutalist concrete spillway piers, stepped wing walls & recessed steel sluice gate (unlit)
  const damSegment = new MeshBuilder();
  damSegment.addBox(0, 0.14, 0, 3.35, 0.28, 1.65, darkConcrete);
  // Central recessed sluice gate & horizontal steel lock bars
  damSegment.addBox(0, 1.08, -0.12, 1.05, 1.72, 0.24, M.steel);
  for (const gy of [0.58, 0.95, 1.32, 1.68]) {
    damSegment.addBox(0, gy, 0.05, 0.98, 0.1, 0.12, M.gunmetal);
  }
  damSegment.addBox(0, 2.08, 0, 1.38, 0.24, 0.42, M.steel);
  // Flanking sloped concrete buttresses
  for (const sx of [-0.66, 0.66]) {
    damSegment.addBox(sx, 1.15, 0, 0.36, 2.15, 0.92, darkConcrete);
    damSegment.addBox(sx, 0.72, 0.46, 0.32, 1.24, 0.62, { ...lightConcrete, rot: [-0.28, 0, 0] });
  }
  // Stepped spillway side wings
  for (const side of [-1, 1]) {
    damSegment.addBox(side * 1.25, 1.05, -0.32, 0.78, 1.85, 0.62, lightConcrete);
    damSegment.addBox(side * 1.25, 0.66, 0.18, 0.76, 1.08, 0.52, darkConcrete);
    damSegment.addBox(side * 1.25, 0.36, 0.58, 0.76, 0.48, 0.44, lightConcrete);
  }

  // 5. deadBillboardFrame: 3-leg skeletal truss frame with torn dark panels, corner cyan spark & dead sign mount
  const deadBillboardFrame = new MeshBuilder();
  for (const lx of [-0.96, 0, 0.96]) {
    deadBillboardFrame.addBox(lx, 0.12, 0, 0.34, 0.24, 0.38, darkConcrete);
    deadBillboardFrame.addBox(lx, 0.85, 0, 0.16, 1.28, 0.16, M.steel);
    deadBillboardFrame.addBox(lx, 0.78, -0.34, 0.1, 1.26, 0.1, { ...M.gunmetal, rot: [0.48, 0, 0] });
  }
  // Outer skeletal billboard frame
  deadBillboardFrame.addBox(0, 2.66, 0, 2.52, 0.12, 0.18, M.steel);
  deadBillboardFrame.addBox(0, 1.48, 0, 2.52, 0.12, 0.18, M.steel);
  deadBillboardFrame.addBox(-1.2, 2.07, 0, 0.12, 1.18, 0.18, M.steel);
  deadBillboardFrame.addBox(1.2, 2.07, 0, 0.12, 1.18, 0.18, M.steel);
  for (const rx of [-0.42, 0.42]) {
    deadBillboardFrame.addBox(rx, 2.07, -0.02, 0.08, 1.12, 0.1, M.gunmetal);
  }
  deadBillboardFrame.addBox(0, 2.07, -0.02, 2.34, 0.08, 0.08, M.gunmetal);
  // Torn dark dead display shards
  deadBillboardFrame.addBox(-0.62, 1.82, 0.03, 1.05, 0.54, 0.06, M.recess);
  deadBillboardFrame.addBox(0.58, 1.72, 0.03, 0.88, 0.36, 0.06, M.basalt);
  deadBillboardFrame.addBox(-0.88, 2.32, 0.03, 0.46, 0.42, 0.06, M.rust);
  // Surviving tiny corner cyan flicker spark
  deadBillboardFrame.addBox(1.06, 2.48, 0.09, 0.22, 0.05, 0.04, flickerCyan);

  // 6. signBoneyardHeap: Tangled pile of dead metal sign frames & fallen dim cyan tubes (dead sign mount)
  const signBoneyardHeap = new MeshBuilder();
  signBoneyardHeap.addBox(0, 0.12, 0, 2.35, 0.24, 1.85, { ...M.rust, rot: [0, 0.15, 0] });
  const addScrapSign = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rx: number,
    ry: number,
    rz: number,
    frameMat: MaterialDef
  ): void => {
    const sub = new MeshBuilder();
    sub.addBox(0, h * 0.5 - 0.04, 0, w, 0.08, 0.1, frameMat);
    sub.addBox(0, -h * 0.5 + 0.04, 0, w, 0.08, 0.1, frameMat);
    sub.addBox(-w * 0.5 + 0.04, 0, 0, 0.08, h, 0.1, frameMat);
    sub.addBox(w * 0.5 - 0.04, 0, 0, 0.08, h, 0.1, frameMat);
    sub.addBox(0, 0, 0, w - 0.16, h - 0.16, 0.04, M.recess);
    signBoneyardHeap.merge(sub, x, y, z, rx, ry, rz);
  };
  addScrapSign(-0.18, 0.82, -0.26, 1.65, 0.96, -0.24, 0.28, 0.12, M.steel);
  addScrapSign(0.32, 0.58, 0.18, 1.38, 0.84, 0.36, -0.45, -0.18, M.gunmetal);
  addScrapSign(-0.56, 0.46, 0.42, 1.18, 0.72, 0.68, 0.52, 0.22, M.steel);
  // Fallen dim cyan neon tubes in the heap
  signBoneyardHeap.addCylinder(0.18, 0.96, 0.12, 0.04, 0.04, 0.84, 6, {
    ...flickerCyan,
    axis: 'x',
    rot: [0.12, -0.35, 0.16],
  });
  signBoneyardHeap.addCylinder(-0.34, 0.26, 0.78, 0.035, 0.035, 0.72, 6, {
    ...flickerCyan,
    axis: 'x',
    rot: [0, 0.42, 0],
  });

  // 7. ruinedWallCorner: Broken L-shaped concrete blast wall with stepped breach & inner rubble (unlit)
  const ruinedWallCorner = new MeshBuilder();
  ruinedWallCorner.addBox(0.1, 0.14, -0.58, 2.25, 0.28, 0.54, darkConcrete);
  ruinedWallCorner.addBox(-0.78, 0.14, 0.26, 0.54, 0.28, 1.75, darkConcrete);
  // Corner anchor + stepped broken back wing
  ruinedWallCorner.addBox(-0.76, 0.98, -0.58, 0.44, 1.48, 0.44, lightConcrete);
  ruinedWallCorner.addBox(-0.18, 0.86, -0.58, 0.78, 1.24, 0.38, lightConcrete);
  ruinedWallCorner.addBox(0.46, 0.64, -0.58, 0.58, 0.82, 0.38, darkConcrete);
  ruinedWallCorner.addBox(0.92, 0.42, -0.58, 0.42, 0.42, 0.38, lightConcrete);
  // Stepped broken side wing
  ruinedWallCorner.addBox(-0.78, 0.82, 0.14, 0.38, 1.18, 0.78, lightConcrete);
  ruinedWallCorner.addBox(-0.78, 0.52, 0.76, 0.38, 0.62, 0.56, darkConcrete);
  // Rebar & scattered corner rubble
  ruinedWallCorner.addBox(0.76, 0.82, -0.58, 0.26, 0.04, 0.04, { ...M.rust, rot: [0, 0.2, 0.25] });
  ruinedWallCorner.addBox(0.12, 0.12, 0.18, 0.32, 0.24, 0.28, { ...darkConcrete, rot: [0.1, 0.5, -0.1] });
  ruinedWallCorner.addBox(-0.26, 0.1, 0.46, 0.26, 0.2, 0.24, { ...lightConcrete, rot: [-0.15, -0.3, 0.12] });

  // 8. brokenPylon: Snapped/leaning lattice steel power pylon with asymmetric cross-arms (unlit)
  const brokenPylon = new MeshBuilder();
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.52, 0.52]) {
      brokenPylon.addBox(sx, 0.12, sz, 0.28, 0.24, 0.28, darkConcrete);
      brokenPylon.addBox(sx * 0.78, 0.88, sz * 0.78, 0.09, 1.44, 0.09, {
        ...M.steel,
        rot: [-sz * 0.18, 0, sx * 0.18],
      });
    }
  }
  brokenPylon.addBox(0, 0.82, 0.38, 0.82, 0.07, 0.07, { ...M.gunmetal, rot: [0, 0, 0.55] });
  brokenPylon.addBox(0, 0.82, -0.38, 0.82, 0.07, 0.07, { ...M.gunmetal, rot: [0, 0, -0.55] });
  brokenPylon.addBox(0.38, 0.82, 0, 0.07, 0.07, 0.82, { ...M.gunmetal, rot: [0.55, 0, 0] });
  brokenPylon.addBox(-0.38, 0.82, 0, 0.07, 0.07, 0.82, { ...M.gunmetal, rot: [-0.55, 0, 0] });
  // Bent upper lattice section + asymmetric cross-arms
  const topMast = new MeshBuilder();
  topMast.addPrism(0, 0.78, 0, 4, 0.18, 0.36, 1.56, M.steel);
  topMast.addBox(0, 0.92, 0, 1.48, 0.09, 0.12, M.gunmetal);
  topMast.addBox(0, 1.38, 0, 0.96, 0.08, 0.1, M.steel);
  topMast.addBox(-0.68, 0.8, 0, 0.06, 0.2, 0.06, M.rust);
  topMast.addBox(0.68, 0.8, 0, 0.06, 0.2, 0.06, M.rust);
  brokenPylon.merge(topMast, 0.14, 1.52, 0.06, 0.18, 0.22, -0.36);

  return {
    megastructureRib: wrap('megastructureRib', megastructureRib),
    collapsedSpan: wrap('collapsedSpan', collapsedSpan),
    fallenDeckSlab: wrap('fallenDeckSlab', fallenDeckSlab),
    damSegment: wrap('damSegment', damSegment),
    deadBillboardFrame: wrap('deadBillboardFrame', deadBillboardFrame),
    signBoneyardHeap: wrap('signBoneyardHeap', signBoneyardHeap),
    ruinedWallCorner: wrap('ruinedWallCorner', ruinedWallCorner),
    brokenPylon: wrap('brokenPylon', brokenPylon),
  };
}
