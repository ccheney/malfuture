/**
 * Wave 4 Non-Skyscraper Cyberpunk City Architecture, Infrastructure,
 * Logistics, Bio-Agri, and Civic Prop 3D Models for POSTFLESH.
 *
 * Exports:
 *   - buildWave4CityProps({ MeshBuilder, M, makePart, makeModel }) -> 28 prop models
 *   - WAVE4_CITY_PROP_STATS -> stats map for all 28 props
 *   - WAVE4_COLORED_PROP_TYPES -> list of props supporting district colorStyle tinting
 */

import { SPIN_PART, type MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap, Vec3Tuple } from './models.js';

export interface CityPropStat {
  hp: number;
  radius: number;
  footprint: number;
  explosive: boolean;
  kind: 'urban' | 'nature' | 'civic';
}

export const WAVE4_CITY_PROP_STATS: Record<string, CityPropStat> = {
  // Energy & Industrial (7)
  coolingTowerTwin: { hp: 270, radius: 1.85, footprint: 1, explosive: false, kind: 'urban' },
  solarConcentrator: { hp: 185, radius: 1.65, footprint: 1, explosive: false, kind: 'urban' },
  plasmaSubstation: { hp: 190, radius: 1.6, footprint: 1, explosive: true, kind: 'urban' },
  desalinationPlant: { hp: 245, radius: 1.8, footprint: 1, explosive: false, kind: 'urban' },
  wasteIncinerator: { hp: 235, radius: 1.75, footprint: 1, explosive: true, kind: 'urban' },
  cryoStorageSpheres: { hp: 195, radius: 1.7, footprint: 1, explosive: true, kind: 'urban' },
  scrapRecyclerYard: { hp: 220, radius: 1.8, footprint: 1, explosive: false, kind: 'urban' },

  // Logistics, Freight & Transit (7)
  cargoContainerYard: { hp: 240, radius: 1.75, footprint: 1, explosive: false, kind: 'urban' },
  orbitalRailTerminal: { hp: 295, radius: 1.95, footprint: 1, explosive: false, kind: 'urban' },
  droneHangarBay: { hp: 250, radius: 1.8, footprint: 1, explosive: false, kind: 'urban' },
  automatedDockCrane: { hp: 225, radius: 1.75, footprint: 1, explosive: false, kind: 'urban' },
  neonFuelDepot: { hp: 175, radius: 1.7, footprint: 1, explosive: true, kind: 'urban' },
  highwayCloverleaf: { hp: 325, radius: 2.1, footprint: 1, explosive: false, kind: 'urban' },
  freightSiloRow: { hp: 260, radius: 1.8, footprint: 1, explosive: false, kind: 'urban' },

  // Food, Bio-Ecology & Water (5)
  hydroponicFarm: { hp: 160, radius: 1.75, footprint: 1, explosive: false, kind: 'nature' },
  botanicalBiodome: { hp: 210, radius: 1.8, footprint: 1, explosive: false, kind: 'nature' },
  verticalGreenhouse: { hp: 175, radius: 1.45, footprint: 1, explosive: false, kind: 'nature' },
  sewageTreatmentBasin: { hp: 230, radius: 1.85, footprint: 1, explosive: false, kind: 'urban' },
  waterTankGantry: { hp: 190, radius: 1.4, footprint: 1, explosive: false, kind: 'urban' },

  // Civic, Culture, Commercial & Public Life (9)
  civicArenaDome: { hp: 340, radius: 2.15, footprint: 1, explosive: false, kind: 'civic' },
  nightMarketBazaar: { hp: 145, radius: 1.7, footprint: 1, explosive: false, kind: 'civic' },
  holoMonument: { hp: 205, radius: 1.35, footprint: 1, explosive: false, kind: 'civic' },
  modularClinicBlock: { hp: 255, radius: 1.7, footprint: 1, explosive: false, kind: 'civic' },
  civicCourthousePlaza: { hp: 310, radius: 1.9, footprint: 1, explosive: false, kind: 'civic' },
  radarDishArray: { hp: 200, radius: 1.7, footprint: 1, explosive: false, kind: 'civic' },
  cyberParkFountain: { hp: 135, radius: 1.6, footprint: 1, explosive: false, kind: 'civic' },
  transitHubPavilion: { hp: 185, radius: 1.75, footprint: 1, explosive: false, kind: 'civic' },
  solarMarketCanopy: { hp: 150, radius: 1.7, footprint: 1, explosive: false, kind: 'civic' },
};

export const WAVE4_COLORED_PROP_TYPES: string[] = [
  'coolingTowerTwin',
  'solarConcentrator',
  'plasmaSubstation',
  'desalinationPlant',
  'wasteIncinerator',
  'cargoContainerYard',
  'orbitalRailTerminal',
  'droneHangarBay',
  'automatedDockCrane',
  'neonFuelDepot',
  'highwayCloverleaf',
  'freightSiloRow',
  'botanicalBiodome',
  'civicArenaDome',
  'nightMarketBazaar',
  'holoMonument',
  'modularClinicBlock',
  'civicCourthousePlaza',
  'cyberParkFountain',
  'transitHubPavilion',
  'solarMarketCanopy',
];

