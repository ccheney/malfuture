/**
 * Procedural 3D model library for MALFUTURE (Moebius / Ligne-Claire Cyberpunk RTS).
 * All player structures come from the native-scale faction catalogs.
 * Every mesh uses the 14-float flat-shaded comic vertex layout from MeshBuilder.
 */

import { workAhead } from '../engine/workAhead.js';
import { detailExpansion } from './environment/expansion.js';
import { buildSalvageNode, buildScrapPile } from './environment/sites/salvage.js';
import { reef, mineralSpring, recoveryCache } from './environment/resources.js';
import { detailTraffic } from './environment/traffic.js';
import { createEnvironment, measureLotRadii } from './environment/catalog.js';
import { buildHeavyDrones } from './logisticsDrones.js';
import { buildSwarmDrone } from './swarmDrone.js';
import { MeshBuilder } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';
import type { RGB } from './palette.js';
import { buildFactionUnits } from './factionUnits.js';
import { buildExpansionModels } from './expansionModels.js';
import { buildWave2Features } from './wave2Models.js';
import { buildWave7CityProps } from './cityPropsWave7.js';
import { buildNativeFactionBuildings } from './buildings/index.js';
import { buildFactionPropModels } from './factionPropModels.js';
import { createCourierModels } from './campaign/couriers.js';
import { createHomeWorks } from './campaign/homeWorks.js';
import { installDistrictLibrary } from './campaign/districtLibrary.js';
import { createDistrictModels } from './campaign/districtModels.js';
import { createLegendModels } from './campaign/legends.js';
import { buildRoadHome } from './campaign/homes/rustborn.js';
import { buildQuarryLoader } from './campaign/quarryLoader.js';
import { buildShiftBus } from './campaign/shiftBuses.js';
import { createCampaignProps } from './campaign/props.js';

export type Vec3Tuple = [number, number, number];

export type MaterialDef = {
  color: RGB;
  specHatch: number;
  emissive: number;
  factionMask: number;
  blinkMode?: number;
};

export interface MaterialMap extends Record<string, MaterialDef> {
  pad: MaterialDef;
  concrete: MaterialDef;
  asphalt: MaterialDef;
  cliff: MaterialDef;
  sandstone: MaterialDef;
  terracotta: MaterialDef;
  megacity: MaterialDef;
  gunmetal: MaterialDef;
  steel: MaterialDef;
  chalk: MaterialDef;
  rust: MaterialDef;
  recess: MaterialDef;
  faction1: MaterialDef;
  faction2: MaterialDef;
  faction1Matte: MaterialDef;
  faction2Matte: MaterialDef;
  cyanGlow: MaterialDef;
  cyanSoft: MaterialDef;
  greenGlow: MaterialDef;
  greenMid: MaterialDef;
  amberGlow: MaterialDef;
  neonRed: MaterialDef;
  redNeon: MaterialDef;
  yellowScreen: MaterialDef;
  bark: MaterialDef;
  foliageSun: MaterialDef;
  foliageOlive: MaterialDef;
  foliageMid: MaterialDef;
  foliageDeep: MaterialDef;
  mossDark: MaterialDef;
  mossMid: MaterialDef;
  basalt: MaterialDef;
  copper: MaterialDef;
  sporeCap: MaterialDef;
  slagGlow: MaterialDef;
  cityHull: MaterialDef;
  cityHullMatte: MaterialDef;
  cityTrim: MaterialDef;
  cityNeonA: MaterialDef;
  cityNeonB: MaterialDef;
}

export interface MeshBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface CpuMesh {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  triangleCount: number;
  bounds?: MeshBounds;
}

export interface ModelPart<TMesh = CpuMesh> {
  mesh: TMesh;
  pivot: Vec3Tuple;
  parent: string | null;
  material?: MaterialDef;
  /** Inclusive architectural stages for machinery attached to an upgrade. */
  minTier?: number;
  maxTier?: number;
  footContact?: Float32Array;
  wheelRadius?: number;
  retract?: number;
  feedPath?: import('./units/feed.js').FeedPath;
}

export type SmokeAnchorTuple = Vec3Tuple | [number, number, number, number];

export interface ModelDef<TMesh = CpuMesh> {
  id: string;
  parts: Record<string, ModelPart<TMesh>>;
  mesh: TMesh | null;
  bounds?: MeshBounds;
  radius?: number;
  lotRadius?: number;
  faction?: string;
  w?: number;
  h?: number;
  smokeAnchors?: SmokeAnchorTuple[];
  nativeScale?: boolean;
  feedPath?: import('./units/feed.js').FeedPath;
  [key: string]: unknown;
}

export type ModelMap<TMesh = CpuMesh> = Record<string, ModelDef<TMesh>>;
export type FactionModelMap<TMesh = CpuMesh> = Record<string, ModelMap<TMesh>>;

export interface ModelLibrary<TMesh = CpuMesh> {
  buildings: ModelMap<TMesh>;
  units: ModelMap<TMesh>;
  buildingsByFaction: FactionModelMap<TMesh>;
  unitsByFaction: FactionModelMap<TMesh>;
  crystals: ModelMap<TMesh>;
  props: ModelMap<TMesh>;
  scenery?: ModelMap<TMesh>;
  ambient: ModelMap<TMesh>;
  debris: ModelMap<TMesh>;
  expansion: ModelMap<TMesh>;
  features: ModelMap<TMesh>;
  wave2: ModelMap<TMesh>;
}

