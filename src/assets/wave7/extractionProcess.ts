/**
 * Wave 7 Extraction & Process Frontier Prop Models (#68):
 *   - refineryColumnCluster
 *   - sphericalTank
 *   - pumpHouse
 *   - pipelineStraight
 *   - pipelineElbow
 *   - pipelineExpansionLoop
 *   - quarryCrusher
 *   - conveyorRun
 *   - mineHeadframe
 *   - outfallWeir
 *
 * Built from `docs/references/ref_w7_extraction_process_{day,night}.png` using strictly
 * `PALETTE` colors and the 14-float MeshBuilder pipeline.
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const EXTRACTION_PROCESS_PROP_STATS: Record<string, Wave7CityPropStat> = {
  refineryColumnCluster: { hp: 280, radius: 1.85, footprint: 1, explosive: true, kind: 'urban', nonBuilding: true },
  sphericalTank: { hp: 230, radius: 1.75, footprint: 1, explosive: true, kind: 'urban', nonBuilding: true },
  pumpHouse: { hp: 245, radius: 1.7, footprint: 1, explosive: true, kind: 'urban', nonBuilding: true },
  pipelineStraight: { hp: 165, radius: 1.35, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  pipelineElbow: { hp: 165, radius: 1.35, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  pipelineExpansionLoop: { hp: 175, radius: 1.45, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  quarryCrusher: { hp: 270, radius: 1.85, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  conveyorRun: { hp: 150, radius: 1.5, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  mineHeadframe: { hp: 250, radius: 1.5, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  outfallWeir: { hp: 260, radius: 1.65, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
};

export const EXTRACTION_PROCESS_PROP_SPECS = EXTRACTION_PROCESS_PROP_STATS;

export const EXTRACTION_PROCESS_NON_BUILDING_PROP_TYPES: string[] = Object.keys(EXTRACTION_PROCESS_PROP_STATS);
export { EXTRACTION_PROCESS_PASSABLE_PROP_TYPES } from '../passablePropTypes.js';
export const EXTRACTION_PROCESS_NON_SHADOW_PROP_TYPES: string[] = [];
export const EXTRACTION_PROCESS_RECOLORABLE_PROP_TYPES: string[] = [];

export const EXTRACTION_PROCESS_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  refineryColumnCluster: { r: 1.0, g: 0.5, b: 0.16, rad: 14.0, y: 4.5, intensity: 1.05 },
  sphericalTank: { r: 1.0, g: 0.84, b: 0.28, rad: 9.0, y: 2.3, intensity: 0.68 },
  pumpHouse: { r: 0.28, g: 0.92, b: 1.0, rad: 10.5, y: 1.5, intensity: 0.82 },
  pipelineStraight: { r: 1.0, g: 0.84, b: 0.24, rad: 6.5, y: 0.85, intensity: 0.45 },
  pipelineElbow: { r: 1.0, g: 0.84, b: 0.24, rad: 6.5, y: 0.85, intensity: 0.45 },
  pipelineExpansionLoop: { r: 1.0, g: 0.84, b: 0.24, rad: 7.5, y: 0.85, intensity: 0.52 },
  quarryCrusher: { r: 1.0, g: 0.84, b: 0.24, rad: 11.0, y: 2.5, intensity: 0.84 },
  conveyorRun: { r: 1.0, g: 0.84, b: 0.28, rad: 7.5, y: 1.2, intensity: 0.5 },
  mineHeadframe: { r: 1.0, g: 0.58, b: 0.22, rad: 9.5, y: 3.7, intensity: 0.65 },
  outfallWeir: { r: 0.52, g: 0.96, b: 0.36, rad: 10.5, y: 0.9, intensity: 0.85 },
};

export const EXTRACTION_PROCESS_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  refineryColumnCluster: [{ x: -0.45, y: 1.02, z: 0.98, w: 0.52, h: 0.28, yaw: 0, slotType: 'hazard' }],
  sphericalTank: [{ x: 0, y: 0.92, z: 1.02, w: 0.48, h: 0.28, yaw: 0, slotType: 'hazard' }],
  pumpHouse: [{ x: 0, y: 1.18, z: 0.88, w: 0.92, h: 0.24, yaw: 0, slotType: 'hazard' }],
  pipelineStraight: [{ x: 0, y: 0.72, z: 0.3, w: 0.42, h: 0.22, yaw: 0, slotType: 'hazard' }],
  pipelineElbow: [{ x: -0.22, y: 0.72, z: 0.26, w: 0.4, h: 0.22, yaw: 0, slotType: 'hazard' }],
  pipelineExpansionLoop: [{ x: 0, y: 0.72, z: 0.94, w: 0.46, h: 0.22, yaw: 0, slotType: 'hazard' }],
  quarryCrusher: [{ x: 0, y: 1.08, z: 0.94, w: 0.68, h: 0.26, yaw: 0, slotType: 'hazard' }],
  conveyorRun: [{ x: 0, y: 0.78, z: 0.38, w: 0.44, h: 0.2, yaw: 0, slotType: 'hazard' }],
  mineHeadframe: [{ x: 0, y: 0.72, z: 0.56, w: 0.52, h: 0.24, yaw: 0, slotType: 'hazard' }],
  outfallWeir: [{ x: 0, y: 1.28, z: -0.04, w: 0.72, h: 0.22, yaw: 0, slotType: 'hazard' }],
};

export function buildExtractionProcessProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const flareOrange: MaterialDef = {
    color: PALETTE.fx.explosionOrange,
    specHatch: 0.4,
    emissive: 1.45,
    factionMask: 0.0,
  };
  const solarAmber: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.45,
    emissive: 1.35,
    factionMask: 0.0,
  };
  const industrialAmber: MaterialDef = {
    color: PALETTE.factions.ironbloom.secondary,
    specHatch: 0.35,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const acidWeir: MaterialDef = {
    color: PALETTE.terrain.seep,
    specHatch: 0.45,
    emissive: 1.25,
    factionMask: 0.0,
    blinkMode: 5,
  };
  const acidMint: MaterialDef = {
    color: PALETTE.terrain.seepMint,
    specHatch: 0.5,
    emissive: 1.4,
    factionMask: 0.0,
    blinkMode: 5,
  };
  const valveIndicatorAmber: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.5,
    emissive: 1.4,
    factionMask: 0.0,
    blinkMode: 4,
  };
  const pipelinePulseCyan: MaterialDef = {
    color: PALETTE.vitrix.voltaicMid,
    specHatch: 0.6,
    emissive: 1.35,
    factionMask: 0.0,
    blinkMode: 5,
  };

  // 1. refineryColumnCluster: Fractionating towers, catwalk rings, overhead pipe & roaring flare stack
  const refineryColumnCluster = new MeshBuilder();
  refineryColumnCluster.addBox(0, 0.08, 0, 2.75, 0.16, 2.55, M.concrete);
  const columns: Array<[number, number, number, number, number]> = [
    [-0.36, -0.34, 0.44, 3.25, 1],
    [-0.64, 0.46, 0.32, 2.35, 1],
    [0.24, 0.36, 0.34, 2.55, 0],
  ];
  for (const [cx, cz, cr, ch, bands] of columns) {
    refineryColumnCluster.addCylinder(cx, 0.16 + ch * 0.5, cz, cr, cr, ch, 8, M.gunmetal);
    refineryColumnCluster.addCylinder(cx, 0.16 + ch + 0.1, cz, cr * 0.62, cr, 0.2, 8, M.steel);
    refineryColumnCluster.addCylinder(cx, 0.16 + ch * 0.35, cz, cr * 1.07, cr * 1.07, 0.22, 8, M.rust);
    if (bands) {
      refineryColumnCluster.addCylinder(cx, 0.16 + ch * 0.72, cz, cr * 1.14, cr * 1.14, 0.08, 8, M.steel);
    }
  }
  // Overhead transfer piping
  refineryColumnCluster.addPipe(
    [
      [-0.36, 2.85, -0.34],
      [0.24, 2.85, 0.36],
      [0.95, 2.85, 0.52],
    ],
    0.07,
    5,
    M.steel
  );
  // Tall flare stack + orange/amber flame crown
  refineryColumnCluster.addCylinder(0.95, 2.08, 0.52, 0.1, 0.2, 3.84, 6, M.steel);
  refineryColumnCluster.addCylinder(0.95, 4.04, 0.52, 0.18, 0.12, 0.18, 6, M.rust);
  refineryColumnCluster.addCone(0.95, 4.44, 0.52, 0.2, 0.62, 5, flareOrange);
  refineryColumnCluster.addCone(0.95, 4.38, 0.52, 0.11, 0.42, 4, M.amberGlow);

  // 2. sphericalTank: Pressurized Horton sphere on 6 steel legs with equatorial amber belt & ladder
  const sphericalTank = new MeshBuilder();
  sphericalTank.addBox(0, 0.07, 0, 2.45, 0.14, 2.45, M.concrete);
  // Faceted sphere built from 4 stacked octagonal rings
  sphericalTank.addPrism(0, 1.38, 0, 8, 0.86, 0.44, 0.42, M.rust);
  sphericalTank.addPrism(0, 1.78, 0, 8, 1.04, 0.86, 0.38, M.gunmetal);
  sphericalTank.addPrism(0, 2.06, 0, 8, 1.08, 1.08, 0.22, industrialAmber);
  sphericalTank.addPrism(0, 2.36, 0, 8, 0.84, 1.04, 0.38, M.gunmetal);
  sphericalTank.addPrism(0, 2.72, 0, 8, 0.42, 0.84, 0.34, M.rust);
  sphericalTank.addCylinder(0, 2.96, 0, 0.26, 0.32, 0.16, 6, M.steel);
  // 6 vertical support legs + perimeter footings
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lx = Math.cos(a) * 0.96;
    const lz = Math.sin(a) * 0.96;
    sphericalTank.addBox(lx, 0.94, lz, 0.14, 1.62, 0.14, M.steel);
    sphericalTank.addBox(lx, 0.18, lz, 0.24, 0.14, 0.24, M.pad);
  }
  // Access ladder + side pressure gauge pipe
  sphericalTank.addBox(0.36, 1.56, 1.06, 0.26, 2.75, 0.08, M.steel);
  sphericalTank.addPipe(
    [
      [0.98, 2.04, 0],
      [1.26, 2.04, 0],
    ],
    0.07,
    5,
    M.steel
  );
  sphericalTank.addBox(1.28, 2.22, 0, 0.14, 0.2, 0.2, valveIndicatorAmber);

  // 3. pumpHouse: Corrugated industrial pump station with arched twin pipe manifolds & cyan/amber lamps
  const pumpHouse = new MeshBuilder();
  pumpHouse.addBox(0, 0.08, 0, 2.6, 0.16, 2.1, M.concrete);
  pumpHouse.addBox(0, 0.34, 0, 2.28, 0.36, 1.66, M.rust);
  pumpHouse.addBox(0, 0.98, 0, 2.24, 0.92, 1.62, M.gunmetal);
  // Pitched gabled roof (4-sided prism oriented as ridge along X)
  pumpHouse.addPrism(0, 1.68, 0, 3, 1.0, 1.0, 2.34, {
    axis: 'x',
    angleOffset: Math.PI / 6,
    aspectX: 0.45,
    aspectZ: 0.92,
    ...M.pad,
  });
  // Front & side intake/discharge pipe manifolds
  for (const px of [-0.52, 0.48]) {
    pumpHouse.addPipe(
      [
        [px, 0.62, 0.78],
        [px, 0.62, 1.08],
        [px, 0.12, 1.12],
      ],
      0.11,
      5,
      M.steel
    );
  }
  for (const pz of [-0.32, 0.32]) {
    pumpHouse.addPipe(
      [
        [-1.08, 0.62, pz],
        [-1.34, 0.62, pz],
        [-1.38, 0.12, pz],
      ],
      0.1,
      5,
      M.steel
    );
  }
  // Glowing cyan corner floodlights + amber status bar
  pumpHouse.addBox(0, 1.18, 0.84, 0.96, 0.14, 0.05, valveIndicatorAmber);
  pumpHouse.addBox(-0.96, 1.08, 0.84, 0.16, 0.24, 0.08, M.cyanGlow);
  pumpHouse.addBox(0.96, 1.08, 0.84, 0.16, 0.24, 0.08, M.cyanGlow);

  // 4. pipelineStraight: Full-tile (3.0 unit) horizontal pipe run along local X on twin saddle cradles
  const pipelineStraight = new MeshBuilder();
  for (const sx of [-0.95, 0.95]) {
    pipelineStraight.addBox(sx, 0.1, 0, 0.3, 0.2, 0.94, M.concrete);
    pipelineStraight.addBox(sx, 0.38, 0, 0.16, 0.42, 0.72, M.steel);
  }
  pipelineStraight.addCylinder(0, 0.72, 0, 0.22, 0.22, 3.0, 8, { axis: 'x', ...M.gunmetal });
  pipelineStraight.addBox(0, 0.95, 0, 2.86, 0.04, 0.08, pipelinePulseCyan);
  for (const fx of [-0.95, 0.95]) {
    pipelineStraight.addCylinder(fx, 0.72, 0, 0.27, 0.27, 0.12, 8, { axis: 'x', ...M.rust });
    pipelineStraight.addBox(fx, 0.46, 0.38, 0.12, 0.08, 0.06, valveIndicatorAmber);
  }

  // 5. pipelineElbow: 90-degree elbow (-X to +Z) + ground anchor pedestal & flange collars
  const pipelineElbow = new MeshBuilder();
  pipelineElbow.addBox(-0.95, 0.1, 0, 0.3, 0.2, 0.86, M.concrete);
  pipelineElbow.addBox(-0.95, 0.38, 0, 0.16, 0.42, 0.68, M.steel);
  pipelineElbow.addBox(0, 0.1, 0.95, 0.86, 0.2, 0.3, M.concrete);
  pipelineElbow.addBox(0, 0.38, 0.95, 0.68, 0.42, 0.16, M.steel);
  pipelineElbow.addBox(0, 0.1, 0, 0.62, 0.2, 0.62, M.concrete);
  pipelineElbow.addCylinder(0, 0.42, 0, 0.22, 0.24, 0.56, 8, M.steel);
  pipelineElbow.addPipe(
    [
      [-1.5, 0.72, 0],
      [-0.45, 0.72, 0],
      [-0.08, 0.72, 0.08],
      [0, 0.72, 0.45],
      [0, 0.72, 1.5],
    ],
    0.22,
    8,
    M.gunmetal
  );
  pipelineElbow.addCylinder(-0.95, 0.72, 0, 0.27, 0.27, 0.12, 8, { axis: 'x', ...M.rust });
  pipelineElbow.addCylinder(0, 0.72, 0.95, 0.27, 0.27, 0.12, 8, { axis: 'z', ...M.rust });
  pipelineElbow.addBox(-0.75, 0.95, 0, 1.35, 0.04, 0.07, pipelinePulseCyan);
  pipelineElbow.addBox(0, 0.95, 0.75, 0.07, 0.04, 1.35, pipelinePulseCyan);
  pipelineElbow.addBox(0, 0.88, 0, 0.18, 0.12, 0.18, valveIndicatorAmber);

  // 6. pipelineExpansionLoop: Horizontal thermal U-loop connecting [-1.5, 0.72, 0] to [+1.5, 0.72, 0]
  const pipelineExpansionLoop = new MeshBuilder();
  for (const [px, pz] of [
    [-1.08, 0],
    [-0.44, 0.72],
    [0.44, 0.72],
    [1.08, 0],
  ]) {
    pipelineExpansionLoop.addBox(px, 0.1, pz, 0.34, 0.2, 0.52, M.concrete);
    pipelineExpansionLoop.addBox(px, 0.38, pz, 0.18, 0.42, 0.38, M.steel);
  }
  pipelineExpansionLoop.addPipe(
    [
      [-1.5, 0.72, 0],
      [-0.96, 0.72, 0],
      [-0.48, 0.72, 0.72],
      [0.48, 0.72, 0.72],
      [0.96, 0.72, 0],
      [1.5, 0.72, 0],
    ],
    0.2,
    8,
    M.gunmetal
  );
  for (const [fx, fz] of [
    [-1.08, 0],
    [1.08, 0],
    [0, 0.72],
  ]) {
    pipelineExpansionLoop.addCylinder(fx, 0.72, fz, 0.25, 0.25, 0.12, 8, { axis: 'x', ...M.rust });
  }
  pipelineExpansionLoop.addBox(0, 0.93, 0.72, 0.96, 0.04, 0.07, pipelinePulseCyan);
  pipelineExpansionLoop.addBox(0, 0.48, 0.88, 0.28, 0.08, 0.06, valveIndicatorAmber);

  // 7. quarryCrusher: Stepped ore-processing housing topped with flared steel hopper & rim beacons
  const quarryCrusher = new MeshBuilder();
  quarryCrusher.addBox(0, 0.1, 0, 2.65, 0.2, 2.35, M.concrete);
  quarryCrusher.addBox(0, 0.56, 0, 2.25, 0.72, 1.85, M.steel);
  quarryCrusher.addBox(0, 0.44, 0.94, 1.85, 0.38, 0.1, M.rust);
  quarryCrusher.addBox(0, 1.24, -0.08, 1.68, 0.64, 1.48, M.gunmetal);
  quarryCrusher.addBox(0, 1.18, 0.7, 1.24, 0.14, 0.12, industrialAmber);
  // Flared pyramidal ore hopper + dark throat
  quarryCrusher.addPrism(0, 2.02, -0.08, 4, 1.18, 0.78, 0.92, M.gunmetal);
  quarryCrusher.addPrism(0, 2.45, -0.08, 4, 0.92, 0.56, 0.14, M.recess);
  // 4 corner hopper rim work beacons
  for (const sx of [-0.74, 0.74]) {
    for (const sz of [-0.82, 0.66]) {
      quarryCrusher.addBox(sx, 2.54, sz, 0.14, 0.18, 0.14, solarAmber);
    }
  }

  // 8. conveyorRun: Elevated inclined ore conveyor truss & cleated belt on 3 steel trestle bents
  const conveyorRun = new MeshBuilder();
  const beltTilt = -0.22;
  // 3 trestle support bents stepped along X
  for (const [bx, bh] of [
    [-0.98, 1.24],
    [0, 1.02],
    [0.98, 0.8],
  ]) {
    conveyorRun.addBox(bx, 0.08, 0, 0.24, 0.16, 0.86, M.concrete);
    for (const sz of [-0.3, 0.3]) {
      conveyorRun.addBox(bx, 0.16 + bh * 0.5, sz, 0.1, bh, 0.1, M.steel);
    }
    conveyorRun.addBox(bx, 0.16 + bh * 0.86, 0, 0.12, 0.1, 0.68, M.gunmetal);
  }
  // Inclined conveyor deck + belt + cleats
  const deck = new MeshBuilder();
  deck.addBox(0, 0, 0, 2.86, 0.22, 0.72, M.steel);
  deck.addBox(0, 0.13, 0, 2.8, 0.08, 0.52, M.asphalt);
  for (const cx of [-1.0, -0.5, 0, 0.5, 1.0]) {
    deck.addBox(cx, 0.18, 0, 0.06, 0.04, 0.5, M.gunmetal);
  }
  deck.addCylinder(1.42, 0.04, 0, 0.14, 0.14, 0.64, 6, { axis: 'z', ...M.rust });
  deck.addBox(0, -0.02, 0.38, 0.52, 0.08, 0.04, solarAmber);
  conveyorRun.merge(deck, 0, 1.18, 0, 0, 0, beltTilt);

  // 9. mineHeadframe: Tapered steel lattice A-frame hoist tower with top sheave wheel
  const mineHeadframe = new MeshBuilder();
  mineHeadframe.addBox(0, 0.08, 0, 1.85, 0.16, 1.85, M.concrete);
  for (const sx of [-0.62, 0.62]) {
    for (const sz of [-0.56, 0.56]) {
      mineHeadframe.addPipe(
        [
          [sx, 0.16, sz],
          [sx * 0.34, 3.25, sz * 0.38],
        ],
        0.07,
        4,
        M.steel
      );
    }
    // Diagonal backstay brace legs
    mineHeadframe.addPipe(
      [
        [sx * 0.45, 2.45, -0.3],
        [sx * 0.85, 0.16, -1.05],
      ],
      0.06,
      4,
      M.gunmetal
    );
  }
  for (const [hy, hw] of [
    [1.15, 0.98],
    [2.15, 0.74],
    [3.15, 0.56],
  ]) {
    mineHeadframe.addBox(0, hy, 0, hw, 0.1, hw * 0.86, M.gunmetal);
  }
  // Top hoist sheave wheel + warning beacon
  mineHeadframe.addCylinder(0, 3.58, 0, 0.36, 0.36, 0.14, 8, { axis: 'x', ...M.gunmetal });
  mineHeadframe.addCylinder(0, 3.58, 0, 0.14, 0.14, 0.22, 6, { axis: 'x', ...M.steel });
  mineHeadframe.addBox(0, 3.3, 0.3, 0.14, 0.12, 0.12, solarAmber);

  // 10. outfallWeir: Stepped concrete retaining channel with luminous chartreuse acid-seep cascade
  const outfallWeir = new MeshBuilder();
  outfallWeir.addBox(0, 0.08, 0.24, 2.6, 0.16, 2.15, M.concrete);
  // Stepped left/right retaining wing walls
  for (const sx of [-1.02, 1.02]) {
    outfallWeir.addBox(sx, 0.56, -0.52, 0.52, 0.96, 0.72, M.concrete);
    outfallWeir.addBox(sx, 0.42, 0.14, 0.5, 0.68, 0.64, M.pad);
    outfallWeir.addBox(sx, 0.26, 0.76, 0.48, 0.36, 0.6, M.concrete);
  }
  // Weir headwall + steel sluice gate frame
  outfallWeir.addBox(0, 0.64, -0.58, 1.56, 1.12, 0.48, M.pad);
  outfallWeir.addBox(0, 0.96, -0.26, 1.38, 0.54, 0.16, M.steel);
  // Glowing acid-seep waterfall lip + apron pool
  outfallWeir.addBox(0, 0.66, -0.18, 1.32, 0.14, 0.22, acidMint);
  outfallWeir.addBox(0, 0.38, 0.04, 1.32, 0.56, 0.2, { ...acidWeir, rot: [0.32, 0, 0] });
  outfallWeir.addBox(0, 0.18, 0.72, 1.48, 0.08, 1.24, acidWeir);
  outfallWeir.addBox(0, 0.2, 0.42, 1.18, 0.06, 0.38, acidMint);

  return {
    refineryColumnCluster: wrap('refineryColumnCluster', refineryColumnCluster),
    sphericalTank: wrap('sphericalTank', sphericalTank),
    pumpHouse: wrap('pumpHouse', pumpHouse),
    pipelineStraight: wrap('pipelineStraight', pipelineStraight),
    pipelineElbow: wrap('pipelineElbow', pipelineElbow),
    pipelineExpansionLoop: wrap('pipelineExpansionLoop', pipelineExpansionLoop),
    quarryCrusher: wrap('quarryCrusher', quarryCrusher),
    conveyorRun: wrap('conveyorRun', conveyorRun),
    mineHeadframe: wrap('mineHeadframe', mineHeadframe),
    outfallWeir: wrap('outfallWeir', outfallWeir),
  };
}