export function buildWave4CityProps({ MeshBuilder, M, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const addPlinth = (mb: MeshBuilderType, w: number, d: number, h = 0.2, mat: MaterialDef = M.concrete): number => {
    mb.addBox(0, h * 0.5, 0, w, h, d, mat);
    return h;
  };

  const addCompactFoliage = (
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    lobes = 2,
    rotOff = 0
  ): void => {
    const mats = [M.foliageDeep, M.foliageOlive, M.foliageSun];
    for (let i = 0; i < lobes; i++) {
      const a = rotOff + (i / Math.max(1, lobes)) * Math.PI * 2;
      const dist = i === 0 ? 0 : r * 0.44;
      const lr = i === 0 ? r * 0.74 : r * 0.56;
      const lh = lr * 0.95;
      const ly = cy + (i === 0 ? lh * 0.55 : lh * 0.38);
      mb.addPrism(cx + Math.cos(a) * dist, ly, cz + Math.sin(a) * dist, 4, lr * 0.45, lr, lh, {
        ...mats[i % mats.length],
        capBottom: false,
      });
    }
  };

  const addFacetedSphere = (
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    sides: number,
    mat: MaterialDef
  ): void => {
    const hCap = r * 0.52;
    const hMid = r * 0.66;
    mb.addPrism(cx, cy - r * 0.59, cz, sides, r * 0.96, r * 0.46, hCap, { ...mat, capTop: false });
    mb.addPrism(cx, cy, cz, sides, r * 0.96, r * 0.96, hMid, { ...mat, capTop: false, capBottom: false });
    mb.addPrism(cx, cy + r * 0.59, cz, sides, r * 0.46, r * 0.96, hCap, { ...mat, capBottom: false });
  };

  const addDomeCap = (
    mb: MeshBuilderType,
    cx: number,
    yBase: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    sides: number,
    mat: MaterialDef
  ): void => {
    const h1 = ry * 0.52;
    const h2 = ry * 0.48;
    mb.addPrism(cx, yBase + h1 * 0.5, cz, sides, 0.76, 1.0, h1, {
      ...mat,
      aspectX: rx,
      aspectZ: rz,
      capTop: false,
      capBottom: false,
    });
    mb.addPrism(cx, yBase + h1 + h2 * 0.5, cz, sides, 0.3, 0.76, h2, {
      ...mat,
      aspectX: rx,
      aspectZ: rz,
      capBottom: false,
    });
  };

  const addDishUnit = (
    mb: MeshBuilderType,
    cx: number,
    yBase: number,
    cz: number,
    pedH: number,
    r: number,
    rot: Vec3Tuple,
    matDish: MaterialDef,
    matFeed: MaterialDef
  ): void => {
    mb.addCylinder(cx, yBase + pedH * 0.5, cz, 0.12, 0.18, pedH, 5, { ...M.gunmetal, capBottom: false });
    const dishStart = mb.vertexCount;
    const dishY = yBase + pedH + 0.08;
    mb.addPrism(cx, dishY, cz, 6, r, r * 0.28, r * 0.42, { ...matDish, rot });
    const rx = rot[0] || 0;
    const ry = rot[1] || 0;
    const nx = Math.sin(ry) * Math.sin(rx);
    const ny = Math.cos(rx);
    const nz = Math.cos(ry) * Math.sin(rx);
    const tipDist = r * 0.58;
    mb.addPipe(
      [
        [cx, dishY, cz],
        [cx + nx * tipDist, dishY + ny * tipDist, cz + nz * tipDist],
      ],
      0.032,
      4,
      { ...M.steel, cap: false }
    );
    mb.addBox(cx + nx * tipDist, dishY + ny * tipDist, cz + nz * tipDist, 0.1, 0.1, 0.1, matFeed);
    mb.markSpinRange(dishStart, SPIN_PART.RADAR_Y, cx, cz);
  };

  // ============================================================================
  // 1. ENERGY & INDUSTRIAL (7)
  // ============================================================================

  // 1. coolingTowerTwin: Twin hyperbolic cooling towers on pump plinth with bridge manifold & rim vents
  const coolingTowerTwin = new MeshBuilder();
  const yCT = addPlinth(coolingTowerTwin, 2.95, 1.85, 0.2, M.concrete);
  for (const tx of [-0.72, 0.72]) {
    const hBot = 1.25;
    const hTop = 1.1;
    coolingTowerTwin.addPrism(tx, yCT + hBot * 0.5, 0, 7, 0.44, 0.7, hBot, {
      ...M.cityHull,
      capTop: false,
      capBottom: false,
    });
    coolingTowerTwin.addPrism(tx, yCT + hBot + hTop * 0.5, 0, 7, 0.58, 0.44, hTop, {
      ...M.cityHull,
      capBottom: false,
      capTop: false,
    });
    coolingTowerTwin.addPrism(tx, yCT + hBot + hTop + 0.05, 0, 7, 0.62, 0.58, 0.1, { ...M.cityTrim, capBottom: false });
    coolingTowerTwin.addPrism(tx, yCT + hBot + hTop + 0.04, 0, 7, 0.42, 0.42, 0.06, {
      ...M.cityNeonA,
      capBottom: false,
    });
  }
  coolingTowerTwin.addBox(0, yCT + 1.15, 0, 0.92, 0.18, 0.36, M.cityTrim);
  coolingTowerTwin.addBox(0, yCT + 0.35, 0.58, 0.72, 0.52, 0.46, M.gunmetal);
  coolingTowerTwin.addBox(0, yCT + 0.42, 0.82, 0.48, 0.12, 0.05, M.cityNeonB);

  // 2. solarConcentrator: Central molten-salt receiver tower ringed by 4 tilted heliostat mirror dishes
  const solarConcentrator = new MeshBuilder();
  const ySC = addPlinth(solarConcentrator, 2.6, 2.4, 0.18, M.concrete);
  solarConcentrator.addPrism(0, ySC + 0.95, 0, 6, 0.24, 0.38, 1.9, { ...M.cityTrim, capBottom: false });
  solarConcentrator.addCylinder(0, ySC + 2.12, 0, 0.28, 0.24, 0.42, 6, M.amberGlow);
  solarConcentrator.addPrism(0, ySC + 2.42, 0, 6, 0.14, 0.32, 0.22, { ...M.cityHull, capBottom: false });
  const mirrorPos = [
    [-0.86, -0.78, 0.55, 0.65],
    [0.86, -0.78, 0.55, -0.65],
    [-0.88, 0.78, -0.55, -0.65],
    [0.88, 0.78, -0.55, 0.65],
  ];
  for (const [mx, mz, rx, ry] of mirrorPos) {
    solarConcentrator.addBox(mx, ySC + 0.26, mz, 0.14, 0.52, 0.14, M.steel);
    solarConcentrator.addBox(mx, ySC + 0.58, mz, 0.78, 0.07, 0.56, { ...M.cityHull, rot: [rx, ry, 0] });
    solarConcentrator.addBox(mx, ySC + 0.62, mz, 0.68, 0.04, 0.46, { ...M.cyanSoft, rot: [rx, ry, 0] });
  }

  // 3. plasmaSubstation (explosive): 3 ribbed high-voltage capacitor coils, copper busbars & control block
  const plasmaSubstation = new MeshBuilder();
  const yPS = addPlinth(plasmaSubstation, 2.5, 2.0, 0.18, M.concrete);
  plasmaSubstation.addBox(-0.62, yPS + 0.42, -0.18, 0.92, 0.84, 1.24, M.cityTrim);
  plasmaSubstation.addBox(-0.62, yPS + 0.52, 0.46, 0.56, 0.2, 0.06, M.cityNeonA);
  for (const [cx, cz] of [
    [0.42, -0.52],
    [0.42, 0.04],
    [0.42, 0.6],
  ]) {
    plasmaSubstation.addCylinder(cx, yPS + 0.65, cz, 0.22, 0.26, 1.3, 6, { ...M.cityHull, capBottom: false });
    plasmaSubstation.addCylinder(cx, yPS + 0.98, cz, 0.28, 0.28, 0.14, 6, {
      ...M.cityNeonA,
      capTop: false,
      capBottom: false,
    });
    plasmaSubstation.addCylinder(cx, yPS + 0.56, cz, 0.28, 0.28, 0.14, 6, {
      ...M.cyanGlow,
      capTop: false,
      capBottom: false,
    });
    plasmaSubstation.addBox(cx, yPS + 1.4, cz, 0.18, 0.22, 0.18, M.copper);
  }
  plasmaSubstation.addBox(0.42, yPS + 1.48, 0.04, 0.08, 0.08, 1.24, M.cyanGlow);
  plasmaSubstation.addPipe(
    [
      [-0.35, yPS + 0.85, 0.04],
      [0.42, yPS + 1.25, 0.04],
    ],
    0.045,
    4,
    { ...M.copper, cap: false }
  );

  // 4. desalinationPlant: Twin circular brine clarifier vats + twin horizontal RO pressure vessels + pump house
  const desalinationPlant = new MeshBuilder();
  const yDP = addPlinth(desalinationPlant, 3.05, 2.25, 0.18, M.concrete);
  for (const vx of [-0.74, 0.74]) {
    desalinationPlant.addCylinder(vx, yDP + 0.28, 0.36, 0.64, 0.68, 0.56, 8, { ...M.cityHull, capBottom: false });
    desalinationPlant.addCylinder(vx, yDP + 0.54, 0.36, 0.52, 0.52, 0.08, 8, { ...M.cyanSoft, capBottom: false });
  }
  desalinationPlant.addBeveledBox(-0.62, yDP + 0.44, -0.56, 1.15, 0.88, 0.72, 0.05, M.cityTrim);
  desalinationPlant.addBox(-0.62, yDP + 0.52, -0.18, 0.82, 0.14, 0.05, M.cityNeonB);
  desalinationPlant.addCylinder(0.68, yDP + 0.52, -0.58, 0.24, 0.24, 1.25, 6, { ...M.chalk, axis: 'x' });
  desalinationPlant.addCylinder(0.68, yDP + 0.92, -0.58, 0.22, 0.22, 1.25, 6, { ...M.cityHull, axis: 'x' });
  desalinationPlant.addPipe(
    [
      [0.74, yDP + 0.56, 0.1],
      [0.74, yDP + 0.92, -0.45],
    ],
    0.055,
    4,
    { ...M.steel, cap: false }
  );

  // 5. wasteIncinerator (explosive): Furnace chamber with glowing slag mouth, angled feed chute & twin scrubbers
  const wasteIncinerator = new MeshBuilder();
  const yWI = addPlinth(wasteIncinerator, 2.8, 2.2, 0.18, M.concrete);
  wasteIncinerator.addBeveledBox(-0.22, yWI + 0.64, 0, 1.55, 1.28, 1.48, 0.07, M.cityHullMatte);
  wasteIncinerator.addBox(-0.22, yWI + 0.46, 0.76, 0.84, 0.46, 0.08, M.amberGlow);
  wasteIncinerator.addBox(-0.22, yWI + 0.88, 0.76, 1.12, 0.14, 0.08, M.cityTrim);
  wasteIncinerator.addBox(0.86, yWI + 0.54, 0.1, 1.12, 0.26, 0.68, { ...M.rust, rot: [0, 0, 0.42] });
  for (const sz of [-0.42, 0.36]) {
    wasteIncinerator.addCylinder(-0.56, yWI + 1.85, sz, 0.18, 0.25, 1.25, 6, { ...M.cityTrim, capBottom: false });
    wasteIncinerator.addCylinder(-0.56, yWI + 2.5, sz, 0.21, 0.21, 0.12, 6, { ...M.redNeon, capBottom: false });
  }

  // 6. cryoStorageSpheres (explosive): Twin faceted Horton-sphere cryo tanks on steel tripod legs + manifold
  const cryoStorageSpheres = new MeshBuilder();
  const yCS = addPlinth(cryoStorageSpheres, 2.85, 2.0, 0.16, M.concrete);
  const addSphereTank = (sx: number, sz: number, r: number, legH: number): void => {
    const cy = yCS + legH + r * 0.78;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      cryoStorageSpheres.addPipe(
        [
          [sx + Math.cos(a) * r * 0.82, yCS, sz + Math.sin(a) * r * 0.82],
          [sx + Math.cos(a) * r * 0.55, cy, sz + Math.sin(a) * r * 0.55],
        ],
        0.05,
        4,
        { ...M.steel, cap: false }
      );
    }
    addFacetedSphere(cryoStorageSpheres, sx, cy, sz, r, 6, M.chalk);
    cryoStorageSpheres.addCylinder(sx, cy, sz, r * 1.01, r * 1.01, 0.12, 6, {
      ...M.cyanGlow,
      capTop: false,
      capBottom: false,
    });
  };
  addSphereTank(-0.62, 0.04, 0.66, 0.48);
  addSphereTank(0.72, -0.08, 0.48, 0.42);
  cryoStorageSpheres.addPipe(
    [
      [-0.62, yCS + 1.62, 0.04],
      [0.72, yCS + 1.28, -0.08],
    ],
    0.05,
    4,
    { ...M.cyanSoft, cap: false }
  );

  // 7. scrapRecyclerYard: Concrete bunker pit, crushed scrap piles, crusher hopper & magnetic jib crane
  const scrapRecyclerYard = new MeshBuilder();
  const ySR = addPlinth(scrapRecyclerYard, 3.05, 2.35, 0.16, M.concrete);
  scrapRecyclerYard.addBeveledBox(-0.76, ySR + 0.46, -0.35, 1.15, 0.92, 1.18, 0.05, M.gunmetal);
  scrapRecyclerYard.addPrism(-0.76, ySR + 1.06, -0.35, 4, 0.42, 0.62, 0.34, { ...M.rust, capBottom: false });
  scrapRecyclerYard.addPrism(0.62, ySR + 0.22, 0.32, 5, 0.28, 0.62, 0.44, { ...M.rust, capBottom: false });
  scrapRecyclerYard.addPrism(0.88, ySR + 0.18, -0.34, 4, 0.2, 0.44, 0.36, { ...M.copper, capBottom: false });
  scrapRecyclerYard.addBox(0.32, ySR + 0.18, 0.56, 0.48, 0.24, 0.34, M.steel);
  scrapRecyclerYard.addBox(-0.12, ySR + 0.92, 0.52, 0.2, 1.84, 0.2, M.steel);
  const recyclerJibStart = scrapRecyclerYard.vertexCount;
  scrapRecyclerYard.addBox(0.42, ySR + 1.62, 0.26, 1.38, 0.14, 0.14, { ...M.yellowScreen, rot: [0.18, 0.32, 0.25] });
  scrapRecyclerYard.addBox(0.88, ySR + 1.22, 0.08, 0.05, 0.56, 0.05, M.steel);
  scrapRecyclerYard.addCylinder(0.88, ySR + 0.9, 0.08, 0.26, 0.26, 0.12, 6, M.amberGlow);
  scrapRecyclerYard.markSpinRange(recyclerJibStart, SPIN_PART.CRANE_Y, -0.12, 0.52);

  // ============================================================================
  // 2. LOGISTICS, FREIGHT & TRANSIT (7)
  // ============================================================================

  // 8. cargoContainerYard: Staggered stacked ISO cargo containers + yard light mast
  const cargoContainerYard = new MeshBuilder();
  const yCC = addPlinth(cargoContainerYard, 3.0, 2.25, 0.14, M.asphalt);
  cargoContainerYard.addBox(-0.62, yCC + 0.28, -0.38, 1.38, 0.56, 0.62, M.cityHull);
  cargoContainerYard.addBox(-0.62, yCC + 0.28, 0.38, 1.38, 0.56, 0.62, M.rust);
  cargoContainerYard.addBox(-0.56, yCC + 0.84, -0.24, 1.34, 0.56, 0.62, { ...M.cityTrim, rot: [0, 0.08, 0] });
  cargoContainerYard.addBox(0.76, yCC + 0.28, 0.18, 0.64, 0.56, 1.38, { ...M.chalk, rot: [0, -0.14, 0] });
  cargoContainerYard.addBox(0.76, yCC + 0.84, 0.16, 0.62, 0.56, 1.34, { ...M.copper, rot: [0, 0.06, 0] });
  cargoContainerYard.addBox(1.22, yCC + 0.82, -0.82, 0.09, 1.64, 0.09, M.steel);
  cargoContainerYard.addBox(1.16, yCC + 1.62, -0.78, 0.24, 0.12, 0.18, M.cityNeonB);

  // 9. orbitalRailTerminal: Sleek arched rail station vault over recessed maglev track bed + beacon pylon
  const orbitalRailTerminal = new MeshBuilder();
  const yOR = addPlinth(orbitalRailTerminal, 3.3, 2.25, 0.18, M.concrete);
  orbitalRailTerminal.addBox(0, yOR + 0.06, -0.32, 3.15, 0.1, 0.16, M.steel);
  orbitalRailTerminal.addBox(0, yOR + 0.06, 0.32, 3.15, 0.1, 0.16, M.steel);
  orbitalRailTerminal.addBox(0, yOR + 0.12, 0, 3.1, 0.04, 0.18, M.cityNeonA);
  for (const rx of [-0.95, 0, 0.95]) {
    orbitalRailTerminal.addBox(rx, yOR + 0.62, -0.84, 0.22, 1.24, 0.22, M.cityTrim);
    orbitalRailTerminal.addBox(rx, yOR + 0.62, 0.84, 0.22, 1.24, 0.22, M.cityTrim);
  }
  orbitalRailTerminal.addBeveledBox(0, yOR + 1.32, 0, 2.65, 0.28, 2.05, 0.08, M.cityHull);
  orbitalRailTerminal.addBox(0, yOR + 1.48, 0, 2.15, 0.14, 0.86, M.cityNeonB);
  orbitalRailTerminal.addBox(0, yOR + 1.26, 1.04, 2.35, 0.1, 0.05, M.cityNeonA);
  orbitalRailTerminal.addBox(-1.35, yOR + 1.05, 0.78, 0.1, 2.1, 0.1, M.steel);
  orbitalRailTerminal.addBox(-1.35, yOR + 1.85, 0.78, 0.22, 0.42, 0.14, M.cityNeonA);

  // 10. droneHangarBay: Sloped clamshell bay + octagonal illuminated drone pad + perched cargo drone
  const droneHangarBay = new MeshBuilder();
  const yDH = addPlinth(droneHangarBay, 2.85, 2.35, 0.16, M.concrete);
  droneHangarBay.addBeveledBox(-0.68, yDH + 0.56, 0, 1.28, 1.12, 1.88, 0.08, M.cityHull);
  droneHangarBay.addBox(-0.02, yDH + 0.48, 0, 0.06, 0.86, 1.36, M.recess);
  droneHangarBay.addBox(-0.68, yDH + 1.18, -0.58, 0.64, 0.26, 0.56, M.cityTrim);
  droneHangarBay.addBox(-0.68, yDH + 1.22, -0.28, 0.48, 0.1, 0.06, M.cityNeonB);
  droneHangarBay.addPrism(0.72, yDH + 0.14, 0, 8, 0.78, 0.86, 0.28, { ...M.cityTrim, capBottom: false });
  droneHangarBay.addPrism(0.72, yDH + 0.3, 0, 8, 0.66, 0.66, 0.04, { ...M.cityNeonA, capBottom: false });
  droneHangarBay.addBox(0.72, yDH + 0.44, 0, 0.36, 0.14, 0.44, M.chalk);
  for (const [dx, dz] of [
    [-0.24, -0.22],
    [0.24, -0.22],
    [-0.24, 0.22],
    [0.24, 0.22],
  ]) {
    droneHangarBay.addBox(0.72 + dx, yDH + 0.48, dz, 0.2, 0.04, 0.2, M.gunmetal);
  }

  // 11. automatedDockCrane: Tall straddling A-frame gantry crane + cantilevered boom + suspended cargo box
  const automatedDockCrane = new MeshBuilder();
  const yDC = addPlinth(automatedDockCrane, 2.7, 2.35, 0.14, M.concrete);
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.82, 0.82]) {
      automatedDockCrane.addPipe(
        [
          [sx, yDC, sz],
          [sx * 0.76, yDC + 2.45, sz * 0.72],
        ],
        0.085,
        4,
        { ...M.cityTrim, cap: false }
      );
    }
  }
  automatedDockCrane.addBeveledBox(0.24, yDC + 2.55, 0, 2.85, 0.28, 1.24, 0.04, M.cityHull);
  automatedDockCrane.addBox(0.88, yDC + 2.74, 0, 0.68, 0.22, 0.62, M.yellowScreen);
  automatedDockCrane.addBox(1.22, yDC + 2.74, 0, 0.08, 0.12, 0.44, M.cityNeonB);
  automatedDockCrane.addBox(0.32, yDC + 1.76, -0.32, 0.04, 1.28, 0.04, M.steel);
  automatedDockCrane.addBox(0.32, yDC + 1.76, 0.32, 0.04, 1.28, 0.04, M.steel);
  automatedDockCrane.addBox(0.32, yDC + 0.88, 0, 0.72, 0.52, 1.18, M.rust);
  automatedDockCrane.addBox(-0.48, yDC + 0.28, 0, 0.66, 0.54, 1.24, M.cityTrim);

  // 12. neonFuelDepot (explosive): Twin horizontal fuel tanks + cantilevered glowing pump canopy & dispensers
  const neonFuelDepot = new MeshBuilder();
  const yNF = addPlinth(neonFuelDepot, 2.85, 2.3, 0.16, M.asphalt);
  for (const tz of [-0.72, -0.2]) {
    neonFuelDepot.addBox(-0.75, yNF + 0.22, tz, 0.16, 0.44, 0.28, M.steel);
    neonFuelDepot.addBox(0.75, yNF + 0.22, tz, 0.16, 0.44, 0.28, M.steel);
    neonFuelDepot.addCylinder(0, yNF + 0.56, tz, 0.25, 0.25, 1.95, 6, { ...M.chalk, axis: 'x' });
    neonFuelDepot.addBox(0, yNF + 0.56, tz + 0.24, 1.25, 0.08, 0.04, M.redNeon);
  }
  neonFuelDepot.addBox(-0.88, yNF + 0.68, 0.62, 0.16, 1.36, 0.16, M.cityTrim);
  neonFuelDepot.addBox(0.88, yNF + 0.68, 0.62, 0.16, 1.36, 0.16, M.cityTrim);
  neonFuelDepot.addBox(0, yNF + 1.42, 0.62, 2.35, 0.26, 1.08, M.cityHull);
  neonFuelDepot.addBox(0, yNF + 1.42, 1.18, 2.25, 0.14, 0.06, M.cityNeonA);
  for (const px of [-0.36, 0.36]) {
    neonFuelDepot.addBox(px, yNF + 0.36, 0.62, 0.28, 0.72, 0.24, M.cityTrim);
    neonFuelDepot.addBox(px, yNF + 0.48, 0.75, 0.2, 0.18, 0.04, M.cityNeonB);
  }

  // 13. highwayCloverleaf: Multi-level orthogonal overpass decks + two opposing sweeping ramp loops on concrete piers
  const highwayCloverleaf = new MeshBuilder();
  highwayCloverleaf.addBox(0, 0.06, 0, 3.2, 0.12, 3.2, M.concrete);
  highwayCloverleaf.addBox(-0.92, 0.38, 0, 0.32, 0.56, 0.44, M.cityTrim);
  highwayCloverleaf.addBox(0.92, 0.38, 0, 0.32, 0.56, 0.44, M.cityTrim);
  highwayCloverleaf.addBeveledBox(0, 0.72, 0, 3.25, 0.18, 0.78, 0.03, M.asphalt);
  highwayCloverleaf.addBox(0, 0.82, 0.36, 3.15, 0.06, 0.05, M.cityNeonB);
  highwayCloverleaf.addBox(0, 0.64, -1.04, 0.44, 1.08, 0.32, M.cityTrim);
  highwayCloverleaf.addBox(0, 0.64, 1.04, 0.44, 1.08, 0.32, M.cityTrim);
  highwayCloverleaf.addBeveledBox(0, 1.24, 0, 0.78, 0.18, 3.25, 0.03, M.asphalt);
  highwayCloverleaf.addBox(0.36, 1.34, 0, 0.05, 0.06, 3.15, M.cityNeonA);
  for (const s of [-1, 1]) {
    highwayCloverleaf.addBox(s * 0.94, 0.96, s * 0.64, 0.42, 0.14, 1.15, {
      ...M.cityHull,
      rot: [-s * 0.24, s * 0.68, 0],
    });
    highwayCloverleaf.addBox(s * 0.96, 0.48, s * 0.76, 0.22, 0.84, 0.22, M.concrete);
  }

  // 14. freightSiloRow: 4 slender cylindrical bulk silos shoulder-to-shoulder + overhead auger gallery
  const freightSiloRow = new MeshBuilder();
  const yFS = addPlinth(freightSiloRow, 3.1, 1.75, 0.2, M.concrete);
  for (const sx of [-1.05, -0.35, 0.35, 1.05]) {
    freightSiloRow.addCylinder(sx, yFS + 0.92, -0.08, 0.3, 0.32, 1.84, 6, { ...M.cityHull, capBottom: false });
    freightSiloRow.addCone(sx, yFS + 1.96, -0.08, 0.32, 0.24, 6, { ...M.cityTrim, capBottom: false });
  }
  freightSiloRow.addBox(0, yFS + 2.12, -0.08, 2.65, 0.24, 0.42, M.cityTrim);
  freightSiloRow.addBox(0, yFS + 2.14, 0.15, 2.25, 0.09, 0.05, M.cityNeonB);
  freightSiloRow.addBox(0, yFS + 0.62, 0.56, 1.85, 0.12, 0.48, M.gunmetal);
  freightSiloRow.addBox(-0.84, yFS + 0.31, 0.74, 0.1, 0.62, 0.1, M.steel);
  freightSiloRow.addBox(0.84, yFS + 0.31, 0.74, 0.1, 0.62, 0.1, M.steel);

  // ============================================================================
  // 3. FOOD, BIO-ECOLOGY & WATER (5)
  // ============================================================================

  // 15. hydroponicFarm: 3 parallel translucent cyan/greenhouse tunnels with lush interior crop rows & nutrient tank
  const hydroponicFarm = new MeshBuilder();
  const yHF = addPlinth(hydroponicFarm, 3.0, 2.4, 0.14, M.concrete);
  for (const tz of [-0.72, 0, 0.72]) {
    hydroponicFarm.addBox(-0.18, yHF + 0.2, tz, 2.1, 0.3, 0.42, M.foliageOlive);
    hydroponicFarm.addPrism(-0.18, yHF + 0.62, tz, 4, 0.26, 0.36, 2.15, {
      ...M.cyanSoft,
      axis: 'x',
      angleOffset: Math.PI * 0.25,
    });
    hydroponicFarm.addBox(-1.24, yHF + 0.42, tz, 0.08, 0.84, 0.52, M.steel);
    hydroponicFarm.addBox(0.88, yHF + 0.42, tz, 0.08, 0.84, 0.52, M.steel);
  }
  hydroponicFarm.addCylinder(1.22, yHF + 0.52, -0.35, 0.24, 0.26, 1.04, 6, { ...M.chalk, capBottom: false });
  hydroponicFarm.addBox(1.22, yHF + 0.58, 0.38, 0.28, 0.62, 0.42, M.gunmetal);
  hydroponicFarm.addBox(1.22, yHF + 0.72, 0.6, 0.18, 0.14, 0.04, M.greenGlow);

  // 16. botanicalBiodome: Wide octagonal concrete ring + ribbed glowing dome enclosing lush jungle tree canopy
  const botanicalBiodome = new MeshBuilder();
  const yBB = addPlinth(botanicalBiodome, 2.85, 2.85, 0.16, M.concrete);
  botanicalBiodome.addPrism(0, yBB + 0.18, 0, 8, 1.18, 1.28, 0.36, { ...M.cityTrim, capBottom: false });
  addDomeCap(botanicalBiodome, 0, yBB + 0.36, 0, 1.12, 1.38, 1.12, 8, M.cyanSoft);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    botanicalBiodome.addBox(Math.cos(a) * 0.94, yBB + 0.92, Math.sin(a) * 0.94, 0.12, 1.15, 0.12, {
      ...M.cityTrim,
      rot: [0, -a + Math.PI * 0.5, 0.45],
    });
  }
  botanicalBiodome.addBox(0, yBB + 1.76, 0, 0.22, 0.12, 0.22, M.cityNeonA);
  botanicalBiodome.addBox(0, yBB + 0.34, 1.18, 0.72, 0.68, 0.42, M.cityHull);
  botanicalBiodome.addBox(0, yBB + 0.32, 1.4, 0.42, 0.42, 0.04, M.greenGlow);
  addCompactFoliage(botanicalBiodome, -0.88, yBB + 0.14, 0.88, 0.44, 2, 0.4);

  // 17. verticalGreenhouse: Open 4-column tiered hydroponic rack tower with glowing green grow-lights & foliage
  const verticalGreenhouse = new MeshBuilder();
  const yVG = addPlinth(verticalGreenhouse, 2.05, 2.05, 0.16, M.concrete);
  for (const sx of [-0.74, 0.74]) {
    for (const sz of [-0.74, 0.74]) {
      verticalGreenhouse.addBox(sx, yVG + 1.28, sz, 0.12, 2.56, 0.12, M.steel);
    }
  }
  for (const ty of [0.68, 1.38, 2.08]) {
    verticalGreenhouse.addBox(0, yVG + ty, 0, 1.64, 0.12, 1.64, M.gunmetal);
    verticalGreenhouse.addBox(0, yVG + ty - 0.08, 0, 1.44, 0.05, 1.44, M.greenGlow);
    addCompactFoliage(verticalGreenhouse, 0, yVG + ty + 0.06, 0, 0.64, 2, ty);
  }
  verticalGreenhouse.addBox(0, yVG + 2.58, 0, 1.72, 0.12, 1.72, M.chalk);
  verticalGreenhouse.addBox(0, yVG + 2.66, 0, 1.38, 0.04, 1.38, M.cyanSoft);

  // 18. sewageTreatmentBasin: Twin sunken circular clarifier pools with rotating steel skimmer bridges + control shed
  const sewageTreatmentBasin = new MeshBuilder();
  const yST = addPlinth(sewageTreatmentBasin, 3.05, 2.35, 0.14, M.concrete);
  for (const bx of [-0.72, 0.72]) {
    sewageTreatmentBasin.addCylinder(bx, yST + 0.22, 0.18, 0.68, 0.72, 0.44, 8, { ...M.concrete, capBottom: false });
    sewageTreatmentBasin.addCylinder(bx, yST + 0.42, 0.18, 0.56, 0.56, 0.06, 8, { ...M.greenMid, capBottom: false });
    sewageTreatmentBasin.addBox(bx, yST + 0.48, 0.18, 0.22, 0.22, 0.22, M.steel);
    sewageTreatmentBasin.addBox(bx, yST + 0.54, 0.18, 1.24, 0.08, 0.14, {
      ...M.steel,
      rot: [0, bx < 0 ? 0.35 : -0.45, 0],
    });
  }
  sewageTreatmentBasin.addBox(0, yST + 0.34, -0.78, 1.15, 0.68, 0.62, M.gunmetal);
  sewageTreatmentBasin.addBox(0, yST + 0.42, -0.45, 0.72, 0.14, 0.04, M.greenGlow);

  // 19. waterTankGantry: 4 splayed steel legs holding elevated riveted water drum + central riser pipe
  const waterTankGantry = new MeshBuilder();
  const yWT = addPlinth(waterTankGantry, 1.95, 1.95, 0.16, M.concrete);
  for (const sx of [-0.62, 0.62]) {
    for (const sz of [-0.62, 0.62]) {
      waterTankGantry.addPipe(
        [
          [sx, yWT, sz],
          [sx * 0.65, yWT + 1.56, sz * 0.65],
        ],
        0.065,
        4,
        { ...M.steel, cap: false }
      );
    }
  }
  waterTankGantry.addCylinder(0, yWT + 0.78, 0, 0.12, 0.12, 1.56, 6, { ...M.rust, capTop: false, capBottom: false });
  waterTankGantry.addBox(0, yWT + 1.58, 0, 1.32, 0.12, 1.32, M.gunmetal);
  waterTankGantry.addCylinder(0, yWT + 2.1, 0, 0.64, 0.64, 0.96, 8, M.chalk);
  waterTankGantry.addCylinder(0, yWT + 1.94, 0, 0.66, 0.66, 0.1, 8, { ...M.rust, capTop: false, capBottom: false });
  waterTankGantry.addCylinder(0, yWT + 2.28, 0, 0.66, 0.66, 0.1, 8, { ...M.rust, capTop: false, capBottom: false });
  waterTankGantry.addCone(0, yWT + 2.74, 0, 0.68, 0.32, 8, { ...M.gunmetal, capBottom: false });
  waterTankGantry.addBox(0, yWT + 2.94, 0, 0.1, 0.1, 0.1, M.amberGlow);

  // ============================================================================
  // 4. CIVIC, CULTURE, COMMERCIAL & PUBLIC LIFE (9)
  // ============================================================================

  // 20. civicArenaDome: Wide octagonal civic stadium bowl, cantilevered neon roof halo & 4 light towers
  const civicArenaDome = new MeshBuilder();
  const yCA = addPlinth(civicArenaDome, 3.35, 2.85, 0.2, M.concrete);
  civicArenaDome.addPrism(0, yCA + 0.36, 0, 8, 1.48, 1.36, 0.72, {
    ...M.cityHull,
    aspectX: 1.08,
    aspectZ: 0.92,
    capBottom: false,
  });
  civicArenaDome.addPrism(0, yCA + 0.76, 0, 8, 1.56, 1.5, 0.14, {
    ...M.cityTrim,
    aspectX: 1.08,
    aspectZ: 0.92,
    capBottom: false,
  });
  civicArenaDome.addPrism(0, yCA + 0.85, 0, 8, 0.96, 1.15, 0.1, {
    ...M.cityNeonB,
    aspectX: 1.08,
    aspectZ: 0.92,
    capBottom: false,
  });
  civicArenaDome.addPrism(0, yCA + 0.72, 0, 8, 1.6, 1.6, 0.08, {
    ...M.cityNeonA,
    aspectX: 1.08,
    aspectZ: 0.92,
    capTop: false,
    capBottom: false,
  });
  for (const [lx, lz] of [
    [-1.32, -1.04],
    [1.32, -1.04],
    [-1.32, 1.04],
    [1.32, 1.04],
  ]) {
    civicArenaDome.addBox(lx, yCA + 1.05, lz, 0.12, 0.86, 0.12, M.steel);
    civicArenaDome.addBox(lx, yCA + 1.48, lz, 0.24, 0.12, 0.16, M.cityNeonB);
  }

  // 21. nightMarketBazaar: Bustling low patchwork of 4 angled colorful market canopies, glowing counters & lanterns
  const nightMarketBazaar = new MeshBuilder();
  const yNM = addPlinth(nightMarketBazaar, 2.9, 2.3, 0.14, M.asphalt);
  const stalls: Array<[number, number, number, number, number, MaterialDef]> = [
    [-0.74, -0.48, 1.08, 0.92, 0.14, M.cityNeonA],
    [0.74, -0.48, 1.08, 0.92, -0.16, M.cityNeonB],
    [-0.72, 0.56, 1.08, 0.88, -0.14, M.cityHull],
    [0.72, 0.56, 1.08, 0.88, 0.16, M.redNeon],
  ];
  for (const [sx, sz, sw, sd, tilt, matRoof] of stalls) {
    nightMarketBazaar.addBox(sx, yNM + 0.26, sz, sw * 0.76, 0.52, sd * 0.68, M.cityTrim);
    nightMarketBazaar.addBox(sx, yNM + 0.34, sz + (sz > 0 ? 0.32 : -0.32), sw * 0.64, 0.22, 0.05, M.amberGlow);
    nightMarketBazaar.addBox(sx, yNM + 0.72, sz, sw, 0.08, sd, { ...matRoof, rot: [tilt, 0, 0] });
  }
  nightMarketBazaar.addBox(0, yNM + 0.62, 0, 0.09, 1.24, 0.09, M.steel);
  nightMarketBazaar.addBox(0, yNM + 1.26, 0, 0.18, 0.22, 0.18, M.cityNeonB);

  // 22. holoMonument: Stepped octagonal memorial plinth with twin curved blades cradling a floating holo-crystal
  const holoMonument = new MeshBuilder();
  const yHM = addPlinth(holoMonument, 1.95, 1.95, 0.16, M.concrete);
  holoMonument.addPrism(0, yHM + 0.16, 0, 8, 0.72, 0.86, 0.32, { ...M.cityTrim, capBottom: false });
  holoMonument.addBox(-0.42, yHM + 1.28, 0, 0.24, 2.05, 0.32, { ...M.cityHull, rot: [0, 0, -0.12] });
  holoMonument.addBox(0.42, yHM + 1.28, 0, 0.24, 2.05, 0.32, { ...M.cityHull, rot: [0, 0, 0.12] });
  holoMonument.addPrism(0, yHM + 1.85, 0, 6, 0.28, 0.04, 0.42, { ...M.cityNeonA, capTop: false });
  holoMonument.addPrism(0, yHM + 2.27, 0, 6, 0.04, 0.28, 0.42, { ...M.cityNeonA, capBottom: false });
  holoMonument.addPrism(0, yHM + 1.56, 0, 8, 0.56, 0.56, 0.07, M.cityNeonB);

  // 23. modularClinicBlock: Clean white ceramic medical block + ambulance bay canopy + red medical cross emblems
  const modularClinicBlock = new MeshBuilder();
  const yMC = addPlinth(modularClinicBlock, 2.85, 2.2, 0.16, M.concrete);
  modularClinicBlock.addBeveledBox(-0.18, yMC + 0.64, -0.1, 2.15, 1.28, 1.58, 0.06, M.chalk);
  modularClinicBlock.addBox(0.68, yMC + 0.54, 0.68, 1.18, 0.18, 0.92, M.cityTrim);
  modularClinicBlock.addBox(1.18, yMC + 0.27, 1.04, 0.12, 0.54, 0.12, M.steel);
  modularClinicBlock.addBox(-0.56, yMC + 0.64, 0.7, 0.92, 0.34, 0.05, M.cyanGlow);
  modularClinicBlock.addBox(-0.18, yMC + 1.32, -0.1, 1.98, 0.09, 1.42, M.cityNeonA);
  modularClinicBlock.addBox(-0.18, yMC + 1.38, -0.1, 0.72, 0.06, 0.22, M.redNeon);
  modularClinicBlock.addBox(-0.18, yMC + 1.38, -0.1, 0.22, 0.06, 0.72, M.redNeon);
  modularClinicBlock.addBox(0.45, yMC + 0.88, 0.7, 0.32, 0.1, 0.05, M.redNeon);
  modularClinicBlock.addBox(0.45, yMC + 0.88, 0.7, 0.1, 0.32, 0.05, M.redNeon);

  // 24. civicCourthousePlaza: Monumental stepped podium, 5 fluted portico columns, overhanging cornice & planters
  const civicCourthousePlaza = new MeshBuilder();
  civicCourthousePlaza.addBox(0, 0.1, 0, 3.1, 0.2, 2.5, M.concrete);
  civicCourthousePlaza.addBox(0, 0.28, -0.14, 2.75, 0.16, 2.05, M.pad);
  civicCourthousePlaza.addBeveledBox(0, 1.02, -0.34, 2.45, 1.32, 1.32, 0.06, M.cityHull);
  civicCourthousePlaza.addBox(0, 0.98, 0.34, 1.45, 0.92, 0.06, M.cityNeonB);
  for (const cx of [-0.96, -0.48, 0, 0.48, 0.96]) {
    civicCourthousePlaza.addBox(cx, 1.02, 0.62, 0.18, 1.32, 0.18, M.chalk);
  }
  civicCourthousePlaza.addBox(0, 1.82, -0.08, 2.68, 0.32, 1.86, M.cityTrim);
  civicCourthousePlaza.addBox(0, 1.82, 0.87, 2.38, 0.1, 0.05, M.cityNeonA);
  addCompactFoliage(civicCourthousePlaza, -1.24, 0.2, 0.88, 0.34, 2, 0.3);
  addCompactFoliage(civicCourthousePlaza, 1.24, 0.2, 0.88, 0.34, 2, 1.8);

  // 25. radarDishArray: Armored telemetry bunker + 3 angled parabolic radar dishes of varied sizes
  const radarDishArray = new MeshBuilder();
  const yRD = addPlinth(radarDishArray, 2.75, 2.3, 0.16, M.concrete);
  radarDishArray.addBox(-0.62, yRD + 0.38, 0.34, 1.05, 0.76, 0.98, M.gunmetal);
  radarDishArray.addBox(-0.62, yRD + 0.44, 0.85, 0.62, 0.14, 0.04, M.amberGlow);
  addDishUnit(radarDishArray, 0.56, yRD, -0.18, 0.74, 0.76, [0.58, -0.45, 0], M.chalk, M.amberGlow);
  addDishUnit(radarDishArray, -0.62, yRD + 0.76, 0.34, 0.38, 0.48, [0.68, 0.52, 0], M.chalk, M.cyanGlow);
  addDishUnit(radarDishArray, -0.42, yRD, -0.68, 0.52, 0.44, [-0.55, 0.35, 0], M.steel, M.amberGlow);

  // 26. cyberParkFountain: Octagonal plaza fountain basin with luminous cyan water, splash spire & corner shrubs
  const cyberParkFountain = new MeshBuilder();
  const yPF = addPlinth(cyberParkFountain, 2.65, 2.65, 0.1, M.concrete);
  cyberParkFountain.addPrism(0, yPF + 0.16, 0, 8, 1.02, 1.08, 0.32, { ...M.cityTrim, capBottom: false });
  cyberParkFountain.addPrism(0, yPF + 0.28, 0, 8, 0.88, 0.88, 0.06, { ...M.cyanSoft, capBottom: false });
  cyberParkFountain.addCylinder(0, yPF + 0.56, 0, 0.16, 0.22, 0.56, 6, M.chalk);
  cyberParkFountain.addPrism(0, yPF + 0.68, 0, 8, 0.48, 0.22, 0.14, M.cityHull);
  cyberParkFountain.addCylinder(0, yPF + 1.06, 0, 0.1, 0.16, 0.48, 6, M.cyanGlow);
  for (const [fx, fz] of [
    [-1.0, -1.0],
    [1.0, -1.0],
    [-1.0, 1.0],
    [1.0, 1.0],
  ]) {
    addCompactFoliage(cyberParkFountain, fx, yPF, fz, 0.34, 2, fx + fz);
  }

  // 27. transitHubPavilion: Open gull-wing cantilevered metro/shuttle canopy sheltering glowing kiosks & benches
  const transitHubPavilion = new MeshBuilder();
  const yTH = addPlinth(transitHubPavilion, 3.0, 2.15, 0.16, M.concrete);
  for (const px of [-0.82, 0.82]) {
    transitHubPavilion.addBox(px, yTH + 0.72, 0, 0.18, 1.44, 0.22, M.cityTrim);
  }
  transitHubPavilion.addBeveledBox(0, yTH + 1.54, -0.44, 2.75, 0.14, 0.96, 0.03, { ...M.cityHull, rot: [-0.18, 0, 0] });
  transitHubPavilion.addBeveledBox(0, yTH + 1.54, 0.44, 2.75, 0.14, 0.96, 0.03, { ...M.cityHull, rot: [0.18, 0, 0] });
  transitHubPavilion.addBox(0, yTH + 1.63, 0.88, 2.65, 0.08, 0.05, M.cityNeonA);
  transitHubPavilion.addBox(-0.34, yTH + 0.48, 0, 0.38, 0.96, 0.22, M.cityTrim);
  transitHubPavilion.addBox(-0.34, yTH + 0.56, 0.12, 0.28, 0.42, 0.04, M.cityNeonB);
  transitHubPavilion.addBox(0.36, yTH + 0.18, 0.28, 0.62, 0.18, 0.28, M.steel);
  transitHubPavilion.addBox(1.24, yTH + 0.68, 0.68, 0.2, 1.36, 0.14, M.cityNeonA);

  // 28. solarMarketCanopy: Tilted sawtooth solar-sail roof array on angled struts shading market kiosks & produce
  const solarMarketCanopy = new MeshBuilder();
  const ySM = addPlinth(solarMarketCanopy, 2.95, 2.25, 0.14, M.concrete);
  for (const sx of [-1.05, 1.05]) {
    for (const sz of [-0.74, 0.74]) {
      solarMarketCanopy.addBox(sx, ySM + 0.66, sz, 0.11, 1.32, 0.11, M.steel);
    }
  }
  for (const px of [-0.84, 0, 0.84]) {
    solarMarketCanopy.addBox(px, ySM + 1.36, 0, 0.78, 0.08, 1.82, { ...M.steel, rot: [0, 0, 0.3] });
    solarMarketCanopy.addBox(px - 0.02, ySM + 1.41, 0, 0.64, 0.03, 1.66, { ...M.cyanSoft, rot: [0, 0, 0.3] });
  }
  solarMarketCanopy.addBox(-0.52, ySM + 0.28, 0.1, 0.74, 0.56, 0.86, M.cityHull);
  solarMarketCanopy.addBox(-0.52, ySM + 0.44, 0.55, 0.54, 0.14, 0.04, M.cityNeonB);
  solarMarketCanopy.addBox(0.48, ySM + 0.24, -0.12, 0.68, 0.48, 0.78, M.cityTrim);
  solarMarketCanopy.addBox(0.48, ySM + 0.52, -0.12, 0.42, 0.18, 0.42, M.amberGlow);
  addCompactFoliage(solarMarketCanopy, 0.96, ySM, 0.66, 0.26, 2, 0.5);

  return {
    coolingTowerTwin: wrap('coolingTowerTwin', coolingTowerTwin),
    solarConcentrator: wrap('solarConcentrator', solarConcentrator),
    plasmaSubstation: wrap('plasmaSubstation', plasmaSubstation),
    desalinationPlant: wrap('desalinationPlant', desalinationPlant),
    wasteIncinerator: wrap('wasteIncinerator', wasteIncinerator),
    cryoStorageSpheres: wrap('cryoStorageSpheres', cryoStorageSpheres),
    scrapRecyclerYard: wrap('scrapRecyclerYard', scrapRecyclerYard),
    cargoContainerYard: wrap('cargoContainerYard', cargoContainerYard),
    orbitalRailTerminal: wrap('orbitalRailTerminal', orbitalRailTerminal),
    droneHangarBay: wrap('droneHangarBay', droneHangarBay),
    automatedDockCrane: wrap('automatedDockCrane', automatedDockCrane),
    neonFuelDepot: wrap('neonFuelDepot', neonFuelDepot),
    highwayCloverleaf: wrap('highwayCloverleaf', highwayCloverleaf),
    freightSiloRow: wrap('freightSiloRow', freightSiloRow),
    hydroponicFarm: wrap('hydroponicFarm', hydroponicFarm),
    botanicalBiodome: wrap('botanicalBiodome', botanicalBiodome),
    verticalGreenhouse: wrap('verticalGreenhouse', verticalGreenhouse),
    sewageTreatmentBasin: wrap('sewageTreatmentBasin', sewageTreatmentBasin),
    waterTankGantry: wrap('waterTankGantry', waterTankGantry),
    civicArenaDome: wrap('civicArenaDome', civicArenaDome),
    nightMarketBazaar: wrap('nightMarketBazaar', nightMarketBazaar),
    holoMonument: wrap('holoMonument', holoMonument),
    modularClinicBlock: wrap('modularClinicBlock', modularClinicBlock),
    civicCourthousePlaza: wrap('civicCourthousePlaza', civicCourthousePlaza),
    radarDishArray: wrap('radarDishArray', radarDishArray),
    cyberParkFountain: wrap('cyberParkFountain', cyberParkFountain),
    transitHubPavilion: wrap('transitHubPavilion', transitHubPavilion),
    solarMarketCanopy: wrap('solarMarketCanopy', solarMarketCanopy),
  };
}