export interface ModelFactoryHelpers {
  MeshBuilder: typeof MeshBuilder;
  M: MaterialMap;
  makePart: (
    builder: MeshBuilder,
    pivot?: Vec3Tuple,
    parent?: string | null,
    material?: MaterialDef
  ) => ModelPart<CpuMesh>;
  makeModel: (
    id: string,
    parts: Record<string, ModelPart<CpuMesh>>,
    extra?: Record<string, unknown>
  ) => ModelDef<CpuMesh>;
}

export type LatticeLegOptions = MaterialDef & {
  postSize?: number;
  braceRadius?: number;
};

export interface FactionBuildingHelpers extends ModelFactoryHelpers {
  addConcretePad: (mb: MeshBuilder, wTiles: number, hTiles: number) => number;
  addRoofRailing: (
    mb: MeshBuilder,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    height?: number,
    mat?: MaterialDef
  ) => void;
  addSlitWindow: (
    mb: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    glowMat?: MaterialDef,
    rotY?: number
  ) => void;
  addPipeBundle: (
    mb: MeshBuilder,
    x: number,
    yStart: number,
    yEnd: number,
    z: number,
    count?: number,
    radius?: number,
    spacing?: number,
    axis?: 'x' | 'z',
    mat?: MaterialDef
  ) => void;
  addLatticeLeg: (
    mb: MeshBuilder,
    x: number,
    z: number,
    baseY: number,
    topY: number,
    span: number,
    opts: LatticeLegOptions
  ) => void;
  addCantileverCabin: (
    mb: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    cabinMat?: MaterialDef,
    windowMat?: MaterialDef,
    facing?: '+z' | '-z' | '+x' | '-x'
  ) => void;
  addPadMossCorners: (
    mb: MeshBuilder,
    wTiles: number,
    hTiles: number,
    y0: number,
    seed?: number,
    corners?: Array<[number, number, number]> | null
  ) => void;
}

export interface ScaleEnhanceHelpers {
  MeshBuilder?: typeof MeshBuilder;
  M?: Partial<MaterialMap>;
  addConcretePad?: ((mb: MeshBuilder, wTiles: number, hTiles: number) => number) | null;
  makePart?: ModelFactoryHelpers['makePart'];
  makeModel?: ModelFactoryHelpers['makeModel'];
}

export interface FoliageClusterOptions {
  seed?: number;
  puffCount?: number;
  squash?: number;
}

