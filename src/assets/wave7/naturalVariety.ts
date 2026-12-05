/**
 * Wave 7 Natural Variety Prop Models (#74) for MALFUTURE: Neon Monolith.
 * Reference sheet: docs/references/ref_w7_natural_variety_{day,night}.png
 *
 * Strictly unlit (emissive: 0, zero WAVE7_LIGHT_EMITTERS entries).
 *
 * Props:
 *   - deadTree
 *   - stumpCluster
 *   - boulderField
 *   - rockSpire
 *   - reedBed (passable, nonShadow)
 *   - dryGrassTuft (passable, nonShadow)
 *   - thornScrub (passable, nonShadow)
 *   - marshFungus (passable, nonShadow)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const NATURAL_VARIETY_PASSABLE_PROP_TYPES: ReadonlyArray<string> = [
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
];

export const NATURAL_VARIETY_NON_SHADOW_PROP_TYPES: ReadonlyArray<string> = [
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
];

export const NATURAL_VARIETY_NON_BUILDING_PROP_TYPES: ReadonlyArray<string> = [
  'deadTree',
  'stumpCluster',
  'boulderField',
  'rockSpire',
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
];

export const NATURAL_VARIETY_RECOLORABLE_PROP_TYPES: ReadonlyArray<string> = [];

export const NATURAL_VARIETY_PROP_STATS: Record<string, Wave7CityPropStat> = {
  deadTree: { hp: 120, radius: 1.0, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  stumpCluster: { hp: 140, radius: 1.05, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  boulderField: { hp: 280, radius: 1.3, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  rockSpire: { hp: 340, radius: 1.25, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  reedBed: {
    hp: 55,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  dryGrassTuft: {
    hp: 40,
    radius: 0.7,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  thornScrub: {
    hp: 65,
    radius: 0.9,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  marshFungus: {
    hp: 60,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
};

export const NATURAL_VARIETY_PROP_SPECS = NATURAL_VARIETY_PROP_STATS;

// Strictly unlit natural variety: zero light emitters
export const NATURAL_VARIETY_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {};

export function buildNaturalVarietyProps({ MeshBuilder, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // Strictly unlit (emissive: 0, specHatch: 0, factionMask: 0) from PALETTE
  const unlit = (color: readonly [number, number, number]): MaterialDef => ({
    color: [color[0], color[1], color[2]],
    specHatch: 0.0,
    emissive: 0.0,
    factionMask: 0.0,
  });

  const barkDark = unlit(PALETTE.terrain.dirtDark);
  const barkMid = unlit(PALETTE.terrain.cliff);
  const woodLight = unlit(PALETTE.terrain.sandstone);
  const woodWarm = unlit(PALETTE.terrain.dirt);
  const stoneWarm = unlit(PALETTE.terrain.ramp);
  const stoneLight = unlit(PALETTE.terrain.concreteLight);
  const stoneShadow = unlit(PALETTE.terrain.concrete);
  const grassSun = unlit(PALETTE.foliage.sunlit);
  const foliageOlive = unlit(PALETTE.foliage.olive);
  const foliageMid = unlit(PALETTE.foliage.mid);
  const foliageDark = unlit(PALETTE.foliage.darkLeaf);
  const marshTeal = unlit(PALETTE.terrain.marsh);

  // 1. deadTree: Gnarled leafless trunk with splayed roots & jagged forked branches
  const deadTree = new MeshBuilder();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    deadTree.addPrism(Math.cos(a) * 0.24, 0.14, Math.sin(a) * 0.24, 4, 0.08, 0.18, 0.3, {
      ...barkDark,
      rot: [Math.sin(a) * 0.45, -a, -Math.cos(a) * 0.45],
    });
  }
  deadTree.addPrism(0, 0.48, 0, 6, 0.16, 0.26, 0.96, { ...barkDark, topOffsetX: -0.08, topOffsetZ: 0.06 });
  deadTree.addPrism(-0.08, 1.24, 0.06, 6, 0.1, 0.16, 0.68, { ...barkMid, topOffsetX: 0.12, topOffsetZ: -0.05 });
  deadTree.addPrism(0.04, 1.84, 0.01, 5, 0.04, 0.1, 0.56, { ...barkDark, topOffsetX: 0.14, topOffsetZ: 0.08 });
  // Forked bare limbs + crooked upper twigs
  deadTree.addPrism(-0.34, 1.48, 0.18, 5, 0.025, 0.085, 0.72, { ...barkDark, rot: [0.35, 0, 0.72] });
  deadTree.addPrism(-0.62, 1.78, 0.32, 4, 0.012, 0.035, 0.42, { ...barkMid, rot: [0.15, 0.3, 0.42] });
  deadTree.addPrism(0.36, 1.56, -0.14, 5, 0.025, 0.08, 0.68, { ...barkMid, rot: [-0.28, 0, -0.74] });
  deadTree.addPrism(0.62, 1.86, -0.26, 4, 0.012, 0.032, 0.4, { ...barkDark, rot: [-0.15, -0.2, -0.35] });
  deadTree.addPrism(-0.12, 1.98, -0.24, 4, 0.015, 0.05, 0.55, { ...barkDark, rot: [-0.62, 0, 0.28] });

  // 2. stumpCluster: Trio of weathered cut tree stumps with splayed root buttresses & heartwood rings
  const addStump = (mb: MeshBuilderType, sx: number, sz: number, r: number, h: number, seedOff: number): void => {
    mb.addPrism(sx, h * 0.5, sz, 7, r * 0.74, r, h, barkDark);
    mb.addPrism(sx, h + 0.012, sz, 7, r * 0.66, r * 0.72, 0.024, woodLight);
    mb.addPrism(sx, h + 0.024, sz, 7, r * 0.36, r * 0.42, 0.018, woodWarm);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + seedOff;
      mb.addPrism(sx + Math.cos(a) * r * 0.92, h * 0.24, sz + Math.sin(a) * r * 0.92, 4, r * 0.14, r * 0.3, h * 0.5, {
        ...barkMid,
        rot: [Math.sin(a) * 0.55, -a, -Math.cos(a) * 0.55],
      });
    }
  };
  const stumpCluster = new MeshBuilder();
  addStump(stumpCluster, -0.12, -0.12, 0.44, 0.64, 0.2);
  addStump(stumpCluster, 0.52, 0.18, 0.3, 0.44, 0.9);
  addStump(stumpCluster, -0.44, 0.48, 0.26, 0.36, 1.5);

  // 3. boulderField: Cluster of angular Moebius-faceted boulders with mossy base accents
  const addBoulder = (
    mb: MeshBuilderType,
    bx: number,
    bz: number,
    rx: number,
    ry: number,
    rz: number,
    yaw: number,
    mat: MaterialDef
  ): void => {
    const sub = new MeshBuilder();
    sub.addPrism(0, ry * 0.34, 0, 6, rx * 0.88, rx, ry * 0.68, { ...mat, aspectX: 1.0, aspectZ: rz / rx });
    sub.addPrism(0, ry * 0.82, 0, 6, rx * 0.38, rx * 0.88, ry * 0.36, {
      ...stoneLight,
      aspectX: 1.0,
      aspectZ: rz / rx,
      topOffsetX: rx * 0.14,
      topOffsetZ: -rz * 0.1,
    });
    mb.merge(sub, bx, 0, bz, 0.06, yaw, -0.05);
  };
  const boulderField = new MeshBuilder();
  addBoulder(boulderField, 0.04, -0.06, 0.68, 0.86, 0.56, 0.4, stoneWarm);
  addBoulder(boulderField, -0.66, 0.2, 0.42, 0.54, 0.38, 1.1, stoneShadow);
  addBoulder(boulderField, 0.66, 0.14, 0.46, 0.58, 0.42, 2.2, stoneWarm);
  addBoulder(boulderField, -0.28, -0.62, 0.28, 0.34, 0.26, 0.7, stoneLight);
  addBoulder(boulderField, 0.36, 0.62, 0.26, 0.3, 0.24, 1.7, stoneShadow);
  boulderField.addPrism(-0.42, 0.08, 0.46, 5, 0.14, 0.24, 0.16, foliageMid);
  boulderField.addPrism(0.42, 0.07, -0.44, 5, 0.12, 0.2, 0.14, foliageOlive);

  // 4. rockSpire: Tall craggy monolithic sandstone & slate spire with dark lower buttresses
  const rockSpire = new MeshBuilder();
  rockSpire.addPrism(0, 0.38, 0, 6, 0.64, 0.84, 0.76, barkDark);
  rockSpire.addPrism(-0.04, 1.18, 0.02, 6, 0.42, 0.64, 0.92, {
    ...stoneWarm,
    topOffsetX: -0.08,
    topOffsetZ: 0.06,
  });
  rockSpire.addPrism(-0.1, 2.08, 0.06, 5, 0.12, 0.42, 0.94, {
    ...stoneLight,
    topOffsetX: -0.06,
    topOffsetZ: -0.04,
  });
  // Flanking crag buttress spire
  rockSpire.addPrism(0.46, 0.56, -0.18, 5, 0.24, 0.44, 1.12, { ...barkMid, topOffsetX: -0.12 });
  rockSpire.addPrism(0.38, 1.32, -0.16, 5, 0.06, 0.24, 0.52, { ...stoneShadow, topOffsetX: -0.08 });

  // 5. reedBed: Dense marsh clump of tall green reeds and dark-brown cattails (passable, non-shadow)
  const reedBed = new MeshBuilder();
  reedBed.addPrism(0, 0.05, 0, 7, 0.58, 0.68, 0.1, marshTeal);
  const bladeSeeds = [
    [-0.36, -0.22, 0.22, -0.18, 0.92, 0],
    [-0.22, 0.24, -0.24, 0.16, 1.05, 1],
    [-0.08, -0.32, 0.18, 0.24, 0.96, 2],
    [0.06, 0.12, -0.16, -0.22, 1.12, 0],
    [0.24, -0.24, 0.26, 0.18, 0.88, 1],
    [0.38, 0.18, -0.22, -0.26, 0.94, 2],
    [-0.44, 0.06, 0.28, 0.08, 0.84, 1],
    [0.18, 0.34, -0.28, 0.12, 0.98, 0],
    [-0.14, 0.38, -0.18, -0.18, 0.86, 2],
    [0.42, -0.04, 0.16, -0.28, 0.82, 0],
    [0.0, -0.06, 0.12, 0.14, 1.16, 1],
    [-0.28, -0.08, 0.14, -0.12, 1.02, 2],
  ] as const;
  for (const [bx, bz, rx, rz, h, tone] of bladeSeeds) {
    const mat = tone === 0 ? foliageOlive : tone === 1 ? marshTeal : grassSun;
    reedBed.addPrism(bx, h * 0.45, bz, 4, 0.008, 0.042, h, {
      ...mat,
      aspectX: 1.8,
      aspectZ: 0.4,
      rot: [rx, bx * 2.1, rz],
    });
  }
  const cattails = [
    [-0.26, -0.12, 1.14],
    [0.14, 0.22, 1.22],
    [0.28, -0.18, 1.08],
    [-0.08, 0.28, 1.16],
    [0.02, -0.28, 1.12],
  ] as const;
  for (const [cx, cz, ch] of cattails) {
    reedBed.addCylinder(cx, ch * 0.48, cz, 0.015, 0.02, ch * 0.92, 5, foliageOlive);
    reedBed.addCylinder(cx, ch * 0.88, cz, 0.042, 0.042, 0.22, 6, barkDark);
  }

  // 6. dryGrassTuft: Low spiky radial tuft of dry golden-olive grass blades (passable, non-shadow)
  const dryGrassTuft = new MeshBuilder();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (i % 2) * 0.22;
    const dist = i < 4 ? 0.08 : 0.2;
    const tilt = i < 4 ? 0.22 : 0.48;
    const h = i < 4 ? 0.62 : 0.48 + (i % 3) * 0.06;
    const mat = i % 3 === 0 ? woodLight : i % 2 === 0 ? grassSun : foliageOlive;
    dryGrassTuft.addPrism(Math.cos(a) * dist, h * 0.42, Math.sin(a) * dist, 3, 0.004, 0.046, h, {
      ...mat,
      aspectX: 1.6,
      aspectZ: 0.45,
      rot: [Math.sin(a) * tilt, -a, -Math.cos(a) * tilt],
    });
  }

  // 7. thornScrub: Tangled dry thorny wasteland bramble bush (passable, non-shadow)
  const thornScrub = new MeshBuilder();
  thornScrub.addPrism(0, 0.08, 0, 5, 0.14, 0.22, 0.16, barkDark);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const len = 0.64 + (i % 2) * 0.14;
    const bx = Math.cos(a) * 0.26;
    const bz = Math.sin(a) * 0.26;
    const mat = i % 2 === 0 ? barkDark : barkMid;
    thornScrub.addPrism(bx, 0.34, bz, 4, 0.018, 0.052, len, {
      ...mat,
      rot: [Math.sin(a) * 0.72, -a, -Math.cos(a) * 0.72],
    });
    // Sharp thorn forks radiating from main limbs
    const tx = Math.cos(a) * 0.44;
    const tz = Math.sin(a) * 0.44;
    thornScrub.addCone(tx, 0.56, tz, 0.032, 0.28, 4, {
      ...barkDark,
      rot: [Math.sin(a + 0.4) * 0.9, -a, -Math.cos(a + 0.4) * 0.9],
    });
  }
  thornScrub.addPrism(0.04, 0.42, -0.02, 4, 0.02, 0.05, 0.62, { ...barkMid, rot: [0.18, 0.3, -0.22] });

  // 8. marshFungus: Unlit tiered shelf-mushroom cluster in marsh teal & dark bark (passable, non-shadow)
  const addShelfCap = (mb: MeshBuilderType, fx: number, fy: number, fz: number, r: number, yaw: number): void => {
    mb.addCylinder(fx * 0.72, fy * 0.5, fz * 0.72, r * 0.24, r * 0.32, fy, 6, barkDark);
    mb.addPrism(fx, fy - 0.025, fz, 7, r, r * 0.52, 0.07, { ...barkDark, rot: [0.06, yaw, -0.05] });
    mb.addPrism(fx, fy + 0.02, fz, 7, r * 0.88, r, 0.045, { ...foliageDark, rot: [0.06, yaw, -0.05] });
    mb.addPrism(fx, fy + 0.048, fz, 7, r * 0.76, r * 0.86, 0.022, { ...marshTeal, rot: [0.06, yaw, -0.05] });
  };
  const marshFungus = new MeshBuilder();
  addShelfCap(marshFungus, -0.2, 0.56, 0.06, 0.38, 0.3);
  addShelfCap(marshFungus, 0.24, 0.42, -0.14, 0.32, 1.4);
  addShelfCap(marshFungus, 0.14, 0.72, 0.16, 0.28, 2.3);
  addShelfCap(marshFungus, -0.24, 0.24, -0.22, 0.24, 0.9);

  return {
    deadTree: wrap('deadTree', deadTree),
    stumpCluster: wrap('stumpCluster', stumpCluster),
    boulderField: wrap('boulderField', boulderField),
    rockSpire: wrap('rockSpire', rockSpire),
    reedBed: wrap('reedBed', reedBed),
    dryGrassTuft: wrap('dryGrassTuft', dryGrassTuft),
    thornScrub: wrap('thornScrub', thornScrub),
    marshFungus: wrap('marshFungus', marshFungus),
  };
}
