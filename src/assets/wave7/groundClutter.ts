/**
 * Wave 7 Ground Clutter & Ambient Mover Prop Models (#75) for MALFUTURE: Neon Monolith.
 * Reference sheet: docs/references/ref_w7_ground_clutter_{day,night}.png
 *
 * Clutter (all passable, nonShadow, nonBuilding):
 *   - barrelCluster (preserved starter prop)
 *   - tyreStack
 *   - coneRow
 *   - cableSpool
 *   - palletStack
 *   - tarpedCargo
 *
 * Ambient movers (all passable, nonShadow, nonBuilding; ready for #89 animation):
 *   - scavengerDroneFlock
 *   - frontierHaulTruck
 *   - dustDevilVortex
 *   - ashMothSwarm
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const GROUND_CLUTTER_PASSABLE_PROP_TYPES: ReadonlyArray<string> = [
  'barrelCluster',
  'tyreStack',
  'coneRow',
  'cableSpool',
  'palletStack',
  'tarpedCargo',
  'scavengerDroneFlock',
  'frontierHaulTruck',
  'dustDevilVortex',
  'ashMothSwarm',
];

export const GROUND_CLUTTER_NON_SHADOW_PROP_TYPES: ReadonlyArray<string> = [
  'barrelCluster',
  'tyreStack',
  'coneRow',
  'cableSpool',
  'palletStack',
  'tarpedCargo',
  'scavengerDroneFlock',
  'frontierHaulTruck',
  'dustDevilVortex',
  'ashMothSwarm',
];

export const GROUND_CLUTTER_NON_BUILDING_PROP_TYPES: ReadonlyArray<string> = [
  'barrelCluster',
  'tyreStack',
  'coneRow',
  'cableSpool',
  'palletStack',
  'tarpedCargo',
  'scavengerDroneFlock',
  'frontierHaulTruck',
  'dustDevilVortex',
  'ashMothSwarm',
];

export const GROUND_CLUTTER_RECOLORABLE_PROP_TYPES: ReadonlyArray<string> = [];

export const GROUND_CLUTTER_PROP_STATS: Record<string, Wave7CityPropStat> = {
  barrelCluster: {
    hp: 85,
    radius: 0.9,
    footprint: 1,
    explosive: true,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  tyreStack: {
    hp: 70,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  coneRow: {
    hp: 40,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  cableSpool: {
    hp: 90,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  palletStack: {
    hp: 65,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  tarpedCargo: {
    hp: 110,
    radius: 1.0,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  scavengerDroneFlock: {
    hp: 60,
    radius: 1.0,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  frontierHaulTruck: {
    hp: 180,
    radius: 1.35,
    footprint: 1,
    explosive: true,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  dustDevilVortex: {
    hp: 50,
    radius: 0.9,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  ashMothSwarm: {
    hp: 35,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
};

export const GROUND_CLUTTER_PROP_SPECS = GROUND_CLUTTER_PROP_STATS;

const [fireR, fireG, fireB] = PALETTE.fx.explosionOrange;
const [headR, headG, headB] = PALETTE.fx.gold;

export const GROUND_CLUTTER_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  barrelCluster: { r: fireR, g: fireG, b: fireB, rad: 7.5, y: 0.95, intensity: 0.68 },
  scavengerDroneFlock: { r: fireR, g: fireG, b: fireB, rad: 7.0, y: 2.1, intensity: 0.55 },
  frontierHaulTruck: { r: headR, g: headG, b: headB, rad: 8.5, y: 1.0, intensity: 0.72 },
};

export function buildGroundClutterProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // Strict PALETTE-sourced materials (factionMask: 0 preserves exact clutter colors)
  const drumRed: MaterialDef = {
    color: PALETTE.factions.ironbloom.primary,
    specHatch: 0.25,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const hazardOchre: MaterialDef = {
    color: PALETTE.factions.ironbloom.secondary,
    specHatch: 0.22,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const tyreRubber: MaterialDef = {
    color: PALETTE.fx.smoke,
    specHatch: 0.14,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const rubberHub: MaterialDef = {
    color: PALETTE.ink,
    specHatch: 0.08,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const steelMat: MaterialDef = {
    color: PALETTE.metal.gunmetal,
    specHatch: 0.6,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const deepSteel: MaterialDef = {
    color: PALETTE.metal.deepSteel,
    specHatch: 0.68,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const woodLight: MaterialDef = {
    color: PALETTE.terrain.sandstone,
    specHatch: 0.06,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const woodDark: MaterialDef = {
    color: PALETTE.terrain.dirtDark,
    specHatch: 0.04,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const dustWarm: MaterialDef = {
    color: PALETTE.terrain.dirt,
    specHatch: 0.0,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const tarpChalk: MaterialDef = {
    color: PALETTE.metal.chalk,
    specHatch: 0.15,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const fireGlow: MaterialDef = {
    color: PALETTE.fx.explosionOrange,
    specHatch: 0.4,
    emissive: 1.3,
    factionMask: 0.0,
  };
  const headlightAmber: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.5,
    emissive: 1.35,
    factionMask: 0.0,
  };
  const droneCyan: MaterialDef = {
    color: PALETTE.factions.glassbone.glow,
    specHatch: 0.55,
    emissive: 1.25,
    factionMask: 0.0,
  };

  // 1. barrelCluster: Trio of 55-gallon industrial drums with one open burn barrel
  const addSteelDrum = (mb: MeshBuilderType, x: number, y: number, z: number, openBurn = false): void => {
    mb.addCylinder(x, y + 0.38, z, 0.23, 0.23, 0.76, 8, drumRed);
    mb.addCylinder(x, y + 0.38, z, 0.245, 0.245, 0.14, 8, M.steel);
    if (openBurn) {
      mb.addCylinder(x, y + 0.75, z, 0.19, 0.19, 0.04, 8, M.recess);
      mb.addPrism(x, y + 0.92, z, 5, 0.02, 0.15, 0.32, M.amberGlow);
      mb.addPrism(x + 0.04, y + 0.87, z - 0.03, 4, 0.015, 0.1, 0.22, fireGlow);
    } else {
      mb.addCylinder(x, y + 0.76, z, 0.21, 0.21, 0.04, 8, M.gunmetal);
    }
  };
  const barrelCluster = new MeshBuilder();
  addSteelDrum(barrelCluster, -0.28, 0, -0.22, false);
  addSteelDrum(barrelCluster, 0.3, 0, -0.16, false);
  addSteelDrum(barrelCluster, 0.02, 0, 0.28, true);

  // 2. tyreStack: 4 stacked rubber tyres + 2 leaning side tyres
  const addTyre = (
    mb: MeshBuilderType,
    tx: number,
    ty: number,
    tz: number,
    rx = 0,
    rz = 0,
    r = 0.34,
    h = 0.18
  ): void => {
    const sub = new MeshBuilder();
    sub.addCylinder(0, 0, 0, r, r, h, 8, tyreRubber);
    sub.addCylinder(0, 0, 0, r * 0.56, r * 0.56, h + 0.015, 8, rubberHub);
    mb.merge(sub, tx, ty, tz, rx, 0, rz);
  };
  const tyreStack = new MeshBuilder();
  for (let i = 0; i < 4; i++) {
    addTyre(tyreStack, (i % 2) * 0.02, 0.09 + i * 0.18, (i % 2) * -0.02);
  }
  addTyre(tyreStack, -0.48, 0.3, 0.14, 0.18, 1.05, 0.32, 0.17);
  addTyre(tyreStack, 0.48, 0.3, -0.08, -0.16, -1.05, 0.32, 0.17);

  // 3. coneRow: Row of 4 ochre safety cones with chalk reflective bands & rubber bases
  const coneRow = new MeshBuilder();
  for (let i = 0; i < 4; i++) {
    const cx = -0.84 + i * 0.56;
    coneRow.addBox(cx, 0.03, 0, 0.36, 0.06, 0.36, deepSteel);
    coneRow.addCylinder(cx, 0.2, 0, 0.11, 0.15, 0.28, 6, hazardOchre);
    coneRow.addCylinder(cx, 0.39, 0, 0.075, 0.11, 0.11, 6, tarpChalk);
    coneRow.addCylinder(cx, 0.52, 0, 0.03, 0.075, 0.16, 6, hazardOchre);
  }

  // 4. cableSpool: Industrial wooden/steel cable drum on A-frame stands with trailing cable
  const cableSpool = new MeshBuilder();
  // End wooden flanges & dark coiled cable core
  cableSpool.addCylinder(-0.32, 0.56, 0, 0.48, 0.48, 0.08, 10, { ...woodLight, axis: 'x' });
  cableSpool.addCylinder(0.32, 0.56, 0, 0.48, 0.48, 0.08, 10, { ...woodLight, axis: 'x' });
  cableSpool.addCylinder(0, 0.56, 0, 0.36, 0.36, 0.56, 10, { ...deepSteel, axis: 'x' });
  cableSpool.addCylinder(0, 0.56, 0, 0.1, 0.1, 0.94, 6, { ...steelMat, axis: 'x' });
  // Twin A-frame steel stands
  for (const sx of [-0.44, 0.44]) {
    cableSpool.addBox(sx, 0.04, 0, 0.1, 0.08, 0.82, steelMat);
    cableSpool.addBox(sx, 0.34, -0.18, 0.08, 0.6, 0.08, { ...steelMat, rot: [0.36, 0, 0] });
    cableSpool.addBox(sx, 0.34, 0.18, 0.08, 0.6, 0.08, { ...steelMat, rot: [-0.36, 0, 0] });
  }
  cableSpool.addPipe(
    [
      [0.14, 0.22, 0.26],
      [0.18, 0.06, 0.52],
      [-0.12, 0.05, 0.72],
      [-0.45, 0.05, 0.64],
    ],
    0.045,
    5,
    rubberHub
  );

  // 5. palletStack: Double-stacked timber shipping pallets
  const addPallet = (mb: MeshBuilderType, py: number, yaw: number): void => {
    const sub = new MeshBuilder();
    for (const sz of [-0.44, 0, 0.44]) {
      sub.addBox(0, 0.08, sz, 1.18, 0.08, 0.12, woodDark);
    }
    for (const sx of [-0.44, -0.15, 0.15, 0.44]) {
      sub.addBox(sx, 0.14, 0, 0.16, 0.04, 1.12, woodLight);
    }
    for (const sx of [-0.42, 0.42]) {
      sub.addBox(sx, 0.02, 0, 0.18, 0.04, 1.12, woodLight);
    }
    mb.merge(sub, 0, py, 0, 0, yaw, 0);
  };
  const palletStack = new MeshBuilder();
  addPallet(palletStack, 0, 0);
  addPallet(palletStack, 0.16, 0.08);

  // 6. tarpedCargo: Slatted wooden cargo crate draped with folded chalk canvas tarp & straps
  const tarpedCargo = new MeshBuilder();
  tarpedCargo.addBox(0, 0.44, 0, 0.96, 0.88, 0.96, woodDark);
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      tarpedCargo.addBox(sx, 0.44, sz, 0.12, 0.92, 0.12, woodLight);
    }
  }
  // Diagonal crate braces on front/back
  tarpedCargo.addBox(0, 0.44, 0.49, 0.1, 0.96, 0.04, { ...woodLight, rot: [0, 0, 0.72] });
  tarpedCargo.addBox(0, 0.44, -0.49, 0.1, 0.96, 0.04, { ...woodLight, rot: [0, 0, -0.72] });
  // Folded canvas tarp cap & dark tie-down straps
  tarpedCargo.addBeveledBox(0, 0.78, 0, 1.08, 0.38, 1.08, 0.05, tarpChalk);
  tarpedCargo.addBox(0, 0.48, 0, 1.12, 0.96, 0.09, deepSteel);
  tarpedCargo.addBox(0, 0.48, 0, 0.09, 0.96, 1.12, deepSteel);
  tarpedCargo.addBox(0.36, 0.28, 0.52, 0.14, 0.12, 0.04, hazardOchre);

  // 7. scavengerDroneFlock: Trio of hovering quad-rotor scavenger drones with sensor optics
  const addQuadDrone = (mb: MeshBuilderType, dx: number, dy: number, dz: number, yaw: number): void => {
    const sub = new MeshBuilder();
    sub.addBeveledBox(0, 0, 0, 0.28, 0.12, 0.36, 0.03, steelMat);
    sub.addBox(0, 0, 0.19, 0.14, 0.07, 0.05, fireGlow);
    sub.addBox(0, 0.07, -0.04, 0.12, 0.04, 0.16, droneCyan);
    for (const [rx, rz] of [
      [-0.24, 0.22],
      [0.24, 0.22],
      [-0.24, -0.22],
      [0.24, -0.22],
    ]) {
      sub.addBox(rx * 0.55, 0.01, rz * 0.55, 0.26, 0.03, 0.04, { ...deepSteel, rot: [0, -Math.atan2(rz, rx), 0] });
      sub.addCylinder(rx, 0.02, rz, 0.13, 0.13, 0.04, 6, deepSteel);
    }
    mb.merge(sub, dx, dy, dz, 0.06, yaw, -0.05);
  };
  const scavengerDroneFlock = new MeshBuilder();
  addQuadDrone(scavengerDroneFlock, -0.46, 1.95, 0.24, 0.35);
  addQuadDrone(scavengerDroneFlock, 0.48, 2.28, -0.2, -0.42);
  addQuadDrone(scavengerDroneFlock, 0.04, 2.55, 0.42, 0.12);

  // 8. frontierHaulTruck: 6x6 armored industrial haul truck with cab lights & striped dump bed
  const frontierHaulTruck = new MeshBuilder();
  frontierHaulTruck.addBox(0, 0.28, 0, 0.92, 0.16, 2.08, deepSteel);
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.74, -0.18, 0.68]) {
      frontierHaulTruck.addCylinder(sx, 0.24, sz, 0.24, 0.24, 0.18, 8, { ...tyreRubber, axis: 'x' });
      frontierHaulTruck.addCylinder(sx * 1.03, 0.24, sz, 0.11, 0.11, 0.19, 6, { ...steelMat, axis: 'x' });
    }
  }
  // Armored cab + vermilion bumper/fender trim + amber headlights & clearance lights
  frontierHaulTruck.addBeveledBox(0, 0.68, 0.62, 1.04, 0.64, 0.78, 0.05, steelMat);
  frontierHaulTruck.addBox(0, 0.78, 1.02, 0.84, 0.24, 0.05, rubberHub);
  frontierHaulTruck.addBox(0, 0.34, 1.06, 1.12, 0.16, 0.14, drumRed);
  frontierHaulTruck.addBox(-0.36, 0.48, 1.03, 0.22, 0.12, 0.06, headlightAmber);
  frontierHaulTruck.addBox(0.36, 0.48, 1.03, 0.22, 0.12, 0.06, headlightAmber);
  frontierHaulTruck.addBox(-0.36, 1.04, 0.82, 0.14, 0.08, 0.1, headlightAmber);
  frontierHaulTruck.addBox(0.36, 1.04, 0.82, 0.14, 0.08, 0.1, headlightAmber);
  // Ribbed dump bed + ochre hazard side stripes
  frontierHaulTruck.addBeveledBox(0, 0.66, -0.46, 1.12, 0.58, 1.24, 0.04, steelMat);
  frontierHaulTruck.addBox(0, 0.84, -0.46, 0.94, 0.26, 1.08, rubberHub);
  for (let i = 0; i < 4; i++) {
    const bz = -0.88 + i * 0.28;
    frontierHaulTruck.addBox(-0.57, 0.76, bz, 0.04, 0.16, 0.14, { ...hazardOchre, rot: [0.35, 0, 0] });
    frontierHaulTruck.addBox(0.57, 0.76, bz, 0.04, 0.16, 0.14, { ...hazardOchre, rot: [0.35, 0, 0] });
  }

  // 9. dustDevilVortex: Swirling funnel of unlit tilted dust bands & debris flecks
  const dustDevilVortex = new MeshBuilder();
  for (let i = 0; i < 5; i++) {
    const y = 0.2 + i * 0.42;
    const rBot = 0.24 + i * 0.12;
    const rTop = 0.32 + i * 0.14;
    const mat = i % 2 === 0 ? woodLight : dustWarm;
    dustDevilVortex.addPrism((i % 2 === 0 ? 1 : -1) * 0.06, y, (i % 3 === 0 ? 1 : -1) * 0.05, 7, rTop, rBot, 0.26, {
      ...mat,
      capTop: false,
      capBottom: false,
      rot: [0.08 * (i % 2 === 0 ? 1 : -1), i * 0.65, 0.08],
    });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const r = 0.55 + i * 0.12;
    dustDevilVortex.addBox(Math.cos(a) * r, 0.55 + i * 0.45, Math.sin(a) * r, 0.12, 0.08, 0.12, {
      ...tyreRubber,
      rot: [0.4, a, 0.3],
    });
  }

  // 10. ashMothSwarm: Swirling cloud of stylized V-wing origami ash moths
  const ashMothSwarm = new MeshBuilder();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 * 1.5;
    const rad = 0.25 + (i % 3) * 0.24;
    const mx = Math.cos(a) * rad;
    const my = 0.85 + i * 0.14;
    const mz = Math.sin(a) * rad;
    const wingMat = i % 3 === 0 ? tarpChalk : i % 2 === 0 ? woodLight : tyreRubber;
    const sub = new MeshBuilder();
    sub.addBox(0, 0, 0, 0.04, 0.03, 0.14, tyreRubber);
    sub.addBox(-0.08, 0.03, 0, 0.14, 0.018, 0.12, { ...wingMat, rot: [0, 0, 0.42] });
    sub.addBox(0.08, 0.03, 0, 0.14, 0.018, 0.12, { ...wingMat, rot: [0, 0, -0.42] });
    ashMothSwarm.merge(sub, mx, my, mz, 0.15, a + Math.PI * 0.5, 0);
  }

  return {
    barrelCluster: wrap('barrelCluster', barrelCluster),
    tyreStack: wrap('tyreStack', tyreStack),
    coneRow: wrap('coneRow', coneRow),
    cableSpool: wrap('cableSpool', cableSpool),
    palletStack: wrap('palletStack', palletStack),
    tarpedCargo: wrap('tarpedCargo', tarpedCargo),
    scavengerDroneFlock: wrap('scavengerDroneFlock', scavengerDroneFlock),
    frontierHaulTruck: wrap('frontierHaulTruck', frontierHaulTruck),
    dustDevilVortex: wrap('dustDevilVortex', dustDevilVortex),
    ashMothSwarm: wrap('ashMothSwarm', ashMothSwarm),
  };
}