const M: MaterialMap = {
  pad: { color: PALETTE.terrain.concreteLight, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  concrete: { color: PALETTE.terrain.concrete, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  asphalt: { color: PALETTE.terrain.asphalt, specHatch: 0.05, emissive: 0.0, factionMask: 0.0 },
  cliff: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  sandstone: { color: PALETTE.terrain.sandstone, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  terracotta: { color: PALETTE.terrain.dirt, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  megacity: { color: PALETTE.terrain.megacity, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  gunmetal: { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  steel: { color: PALETTE.metal.deepSteel, specHatch: 0.78, emissive: 0.0, factionMask: 0.0 },
  chalk: { color: PALETTE.metal.chalk, specHatch: 0.25, emissive: 0.0, factionMask: 0.0 },
  rust: { color: PALETTE.metal.rust, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  recess: { color: PALETTE.ink, specHatch: 0.15, emissive: 0.0, factionMask: 0.0 },
  faction1: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.65, emissive: 0.0, factionMask: 1.0 },
  faction2: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.6, emissive: 0.0, factionMask: 2.0 },
  faction1Matte: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.08, emissive: 0.0, factionMask: 1.0 },
  faction2Matte: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.08, emissive: 0.0, factionMask: 2.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.4, factionMask: 0.0 },
  cyanSoft: { color: PALETTE.vitrix.voltaicDeep, specHatch: 0.7, emissive: 0.95, factionMask: 0.0 },
  greenGlow: { color: PALETTE.vitrix.viridianMid, specHatch: 0.75, emissive: 0.78, factionMask: 0.0 },
  greenMid: { color: PALETTE.vitrix.viridianDeep, specHatch: 0.75, emissive: 0.45, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.6, emissive: 1.35, factionMask: 0.0 },
  neonRed: { color: PALETTE.fx.attackRed, specHatch: 0.5, emissive: 1.45, factionMask: 0.0 },
  redNeon: { color: hexToRgb('#ff4838'), specHatch: 0.4, emissive: 1.1, factionMask: 0.0 },
  yellowScreen: { color: hexToRgb('#ffe866'), specHatch: 0.35, emissive: 0.95, factionMask: 0.0 },
  bark: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageSun: { color: PALETTE.foliage.sunlit, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageOlive: { color: PALETTE.foliage.olive, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageMid: { color: PALETTE.foliage.mid, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageDeep: { color: PALETTE.foliage.deep, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  mossDark: { color: hexToRgb('#2a452b'), specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  mossMid: { color: hexToRgb('#466e38'), specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  basalt: { color: hexToRgb('#262d36'), specHatch: 0.18, emissive: 0.0, factionMask: 0.0 },
  copper: { color: hexToRgb('#c86d42'), specHatch: 0.7, emissive: 0.0, factionMask: 0.0 },
  sporeCap: { color: PALETTE.vitrix.viridianMid, specHatch: 0.4, emissive: 0.68, factionMask: 0.0 },
  slagGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.55, emissive: 0.88, factionMask: 0.0 },
  // Per-instance recolored cyberpunk city building materials (resolved via PROP_INSTANCED_FS)
  cityHull: { color: PALETTE.terrain.megacity, specHatch: 0.48, emissive: 0.0, factionMask: 1.0 },
  cityHullMatte: { color: PALETTE.terrain.concrete, specHatch: 0.12, emissive: 0.0, factionMask: 1.0 },
  cityTrim: { color: PALETTE.metal.deepSteel, specHatch: 0.68, emissive: 0.0, factionMask: 2.0 },
  cityNeonA: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.55, emissive: 1.15, factionMask: 3.0 },
  cityNeonB: { color: hexToRgb('#ffe866'), specHatch: 0.45, emissive: 0.95, factionMask: 4.0 },
};

function scaleBuilder(mb: MeshBuilder, sx: number, sy = sx, sz = sx): MeshBuilder {
  const scaled = new MeshBuilder();
  scaled.merge(mb, 0, 0, 0, 0, 0, 0, sx, sy, sz);
  return scaled;
}

function makePart(
  builder: MeshBuilder,
  pivot: Vec3Tuple = [0, 0, 0],
  parent: string | null = null,
  material?: MaterialDef
): ModelPart<CpuMesh> {
  return material ? { mesh: builder.build(), pivot, parent, material } : { mesh: builder.build(), pivot, parent };
}

function makeModel(
  id: string,
  parts: Record<string, ModelPart<CpuMesh>>,
  extra: Record<string, unknown> = {}
): ModelDef<CpuMesh> {
  return {
    id,
    parts,
    mesh: parts.body ? parts.body.mesh : null,
    ...extra,
  };
}

function buildCrystals(): ModelMap<CpuMesh> {
  const viridian = reef(false),
    voltaic = reef(true),
    seep = mineralSpring();
  return {
    viridian: makeModel('viridian', { body: makePart(viridian) }),
    voltaic: makeModel('voltaic', { body: makePart(voltaic) }),
    seep: makeModel('seep', { body: makePart(seep) }),
  };
}

function buildAmbientModels(): ModelMap<CpuMesh> {
  // 1. hoverCar: Miniature Blade-Runner / cyberpunk spinner flying car (~0.21x0.12x0.48), facing +Z
  const hoverCar = new MeshBuilder();
  hoverCar.addBox(0, 0.02, -0.04, 1.04, 0.28, 2.38, M.cityHull);
  hoverCar.addBox(0, 0.0, 1.06, 0.86, 0.2, 0.56, { ...M.cityHull, rot: [0.12, 0, 0] });
  hoverCar.addBox(0, -0.14, -0.05, 0.82, 0.1, 2.05, M.cityTrim);
  // Tinted spinner canopy & dorsal spine
  hoverCar.addBox(0, 0.2, 0.04, 0.78, 0.22, 1.18, M.recess);
  hoverCar.addBox(0, 0.18, 0.64, 0.7, 0.16, 0.36, { ...M.recess, rot: [0.46, 0, 0] });
  hoverCar.addBox(0, 0.29, -0.12, 0.62, 0.08, 0.92, M.cityTrim);
  // Twin side hover-nacelles, outrigger bridges, swept tail fins & antigrav underside vents
  for (const sx of [-1, 1]) {
    hoverCar.addBox(sx * 0.46, 0.18, -1.02, 0.06, 0.24, 0.44, { ...M.cityTrim, rot: [-0.25, 0, -sx * 0.26] });
    hoverCar.addBox(sx * 0.52, -0.02, 0.02, 0.24, 0.1, 1.56, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.04, 0.68, 0.26, 0.24, 0.76, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.02, -0.68, 0.28, 0.26, 0.86, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.16, 0.68, 0.18, 0.05, 0.52, M.cityNeonA);
    hoverCar.addBox(sx * 0.66, -0.15, -0.68, 0.2, 0.05, 0.58, M.cityNeonA);
    hoverCar.addBox(sx * 0.66, -0.02, -1.13, 0.22, 0.14, 0.09, M.redNeon);
  }
  // Crisp glowing front headlight strip & rear thruster vents (high-readability against skyscrapers)
  hoverCar.addBox(0, 0.01, 1.32, 0.96, 0.11, 0.09, M.cityNeonB);
  hoverCar.addBox(0, -0.05, 1.34, 0.58, 0.06, 0.07, M.cityNeonB);
  hoverCar.addBox(0, 0.02, -1.24, 1.02, 0.16, 0.11, M.redNeon);

  // 2. groundCar: Miniature cyberpunk street coupe/courier (~0.19x0.13x0.42), grounded at y = 0, facing +Z
  const groundCar = new MeshBuilder();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      groundCar.addCylinder(sx * 0.58, 0.19, sz * 0.72, 0.19, 0.19, 0.17, 6, { ...M.recess, axis: 'x' });
    }
    groundCar.addBox(sx * 0.65, 0.22, 0, 0.08, 0.12, 1.14, M.cityTrim);
  }
  groundCar.addBox(0, 0.16, 0, 1.12, 0.13, 2.12, M.recess);
  groundCar.addBox(0, 0.35, -0.02, 1.3, 0.28, 2.24, M.cityHull);
  groundCar.addBox(0, 0.41, 0.72, 1.18, 0.16, 0.8, { ...M.cityHull, rot: [0.18, 0, 0] });
  groundCar.addBox(0, 0.21, 1.14, 1.28, 0.12, 0.18, M.cityTrim);
  groundCar.addBox(0, 0.23, -1.14, 1.28, 0.14, 0.16, M.cityTrim);
  // Windshield recess, coupe greenhouse, fastback louver & rear wing
  groundCar.addBox(0, 0.56, -0.1, 1.0, 0.22, 1.04, M.recess);
  groundCar.addBox(0, 0.55, 0.44, 0.94, 0.2, 0.34, { ...M.recess, rot: [0.62, 0, 0] });
  groundCar.addBox(0, 0.67, -0.16, 0.96, 0.08, 0.82, M.cityHull);
  groundCar.addBox(0, 0.54, -0.74, 1.02, 0.16, 0.5, { ...M.cityTrim, rot: [-0.36, 0, 0] });
  groundCar.addBox(-0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0, 0.61, -1.06, 1.18, 0.05, 0.16, M.cityTrim);
  // Crisp emissive headlights & crimson rear lightbar
  groundCar.addBox(-0.4, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0.4, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0, 0.39, -1.15, 1.18, 0.12, 0.08, M.redNeon);

  // 3. civilian: Miniature Moebius/cyberpunk pedestrian figure (~0.11x0.23x0.09), grounded at y = 0, facing +Z
  const civilian = new MeshBuilder();
  // Dark legs & boots
  civilian.addBox(-0.075, 0.05, 0.02, 0.095, 0.1, 0.16, M.recess);
  civilian.addBox(0.075, 0.05, -0.02, 0.095, 0.1, 0.16, M.recess);
  civilian.addBox(-0.075, 0.22, 0.01, 0.09, 0.28, 0.1, M.recess);
  civilian.addBox(0.075, 0.22, -0.01, 0.09, 0.28, 0.1, M.recess);
  // Colorful cyberpunk trenchcoat / jacket & arms
  civilian.addPrism(0, 0.44, 0, 4, 0.17, 0.22, 0.26, { ...M.cityHull, aspectX: 1.05, aspectZ: 0.78 });
  civilian.addBeveledBox(0, 0.62, 0, 0.34, 0.26, 0.2, 0.04, M.cityHull);
  civilian.addBox(-0.19, 0.56, 0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [-0.14, 0, 0.08] });
  civilian.addBox(0.19, 0.56, -0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [0.14, 0, -0.08] });
  // High collar, courier pack & subtle glowing trim highlight
  civilian.addBeveledBox(0, 0.76, -0.02, 0.24, 0.1, 0.18, 0.02, M.cityTrim);
  civilian.addBeveledBox(0, 0.6, -0.14, 0.22, 0.24, 0.12, 0.02, M.cityTrim);
  civilian.addBox(0, 0.64, -0.205, 0.16, 0.07, 0.03, M.cityNeonA);
  // Head & crisp glowing cyberpunk visor
  civilian.addBeveledBox(0, 0.86, 0.01, 0.18, 0.18, 0.18, 0.04, M.cityTrim);
  civilian.addBox(0, 0.87, 0.095, 0.2, 0.085, 0.05, M.cityNeonA);

  // 4. orbital_booster & orbital_starship: reusable two-stage Super Heavy + Starship stack (+Y)
  const orbitalBooster = new MeshBuilder();
  // Engine bell ring & nozzle cluster
  orbitalBooster.addCylinder(0, 0.17, 0, 0.46, 0.34, 0.34, 10, M.gunmetal);
  orbitalBooster.addCylinder(0, 0.12, 0, 0.34, 0.34, 0.16, 8, M.amberGlow);
  // Stainless Super Heavy fuselage (y = 0.34..2.80)
  orbitalBooster.addCylinder(0, 1.57, 0, 0.43, 0.44, 2.46, 12, M.chalk);
  // Twin dark propellant transfer chines & engine base aerodynamic covers
  for (const sx of [-0.43, 0.43]) {
    orbitalBooster.addBox(sx, 1.48, 0, 0.08, 2.05, 0.14, M.steel);
  }
  // 4 upper waffle grid fins
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    orbitalBooster.addBeveledBox(Math.cos(a) * 0.56, 2.58, Math.sin(a) * 0.56, 0.32, 0.22, 0.08, 0.02, {
      ...M.gunmetal,
      rot: [0, -a, 0],
    });
  }
  // Twin lateral Mechazilla catch pins
  for (const sx of [-0.52, 0.52]) {
    orbitalBooster.addBox(sx, 2.74, 0, 0.18, 0.12, 0.14, M.steel);
  }
  // Vented hot-staging interstage ring (y = 2.80..3.10)
  orbitalBooster.addCylinder(0, 2.95, 0, 0.44, 0.44, 0.3, 12, M.gunmetal);
  orbitalBooster.addCylinder(0, 2.95, 0, 0.455, 0.455, 0.08, 12, M.steel);

  const orbitalStarship = new MeshBuilder();
  // Vacuum Raptor skirt & cyan bell liner (y = 0..0.34)
  orbitalStarship.addCylinder(0, 0.17, 0, 0.42, 0.32, 0.34, 10, M.gunmetal);
  orbitalStarship.addCylinder(0, 0.11, 0, 0.32, 0.32, 0.14, 8, M.cyanGlow);
  // Stainless dorsal body + tapered ogive nosecone (y = 0.34..2.65)
  orbitalStarship.addCylinder(0, 1.095, 0, 0.42, 0.42, 1.51, 12, M.chalk);
  orbitalStarship.addPrism(0, 2.22, 0, 8, 0.04, 0.42, 0.74, M.chalk);
  orbitalStarship.addPrism(0, 2.6, 0, 6, 0.01, 0.1, 0.22, M.cyanGlow);
  // Dark thermal-tile heat-shield belly (+Z face -> faces straight down during +80 deg belly-flop)
  orbitalStarship.addBeveledBox(0, 1.12, 0.38, 0.56, 1.48, 0.14, 0.02, M.recess);
  orbitalStarship.addBeveledBox(0, 2.08, 0.25, 0.38, 0.62, 0.12, 0.02, { ...M.recess, rot: [-0.32, 0, 0] });
  // Twin lateral Mechazilla catch pins under the forward flaps (upper third, LAUNCHPAD_STACK.shipPinY)
  for (const sx of [-0.47, 0.47]) {
    orbitalStarship.addBox(sx, 2.0, 0, 0.24, 0.12, 0.14, M.steel);
  }
  // Dorsal Starshield payload-bay dispenser slot (-Z face)
  orbitalStarship.addBox(0, 1.52, -0.39, 0.38, 0.4, 0.1, M.cyanGlow);
  // Aft & forward delta aero flaps
  for (const sx of [-1, 1]) {
    orbitalStarship.addBeveledBox(sx * 0.54, 0.62, 0.05, 0.32, 0.64, 0.09, 0.02, {
      ...M.gunmetal,
      rot: [0, 0, sx * 0.08],
    });
    orbitalStarship.addBeveledBox(sx * 0.44, 1.98, 0.06, 0.22, 0.42, 0.07, 0.015, {
      ...M.recess,
      rot: [0, 0, sx * 0.28],
    });
  }

  return {
    ...buildHeavyDrones({ MeshBuilder, M, makePart, makeModel }),
    swarmDart: makeModel('swarmDart', { body: makePart(buildSwarmDrone(M, 0)) }),
    swarmKite: makeModel('swarmKite', { body: makePart(buildSwarmDrone(M, 1)) }),
    swarmManta: makeModel('swarmManta', { body: makePart(buildSwarmDrone(M, 2)) }),
    hoverCar: makeModel('hoverCar', { body: makePart(scaleBuilder(hoverCar, 0.132, 0.222, 0.182)) }),
    groundCar: makeModel('groundCar', { body: makePart(scaleBuilder(groundCar, 0.138, 0.178, 0.172)) }),
    civilian: makeModel('civilian', { body: makePart(scaleBuilder(civilian, 0.24, 0.242, 0.25)) }),
    orbital_booster: makeModel('orbital_booster', { body: makePart(orbitalBooster) }),
    orbital_starship: makeModel('orbital_starship', { body: makePart(orbitalStarship) }),
  };
}

function buildDebrisModels(): ModelMap<CpuMesh> {
  // 1. rubbleMound: ~2.4 x 0.56 x 2.4 (y = 0..0.56) low-profile collapsed cyberpunk skyscraper foundation & debris mound (~280 tris)
  const rubbleMound = new MeshBuilder();
  // Low fractured octagonal rubble base & secondary masonry heap
  rubbleMound.addPrism(0, 0.11, 0, 8, 0.78, 1.18, 0.22, M.concrete);
  rubbleMound.addPrism(-0.18, 0.22, 0.1, 6, 0.36, 0.72, 0.24, { ...M.cityHullMatte, rot: [0.06, 0.42, -0.05] });
  // Scorched recessed core depression
  rubbleMound.addBox(0.14, 0.18, -0.14, 0.62, 0.14, 0.56, { ...M.recess, rot: [0.04, 0.28, -0.06] });

  // Tilted fractured concrete floor slabs & crumbled masonry blocks
  rubbleMound.addBox(-0.46, 0.22, 0.32, 0.78, 0.14, 0.64, { ...M.concrete, rot: [0.22, 0.32, -0.18] });
  rubbleMound.addBox(0.42, 0.21, 0.26, 0.74, 0.12, 0.58, { ...M.cityHullMatte, rot: [-0.18, -0.45, 0.24] });
  rubbleMound.addBox(0.24, 0.24, -0.42, 0.82, 0.14, 0.54, { ...M.concrete, rot: [-0.24, 0.22, -0.16] });
  rubbleMound.addBox(-0.38, 0.2, -0.36, 0.68, 0.15, 0.52, { ...M.gunmetal, rot: [0.16, -0.62, 0.2] });
  rubbleMound.addBox(0.02, 0.32, 0.04, 0.66, 0.13, 0.5, { ...M.concrete, rot: [0.2, 0.74, -0.22] });
  rubbleMound.addBox(-0.14, 0.28, -0.18, 0.48, 0.16, 0.42, { ...M.cityHullMatte, rot: [-0.15, 0.18, 0.26] });

  // Outer splintered curb/foundation chunks spanning ~2.4 x 2.4 footprint
  rubbleMound.addBox(-0.92, 0.11, 0.62, 0.48, 0.15, 0.38, { ...M.concrete, rot: [0.06, 0.26, -0.08] });
  rubbleMound.addBox(0.94, 0.11, -0.58, 0.46, 0.14, 0.36, { ...M.concrete, rot: [-0.08, -0.34, 0.06] });
  rubbleMound.addBox(0.66, 0.1, 0.9, 0.42, 0.14, 0.44, { ...M.gunmetal, rot: [0.08, 0.48, 0.05] });
  rubbleMound.addBox(-0.64, 0.1, -0.88, 0.44, 0.14, 0.42, { ...M.concrete, rot: [-0.06, -0.22, -0.08] });

  // Snapped dark-steel rebar girders & charred I-beams jutting diagonally (peaking ~0.56)
  rubbleMound.addBox(-0.24, 0.33, 0.16, 0.09, 0.09, 0.9, { ...M.steel, rot: [0.4, 0.55, 0.12] });
  rubbleMound.addBox(0.28, 0.32, -0.08, 0.08, 0.08, 0.84, { ...M.gunmetal, rot: [-0.44, -0.42, -0.14] });
  rubbleMound.addBox(0.06, 0.34, 0.32, 0.06, 0.06, 0.7, { ...M.steel, rot: [0.46, -0.88, 0.08] });
  rubbleMound.addBox(-0.48, 0.28, -0.12, 0.07, 0.07, 0.68, { ...M.steel, rot: [-0.38, 0.96, 0.16] });
  rubbleMound.addBox(0.56, 0.24, 0.46, 0.08, 0.07, 0.56, { ...M.gunmetal, rot: [0.3, 0.2, -0.18] });

  // Cracked broken neon sign fragment & glowing glass shards tucked in debris
  rubbleMound.addBox(0.46, 0.24, 0.52, 0.36, 0.06, 0.18, { ...M.cityTrim, rot: [0.24, -0.4, 0.16] });
  rubbleMound.addBox(0.46, 0.27, 0.53, 0.26, 0.04, 0.11, { ...M.cityNeonA, rot: [0.24, -0.4, 0.16] });
  rubbleMound.addBox(-0.34, 0.3, -0.26, 0.22, 0.04, 0.09, { ...M.cityNeonA, rot: [-0.2, 0.65, -0.18] });

  // 2. unitWreck: ~0.95 x 0.36 x 1.25 (y = 0..0.36) scorched destroyed vehicle/mech hull wreckage (~180 tris)
  const unitWreck = new MeshBuilder();
  // Scorched under-hull & bent chassis frame
  unitWreck.addBox(0, 0.07, -0.04, 0.68, 0.1, 0.98, { ...M.recess, rot: [0.02, 0.06, -0.03] });
  unitWreck.addBox(-0.04, 0.145, -0.05, 0.64, 0.14, 0.82, { ...M.gunmetal, rot: [0.05, 0.08, -0.09] });
  // Jagged blown-open tilted armor plate & torn side skirt
  unitWreck.addBox(0.14, 0.21, 0.08, 0.46, 0.06, 0.54, { ...M.cityHull, rot: [0.18, -0.22, 0.32] });
  unitWreck.addBox(-0.34, 0.14, 0.1, 0.16, 0.11, 0.64, { ...M.cityTrim, rot: [-0.08, 0.12, -0.24] });
  // Broken tread segment & cracked drive wheels on left/right flanks
  unitWreck.addBox(0.36, 0.095, -0.06, 0.16, 0.14, 0.84, { ...M.recess, rot: [0.04, -0.08, 0.06] });
  unitWreck.addCylinder(-0.35, 0.09, -0.36, 0.09, 0.09, 0.14, 6, { ...M.recess, axis: 'x' });
  unitWreck.addCylinder(0.35, 0.09, 0.34, 0.085, 0.085, 0.14, 6, { ...M.steel, axis: 'x' });
  // Twisted rusted structural beam & cracked turret collar
  unitWreck.addBox(-0.18, 0.18, -0.34, 0.1, 0.08, 0.48, { ...M.rust, rot: [0.22, -0.45, 0.18] });
  unitWreck.addPrism(-0.06, 0.235, -0.06, 6, 0.19, 0.23, 0.12, { ...M.gunmetal, rot: [0.1, 0.3, -0.14] });
  // Snapped cannon barrel stub jutting diagonally forward (extending length to ~1.25, peak ~0.36)
  unitWreck.addCylinder(0.05, 0.265, 0.36, 0.036, 0.046, 0.64, 6, { ...M.steel, axis: 'z', rot: [-0.2, 0.16, 0] });
  // Faint hot ember/slag core inside ruptured engine bay
  unitWreck.addBox(-0.04, 0.19, -0.18, 0.24, 0.05, 0.18, { ...M.redNeon, rot: [0.06, 0.18, -0.08] });

  return {
    rubbleMound: makeModel('rubbleMound', { body: makePart(rubbleMound) }),
    unitWreck: makeModel('unitWreck', { body: makePart(unitWreck) }),
  };
}

export function getBuildingModel<TMesh = CpuMesh>(
  lib: (Partial<ModelLibrary<TMesh>> & { models?: ModelMap<TMesh> }) | null | undefined,
  type: string | null | undefined,
  faction = 'ironbloom'
): ModelDef<TMesh> | null {
  if (!lib || !type) return null;
  const fac = faction || 'ironbloom';
  return (
    lib.buildingsByFaction?.[fac]?.[type] ||
    lib.buildingsByFaction?.ironbloom?.[type] ||
    lib.buildings?.[type] ||
    lib.models?.[type] ||
    null
  );
}

export function getUnitModel<TMesh = CpuMesh>(
  lib: (Partial<ModelLibrary<TMesh>> & { models?: ModelMap<TMesh> }) | null | undefined,
  type: string | null | undefined,
  faction = 'ironbloom'
): ModelDef<TMesh> | null {
  if (!lib || !type) return null;
  const fac = faction || 'ironbloom';
  return (
    lib.unitsByFaction?.[fac]?.[type] ||
    lib.unitsByFaction?.ironbloom?.[type] ||
    lib.units?.[type] ||
    lib.models?.[type] ||
    null
  );
}

function buildWreckagePile(): ModelDef<CpuMesh> {
  const body = new MeshBuilder();
  // Crushed alloy slag base pad grounded at Y = 0
  body.addPrism(0, 0.1, 0, 8, 1.32, 1.56, 0.2, M.asphalt);
  body.addPrism(0.12, 0.24, -0.08, 7, 0.96, 1.24, 0.22, M.rust);

  // Salvaged industrial hull plates & armored bulkhead slabs
  body.addBeveledBox(-0.34, 0.42, 0.22, 0.92, 0.22, 0.68, 0.03, { ...M.gunmetal, rot: [0.16, 0.45, -0.22] });
  body.addBeveledBox(0.42, 0.38, -0.24, 0.78, 0.18, 0.74, 0.03, { ...M.chalk, rot: [-0.2, -0.58, 0.25] });
  body.addBeveledBox(-0.18, 0.56, -0.36, 0.64, 0.16, 0.52, 0.02, { ...M.copper, rot: [0.28, 0.22, 0.18] });

  // Crossed metallic I-beam girders jutting out of the pile
  body.addBox(0.18, 0.68, 0.16, 0.16, 0.16, 1.88, { ...M.steel, rot: [0.42, 0.62, -0.18] });
  body.addBox(-0.28, 0.62, -0.06, 0.14, 0.14, 1.64, { ...M.rust, rot: [-0.34, -0.48, 0.26] });
  body.addBox(0.04, 0.52, 0.34, 1.42, 0.12, 0.14, { ...M.gunmetal, rot: [0.12, 0.24, -0.32] });

  // Coiled copper power drum & heat-sink canisters
  body.addCylinder(-0.56, 0.38, -0.28, 0.22, 0.22, 0.48, 8, { ...M.copper, rot: [0.25, 0.1, 0.45] });
  body.addCylinder(0.56, 0.34, 0.38, 0.18, 0.2, 0.42, 8, { ...M.steel, rot: [-0.2, 0.4, -0.35] });

  // Central salvage locator mast + glowing amber beacon core
  body.addCylinder(0, 0.72, 0, 0.065, 0.11, 1.18, 8, M.steel);
  body.addBox(0, 0.96, 0, 0.28, 0.08, 0.28, M.gunmetal);
  body.addBox(0, 1.32, 0, 0.22, 0.26, 0.22, M.amberGlow);

  recoveryCache(body);
  const beaconPivot: Vec3Tuple = [0, 1.48, 0];
  const beacon = new MeshBuilder();
  beacon.addPrism(0, 0.08, 0, 6, 0.18, 0.22, 0.16, M.amberGlow);

  return makeModel(
    'wreckagePile',
    {
      body: makePart(body),
      beacon: makePart(beacon, beaconPivot),
    },
    { radius: 1.45 }
  );
}

/** The districts, homes and street furniture that only campaign maps and films place: a quarter of all vertices. */
export function buildCampaignScenery(): ModelMap<CpuMesh> {
  const districts = { ...createDistrictModels(), ...createHomeWorks() };
  installDistrictLibrary(districts);
  measureLotRadii(districts);
  return { ...createCampaignProps(), ...districts };
}

export function buildCpuModels({ campaign = true } = {}): ModelLibrary<CpuMesh> {
  // Native models cover the entire roster. Avoid constructing legacy copies that
  // would be replaced before upload (including the two expansion factions).
  const buildingsByFaction = buildNativeFactionBuildings({ MeshBuilder, M, makePart });
  const unitsByFaction = buildFactionUnits({ MeshBuilder, M, makePart, makeModel });
  const expansion = buildExpansionModels();
  detailExpansion(expansion);
  const ambient = buildAmbientModels();
  detailTraffic(ambient);
  const salvageNode = buildSalvageNode();
  const scrapPile = buildScrapPile();
  // Shared, unit-sized footings. The entity pass fits them beneath sloping sites.
  const skirt = new MeshBuilder();
  skirt.addBeveledBox(0, -0.54, 0, 0.98, 0.92, 0.98, 0.022, M.basalt);
  skirt.addBox(0, -0.07, 0, 1, 0.14, 1, M.gunmetal);
  const roots = new MeshBuilder();
  roots.addPrism(0, -0.5, 0, 12, 0.45, 0.5, 1, M.bark);
  const factionProps = buildFactionPropModels({
    MeshBuilder,
    M,
    makePart,
    makeModel,
  });

  const environment = createEnvironment(buildWave7CityProps({ MeshBuilder, M, makePart, makeModel }));

  return {
    buildings: {
      ...buildingsByFaction.ironbloom,
      salvageNode,
    },
    units: unitsByFaction.ironbloom,
    buildingsByFaction,
    unitsByFaction,
    crystals: buildCrystals(),
    props: environment.props,
    scenery: campaign ? { ...environment.scenery, ...buildCampaignScenery() } : environment.scenery,
    ambient,
    debris: buildDebrisModels(),
    expansion,
    features: {
      ...createCourierModels(),
      ...createLegendModels(),
      campaign_quarry_loader: buildQuarryLoader(),
      campaign_road_house: buildRoadHome('house'),
      campaign_road_sunday: buildRoadHome('sunday'),
      campaign_road_school: buildRoadHome('school'),
      campaign_bus_may: buildShiftBus('may'),
      campaign_bus_brother: buildShiftBus('brother'),
      scrapPile,
      wreckagePile: buildWreckagePile(),
      foundation: makeModel('foundation', { footing: makePart(skirt) }),
      rootBed: makeModel('rootBed', { footing: makePart(roots) }),
      ...factionProps,
    },
    wave2: buildWave2Features(),
  };
}

type UploadMesh<TGpuMesh, TGl> = ((mesh: CpuMesh) => TGpuMesh) | ((gl: TGl, mesh: CpuMesh) => TGpuMesh);

/** Upload models, giving parts that share a mesh the same upload. */
function modelUploader<TGpuMesh, TGl>(gl: TGl, uploadMeshFn: UploadMesh<TGpuMesh, TGl>) {
  const uploads = new Map<CpuMesh, TGpuMesh>();

  const uploadPart = (part: ModelPart<CpuMesh>): ModelPart<TGpuMesh> => {
    const existing = uploads.get(part.mesh);
    if (existing !== undefined) return { ...part, mesh: existing };
    const uploaded =
      uploadMeshFn.length === 1
        ? (uploadMeshFn as (mesh: CpuMesh) => TGpuMesh)(part.mesh)
        : (uploadMeshFn as (gl: TGl, mesh: CpuMesh) => TGpuMesh)(gl, part.mesh);
    uploads.set(part.mesh, uploaded);
    return { ...part, mesh: uploaded };
  };

  const uploadModel = (model: ModelDef<CpuMesh>): ModelDef<TGpuMesh> => {
    const parts: Record<string, ModelPart<TGpuMesh>> = {};
    for (const [partName, part] of Object.entries(model.parts)) {
      parts[partName] = uploadPart(part);
    }
    return {
      ...model,
      parts,
      mesh: parts.body ? parts.body.mesh : null,
    };
  };

  const uploadCategory = (group: ModelMap<CpuMesh>): ModelMap<TGpuMesh> => {
    const out: ModelMap<TGpuMesh> = {};
    for (const [id, model] of Object.entries(group)) {
      out[id] = uploadModel(model);
    }
    return out;
  };

  return { uploadModel, uploadCategory };
}

/** Build the base models in a worker, for `createModelLibrary` to upload. */
export function buildModelsAhead(): () => Promise<ModelLibrary<CpuMesh> | null> {
  return workAhead(() => new Worker(new URL('./modelWorker.ts', import.meta.url), { type: 'module' }));
}

/** Everything `createModelLibrary` leaves out when it is asked for no campaign models. */
export function createCampaignScenery<TGpuMesh = unknown, TGl = WebGL2RenderingContext>(
  gl: TGl,
  uploadMeshFn: UploadMesh<TGpuMesh, TGl>
): ModelMap<TGpuMesh> {
  return modelUploader(gl, uploadMeshFn).uploadCategory(buildCampaignScenery());
}

export function createModelLibrary<TGpuMesh = unknown, TGl = WebGL2RenderingContext>(
  gl: TGl,
  uploadMeshFn: UploadMesh<TGpuMesh, TGl>,
  options?: { campaign?: boolean; built?: ModelLibrary<CpuMesh> | null }
): ModelLibrary<TGpuMesh> {
  const cpu = options?.built ?? buildCpuModels(options);
  const { uploadModel, uploadCategory } = modelUploader(gl, uploadMeshFn);

  const uploadByFaction = (byFaction: FactionModelMap<CpuMesh>): FactionModelMap<TGpuMesh> => {
    const out: FactionModelMap<TGpuMesh> = {};
    for (const [fac, group] of Object.entries(byFaction)) {
      out[fac] = uploadCategory(group);
    }
    return out;
  };

  const buildingsByFaction = uploadByFaction(cpu.buildingsByFaction);
  const unitsByFaction = uploadByFaction(cpu.unitsByFaction);
  const salvageNode = uploadModel(cpu.buildings.salvageNode);

  return {
    buildings: {
      ...buildingsByFaction.ironbloom,
      salvageNode,
    },
    units: unitsByFaction.ironbloom,
    buildingsByFaction,
    unitsByFaction,
    crystals: uploadCategory(cpu.crystals),
    props: uploadCategory({ ...cpu.props, ...cpu.scenery }),
    ambient: uploadCategory(cpu.ambient),
    debris: uploadCategory(cpu.debris),
    expansion: uploadCategory(cpu.expansion),
    features: uploadCategory(cpu.features || {}),
    wave2: uploadCategory(cpu.wave2 || {}),
  };
}
