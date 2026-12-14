/**
 * Solarpunk Biophilic Architecture Prop Models (`src/assets/solarpunk/architecture.ts`)
 * Modeled closely from Ref 01 (Daylight), Ref 02 (Twilight), and Ref 03 (Architecture Sheet).
 *
 * Models (10 — all classified as Solarpunk building props):
 *   1. spSupertreeTower (2x2 Hero Landmark)
 *   2. spConservatoryDome (2x2)
 *   3. spVerticalForestTower (2x2)
 *   4. spRammedEarthHab (1x1)
 *   5. spArtNouveauHall (2x2)
 *   6. spAquaponicsSpiral (1x1)
 *   7. spMarketPavilion (1x1)
 *   8. spSeedLibrary (1x1)
 *   9. spSkybridgeGallery (2x2)
 *  10. spBambooWorkshop (1x1)
 */

import type { MeshBuilder as MeshBuilderType, MeshVec3 } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import {
  SP_LIGHT_AMBER,
  SP_LIGHT_AQUA,
  SP_LIGHT_CORAL,
  SP_MAT,
  addSpArch,
  addSpCanopy,
  addSpDome,
  addSpLantern,
  addSpPuff,
  addSpVine,
} from './botanyAndTerrain.js';

export const ARCHITECTURE_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spSupertreeTower: { hp: 520, radius: 2.55, footprint: 2, explosive: false, kind: 'civic' },
  spConservatoryDome: { hp: 460, radius: 2.45, footprint: 2, explosive: false, kind: 'civic' },
  spVerticalForestTower: { hp: 460, radius: 2.35, footprint: 2, explosive: false, kind: 'urban' },
  spRammedEarthHab: { hp: 240, radius: 1.65, footprint: 1, explosive: false, kind: 'urban' },
  spArtNouveauHall: { hp: 450, radius: 2.45, footprint: 2, explosive: false, kind: 'civic' },
  spAquaponicsSpiral: { hp: 260, radius: 1.55, footprint: 1, explosive: false, kind: 'urban' },
  spMarketPavilion: { hp: 205, radius: 1.65, footprint: 1, explosive: false, kind: 'civic' },
  spSeedLibrary: { hp: 255, radius: 1.6, footprint: 1, explosive: false, kind: 'civic' },
  spSkybridgeGallery: { hp: 460, radius: 2.45, footprint: 2, explosive: false, kind: 'civic' },
  spBambooWorkshop: { hp: 225, radius: 1.6, footprint: 1, explosive: false, kind: 'urban' },
};

export const ARCHITECTURE_BUILDING_PROP_TYPES: readonly string[] = Object.keys(ARCHITECTURE_PROP_STATS);

export const ARCHITECTURE_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  spSupertreeTower: {
    r: SP_LIGHT_AQUA[0],
    g: SP_LIGHT_AQUA[1],
    b: SP_LIGHT_AQUA[2],
    rad: 17.0,
    y: 4.8,
    intensity: 1.05,
  },
  spConservatoryDome: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 15.0,
    y: 1.8,
    intensity: 0.96,
  },
  spVerticalForestTower: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 12.5,
    y: 3.1,
    intensity: 0.72,
  },
  spRammedEarthHab: {
    r: SP_LIGHT_CORAL[0],
    g: SP_LIGHT_CORAL[1],
    b: SP_LIGHT_CORAL[2],
    rad: 9.5,
    y: 1.15,
    intensity: 0.58,
  },
  spArtNouveauHall: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 14.0,
    y: 1.9,
    intensity: 0.88,
  },
  spAquaponicsSpiral: {
    r: SP_LIGHT_AQUA[0],
    g: SP_LIGHT_AQUA[1],
    b: SP_LIGHT_AQUA[2],
    rad: 10.5,
    y: 2.1,
    intensity: 0.74,
  },
  spMarketPavilion: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 11.0,
    y: 1.4,
    intensity: 0.82,
  },
  spSeedLibrary: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 10.0,
    y: 1.5,
    intensity: 0.68,
  },
  spSkybridgeGallery: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 13.0,
    y: 2.6,
    intensity: 0.76,
  },
  spBambooWorkshop: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 9.5,
    y: 1.25,
    intensity: 0.64,
  },
};

export const ARCHITECTURE_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  spSupertreeTower: [
    { x: 0, y: 0.72, z: 1.38, w: 1.18, h: 0.34, yaw: 0, slotType: 'monument' },
    { x: 0, y: 1.92, z: 1.02, w: 1.24, h: 0.62, yaw: 0, slotType: 'billboard' },
  ],
  spVerticalForestTower: [
    { x: 0, y: 1.42, z: 1.26, w: 1.28, h: 0.64, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 2.95, z: -1.26, w: 1.24, h: 0.62, yaw: Math.PI, slotType: 'billboard' },
    { x: 1.26, y: 2.95, z: 0, w: 1.12, h: 0.56, yaw: Math.PI * 0.5, slotType: 'billboard' },
  ],
  spArtNouveauHall: [
    { x: 0, y: 2.48, z: 1.54, w: 1.52, h: 0.58, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 2.48, z: -1.54, w: 1.52, h: 0.58, yaw: Math.PI, slotType: 'billboard' },
  ],
};

export function buildSolarpunkArchitectureProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // ==========================================================================
  // 1. spSupertreeTower (2x2 Hero Landmark — Ref 01, 02, 03)
  // Flared fluted timber-steel trunk draped in fern fronds, overhanging scalloped
  // teal-turquoise PV solar canopy dome, warm honey-amber glowing core + subtle
  // aquamarine twilight canopy bioluminescence!
  // ==========================================================================
  const spSupertreeTower = new MeshBuilder();
  // Circular travertine garden terrace plinth
  spSupertreeTower.addCylinder(0, 0.14, 0, 1.55, 1.72, 0.28, 12, SP_MAT.travertine);
  spSupertreeTower.addCylinder(0, 0.3, 0, 1.34, 1.44, 0.1, 12, SP_MAT.moss);
  // Central flared hourglass core (wide base -> cinched waist -> flaring crown collar)
  spSupertreeTower.addCylinder(0, 1.05, 0, 0.72, 1.18, 1.5, 12, SP_MAT.cedar);
  spSupertreeTower.addCylinder(0, 2.45, 0, 0.64, 0.72, 1.35, 12, SP_MAT.cedarDark);
  spSupertreeTower.addCylinder(0, 3.65, 0, 1.28, 0.66, 1.15, 12, SP_MAT.cedar);
  // 12 sweeping curved structural timber-brass ribs along the flared trunk
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    spSupertreeTower.addPipe(
      [
        [ca * 1.28, 0.24, sa * 1.28],
        [ca * 0.88, 1.35, sa * 0.88],
        [ca * 0.72, 2.45, sa * 0.72],
        [ca * 1.04, 3.45, sa * 1.04],
        [ca * 1.62, 4.18, sa * 1.62],
      ],
      0.068,
      5,
      i % 2 === 0 ? SP_MAT.timberLight : SP_MAT.brass
    );
  }
  // Lush layered vertical fern collar & hanging botanical vines wrapping the trunk
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.14;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Mid-height radiating fern fronds
    spSupertreeTower.addBox(ca * 0.92, 2.68, sa * 0.92, 0.26, 0.08, 0.72, {
      ...(i % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid),
      rot: [0.58, -a, 0],
    });
    spSupertreeTower.addBox(ca * 0.98, 2.15, sa * 0.98, 0.24, 0.08, 0.64, {
      ...SP_MAT.leafDeep,
      rot: [0.78, -a, 0],
    });
    // Lower trunk foliage cushions
    addSpPuff(
      spSupertreeTower,
      ca * 1.05,
      0.88,
      sa * 1.05,
      0.34,
      0.42,
      0.32,
      6,
      i % 2 === 0 ? SP_MAT.leafMid : SP_MAT.leafSun,
      a
    );
    // Hanging canopy edge vines
    if (i % 2 === 0) {
      addSpVine(spSupertreeTower, ca * 1.98, 4.02, sa * 1.98, 0.95, 2000 + i, false);
    }
  }
  // Warm honey-amber glowing core chamber nestled inside the flared throat
  spSupertreeTower.addCylinder(0, 3.82, 0, 0.86, 0.56, 0.66, 10, SP_MAT.amberGlow);
  // Subtle aquamarine bioluminescent underside bowl (glows like Ref 02 at twilight!)
  spSupertreeTower.addCylinder(0, 4.18, 0, 2.08, 1.38, 0.26, 12, SP_MAT.aquaGlowSoft);
  // Overhanging scalloped teal-turquoise PV solar canopy dome
  addSpDome(spSupertreeTower, 0, 4.3, 0, 2.28, 0.96, 4, 12, SP_MAT.solarGlass);
  // 12 radial brass canopy ribs + scalloped outer rim finials
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    spSupertreeTower.addPipe(
      [
        [ca * 0.62, 5.18, sa * 0.62],
        [ca * 1.56, 4.88, sa * 1.56],
        [ca * 2.32, 4.26, sa * 2.32],
      ],
      0.052,
      5,
      SP_MAT.brass
    );
    spSupertreeTower.addCylinder(ca * 2.32, 4.26, sa * 2.32, 0.08, 0.08, 0.14, 6, SP_MAT.brassDark);
  }
  // Crown skylight ring + radiant honey-amber solar oculus dome (Ref 03)
  spSupertreeTower.addCylinder(0, 5.18, 0, 0.78, 0.86, 0.14, 12, SP_MAT.brass);
  addSpDome(spSupertreeTower, 0, 5.24, 0, 0.7, 0.36, 3, 10, SP_MAT.amberGlow);
  // Signage frame plinth at front base
  spSupertreeTower.addBeveledBox(0, 0.72, 1.28, 1.3, 0.44, 0.16, 0.03, SP_MAT.travertine);

  // ==========================================================================
  // 2. spConservatoryDome (2x2 — Ref 01, 02, 03)
  // Geodesic brass-ribbed curved glass dome, visible interior trees, warm glowing
  // amber stained-glass lower arches for twilight!
  // ==========================================================================
  const spConservatoryDome = new MeshBuilder();
  // Stepped circular travertine & brass ring plinth
  spConservatoryDome.addCylinder(0, 0.14, 0, 2.08, 2.18, 0.28, 14, SP_MAT.travertine);
  spConservatoryDome.addCylinder(0, 0.32, 0, 1.98, 2.04, 0.12, 14, SP_MAT.brass);
  // Lower arched warm-amber stained glass drum (lights up gloriously in twilight Ref 02!)
  spConservatoryDome.addCylinder(0, 0.78, 0, 1.88, 1.92, 0.82, 14, SP_MAT.amberGlowSoft);
  // Exterior geodesic glass dome shell (teal-turquoise translucent BIPV glass)
  addSpDome(spConservatoryDome, 0, 1.16, 0, 1.88, 1.62, 4, 14, SP_MAT.solarGlassLight);
  // Interior layered green conservatory foliage peeking through lower/mid shell via lush green reliefs
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    addSpPuff(
      spConservatoryDome,
      Math.cos(a) * 1.48,
      1.38 + (i % 2) * 0.32,
      Math.sin(a) * 1.48,
      0.46,
      0.34,
      0.42,
      6,
      i % 2 === 0 ? SP_MAT.leafMid : SP_MAT.leafSun,
      a
    );
  }
  // 14 curved brass geodesic meridian ribs + 3 horizontal brass ring hoops
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pts: MeshVec3[] = [
      [ca * 1.96, 0.34, sa * 1.96],
      [ca * 1.94, 1.16, sa * 1.94],
      [ca * 1.72, 1.82, sa * 1.72],
      [ca * 1.18, 2.38, sa * 1.18],
      [ca * 0.48, 2.74, sa * 0.48],
    ];
    spConservatoryDome.addPipe(pts, 0.044, 5, SP_MAT.brass);
  }
  for (const [ry, rr] of [
    [1.16, 1.94],
    [1.82, 1.72],
    [2.38, 1.18],
  ]) {
    const ringPts: MeshVec3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      ringPts.push([Math.cos(a) * rr, ry, Math.sin(a) * rr]);
    }
    spConservatoryDome.addPipe(ringPts, 0.04, 5, SP_MAT.brassDark);
  }
  // Arched front botanical entry vestibule
  addSpArch(spConservatoryDome, 0, 0.28, 1.98, 0.96, 0.62, 0.08, SP_MAT.brass, { legHeight: 0.42 });
  spConservatoryDome.addBox(0, 0.68, 1.94, 0.72, 0.78, 0.14, SP_MAT.amberGlow);
  // Skylight lantern cupola at apex
  spConservatoryDome.addCylinder(0, 2.82, 0, 0.5, 0.56, 0.24, 10, SP_MAT.brass);
  spConservatoryDome.addCylinder(0, 2.98, 0, 0.44, 0.48, 0.12, 10, SP_MAT.solarGlassLight);

  // ==========================================================================
  // 3. spVerticalForestTower (2x2 — Bosco Verticale, Ref 01 & 03)
  // Stepped CLT timber & travertine tower with staggered cantilevered balconies
  // holding miniature trees & trailing ivy vines!
  // ==========================================================================
  const spVerticalForestTower = new MeshBuilder();
  spVerticalForestTower.addBeveledBox(0, 0.18, 0, 2.86, 0.36, 2.66, 0.06, SP_MAT.travertine);
  // Main vertical CLT timber & ward-tinted travertine tower core
  spVerticalForestTower.addBeveledBox(0, 2.48, 0, 2.18, 4.3, 2.02, 0.08, SP_MAT.wardHull);
  // Warm vertical CLT timber facade pilasters on corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      spVerticalForestTower.addBox(sx * 1.06, 2.48, sz * 0.98, 0.22, 4.34, 0.22, SP_MAT.cedar);
    }
  }
  // Staggered cantilevered balconies across 4 stories with miniature trees & hanging ivy
  const balconySpecs: ReadonlyArray<[number, number, number, number, number, number]> = [
    [-0.55, 1.12, 1.18, 1.24, 0.54, 1],
    [0.62, 1.88, 1.18, 1.18, 0.54, 2],
    [-0.48, 2.74, 1.18, 1.28, 0.54, 3],
    [0.54, 3.58, 1.18, 1.2, 0.54, 4],
    [1.24, 1.48, -0.34, 0.52, 1.18, 5],
    [1.24, 2.52, 0.38, 0.52, 1.16, 6],
    [1.24, 3.68, -0.26, 0.52, 1.14, 7],
    [-1.24, 1.72, 0.36, 0.52, 1.18, 8],
    [-1.24, 2.94, -0.32, 0.52, 1.16, 9],
    [0.24, 2.18, -1.16, 1.36, 0.52, 10],
    [-0.36, 3.42, -1.16, 1.26, 0.52, 11],
  ];
  for (const [bx, by, bz, bw, bd, idx] of balconySpecs) {
    // Travertine balcony slab + timber planter parapet
    spVerticalForestTower.addBeveledBox(bx, by, bz, bw, 0.14, bd, 0.025, SP_MAT.travertine);
    spVerticalForestTower.addBox(bx, by + 0.18, bz, bw * 0.94, 0.22, bd * 0.92, SP_MAT.timberLight);
    // Warm recessed window behind balcony
    const onZ = Math.abs(bz) > 1.05;
    spVerticalForestTower.addBox(
      onZ ? bx : bx * 0.85,
      by + 0.36,
      onZ ? bz * 0.86 : bz,
      onZ ? bw * 0.72 : 0.08,
      0.44,
      onZ ? 0.08 : bd * 0.72,
      idx % 3 === 0 ? SP_MAT.solarGlass : SP_MAT.amberGlowSoft
    );
    // Miniature balcony tree + shrub + trailing vine
    spVerticalForestTower.addCylinder(bx, by + 0.42, bz, 0.04, 0.055, 0.32, 5, SP_MAT.bark);
    addSpPuff(
      spVerticalForestTower,
      bx,
      by + 0.68,
      bz,
      0.3,
      0.26,
      0.28,
      6,
      idx % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid,
      idx * 0.7
    );
    if (idx % 2 === 1) {
      const edgeX = bx + (bx > 0 ? bw * 0.42 : -bw * 0.42);
      const edgeZ = bz + (bz > 0 ? bd * 0.42 : -bd * 0.42);
      addSpVine(spVerticalForestTower, edgeX, by + 0.16, edgeZ, 0.58, 2200 + idx, false);
    }
  }
  // Lush rooftop forest garden deck with 3 small trees
  spVerticalForestTower.addBeveledBox(0, 4.68, 0, 2.28, 0.18, 2.12, 0.04, SP_MAT.travertine);
  spVerticalForestTower.addBox(0, 4.78, 0, 1.96, 0.08, 1.8, SP_MAT.moss);
  for (const [tx, tz, tr, s] of [
    [-0.54, -0.36, 0.44, 2251],
    [0.52, 0.34, 0.42, 2252],
    [0.06, -0.44, 0.36, 2253],
  ]) {
    spVerticalForestTower.addCylinder(tx, 4.98, tz, 0.05, 0.075, 0.38, 6, SP_MAT.bark);
    addSpCanopy(spVerticalForestTower, tx, 5.32, tz, tr, s, { squash: 0.68, lobeCount: 5 });
  }
  // Lower signage plaque surround
  spVerticalForestTower.addBox(0, 1.42, 1.14, 1.24, 0.44, 0.14, SP_MAT.cedar);

  // ==========================================================================
  // 4. spRammedEarthHab (1x1 — Ref 01 & 03)
  // Curved horseshoe adobe/rammed-earth courtyard residence with terracotta tiled
  // roof, wood louvers, and rooftop herb planter boxes!
  // ==========================================================================
  const spRammedEarthHab = new MeshBuilder();
  // Warm stone courtyard floor
  spRammedEarthHab.addCylinder(0, 0.07, 0, 1.38, 1.44, 0.14, 12, SP_MAT.travertineWarm);
  // Horseshoe curved rammed-earth walls (7 segments spanning -20 deg to +200 deg, opening toward +Z)
  const segCount = 7;
  const arcR = 0.96;
  for (let i = 0; i < segCount; i++) {
    const a = -0.22 + (i / (segCount - 1)) * (Math.PI + 0.44);
    const sx = Math.cos(a) * arcR;
    const sz = -Math.sin(a) * arcR;
    const yaw = a - Math.PI * 0.5;
    // Stratified lower/upper rammed-earth wall courses
    spRammedEarthHab.addBox(sx, 0.44, sz, 0.58, 0.64, 0.52, { ...SP_MAT.rammedEarth, rot: [0, yaw, 0] });
    spRammedEarthHab.addBox(sx, 0.88, sz, 0.56, 0.26, 0.5, { ...SP_MAT.wardHull, rot: [0, yaw, 0] });
    // Sloped terracotta roof tile cap
    spRammedEarthHab.addBox(sx, 1.12, sz, 0.62, 0.18, 0.66, {
      ...SP_MAT.terracotta,
      rot: [0.18, yaw, 0],
    });
    // Warm glowing arched window or wooden louver facing courtyard
    const ix = Math.cos(a) * (arcR - 0.27);
    const iz = -Math.sin(a) * (arcR - 0.27);
    spRammedEarthHab.addBox(ix, 0.56, iz, 0.24, 0.34, 0.06, {
      ...(i % 2 === 1 ? SP_MAT.amberGlowSoft : SP_MAT.cedarDark),
      rot: [0, yaw, 0],
    });
    // Rooftop herb planter boxes on alternating roof sections
    if (i === 1 || i === 3 || i === 5) {
      spRammedEarthHab.addBox(sx, 1.24, sz, 0.42, 0.12, 0.28, { ...SP_MAT.cedar, rot: [0, yaw, 0] });
      addSpPuff(spRammedEarthHab, sx, 1.36, sz, 0.22, 0.12, 0.18, 5, i === 3 ? SP_MAT.leafSun : SP_MAT.leafMid, yaw);
    }
  }
  // Courtyard shade tree / planter pot
  spRammedEarthHab.addCylinder(0, 0.22, 0.08, 0.2, 0.16, 0.22, 7, SP_MAT.terracotta);
  addSpPuff(spRammedEarthHab, 0, 0.42, 0.08, 0.22, 0.18, 0.22, 6, SP_MAT.leafSun, 0.4);

  // ==========================================================================
  // 5. spArtNouveauHall (2x2 — Ref 03)
  // Sweeping curved limestone vault with whiplash brass arches and serene
  // teal/warm-amber clerestory windows!
  // ==========================================================================
  const spArtNouveauHall = new MeshBuilder();
  spArtNouveauHall.addBeveledBox(0, 0.16, 0, 3.68, 0.32, 3.04, 0.06, SP_MAT.travertine);
  // Sweeping parabolic limestone vault shell (layered arched hull segments along X)
  const vaultBands: ReadonlyArray<[number, number, number]> = [
    [0.58, 2.74, 0.62],
    [1.14, 2.52, 0.56],
    [1.64, 2.08, 0.48],
    [2.06, 1.48, 0.42],
    [2.38, 0.84, 0.28],
  ];
  for (let i = 0; i < vaultBands.length; i++) {
    const [vy, vd, vh] = vaultBands[i];
    spArtNouveauHall.addBeveledBox(0, vy, 0, 3.16, vh, vd, 0.05, i < 2 ? SP_MAT.wardHull : SP_MAT.travertine);
  }
  // Elevated teal-glass clerestory ridge monitor running down the crown
  spArtNouveauHall.addBeveledBox(0, 2.74, 0, 2.94, 0.48, 0.72, 0.04, SP_MAT.solarGlassLight);
  spArtNouveauHall.addBeveledBox(0, 3.02, 0, 3.08, 0.12, 0.86, 0.03, SP_MAT.travertine);
  for (let ix = -3; ix <= 3; ix++) {
    spArtNouveauHall.addBox(ix * 0.44, 2.74, 0, 0.06, 0.5, 0.76, SP_MAT.brass);
  }
  // Front & back sweeping Art Nouveau whiplash brass portal arches + stained-glass infill
  for (const sz of [-1, 1]) {
    addSpArch(spArtNouveauHall, 0, 0.28, sz * 1.42, 2.28, 1.56, 0.11, SP_MAT.brass, { steps: 12, legHeight: 0.22 });
    addSpArch(spArtNouveauHall, 0, 0.28, sz * 1.46, 1.58, 1.12, 0.075, SP_MAT.brassDark, {
      steps: 10,
      legHeight: 0.18,
    });
    // Warm-amber lower stained-glass window + teal upper fanlight
    spArtNouveauHall.addBox(0, 0.88, sz * 1.38, 1.56, 1.02, 0.08, SP_MAT.amberGlowSoft);
    spArtNouveauHall.addBox(0, 1.58, sz * 1.36, 1.14, 0.48, 0.08, SP_MAT.solarGlassLight);
    // Signage frieze lintel above front/rear portals
    spArtNouveauHall.addBeveledBox(0, 2.48, sz * 1.42, 1.66, 0.42, 0.18, 0.03, SP_MAT.wardTrim);
  }
  // Side sweeping Art Nouveau arched glass bays
  for (const sx of [-1, 1]) {
    addSpArch(spArtNouveauHall, sx * 1.62, 0.28, 0, 2.18, 1.64, 0.1, SP_MAT.brass, { alongZ: true, legHeight: 0.2 });
    spArtNouveauHall.addBox(sx * 1.58, 0.96, 0, 0.08, 1.16, 1.72, SP_MAT.solarGlass);
    spArtNouveauHall.addBox(sx * 1.6, 0.74, 0, 0.09, 0.64, 0.92, SP_MAT.amberGlowSoft);
  }

  // ==========================================================================
  // 6. spAquaponicsSpiral (1x1 — Ref 03)
  // Glass core cylinder wrapped by helical ascending turquoise water troughs
  // and bright green terraced crop trays!
  // ==========================================================================
  const spAquaponicsSpiral = new MeshBuilder();
  spAquaponicsSpiral.addCylinder(0, 0.12, 0, 1.06, 1.14, 0.24, 12, SP_MAT.travertine);
  // Central tall glass & brass conservatory cylinder
  spAquaponicsSpiral.addCylinder(0, 1.56, 0, 0.56, 0.56, 2.74, 12, SP_MAT.solarGlassLight);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    spAquaponicsSpiral.addCylinder(Math.cos(a) * 0.57, 1.56, Math.sin(a) * 0.57, 0.032, 0.032, 2.74, 5, SP_MAT.brass);
  }
  // Wooden top cap
  spAquaponicsSpiral.addCylinder(0, 2.98, 0, 0.64, 0.62, 0.16, 12, SP_MAT.timberLight);
  // Helical ascending terracotta/timber trough + turquoise water channel + green crop strip (3.2 full turns)
  const helixSteps = 34;
  const troughPts: MeshVec3[] = [];
  const waterPts: MeshVec3[] = [];
  for (let i = 0; i <= helixSteps; i++) {
    const t = i / helixSteps;
    const ang = t * Math.PI * 2 * 3.15;
    const hr = 0.88;
    const hy = 0.28 + t * 2.48;
    troughPts.push([Math.cos(ang) * hr, hy, Math.sin(ang) * hr]);
    waterPts.push([Math.cos(ang) * (hr - 0.02), hy + 0.08, Math.sin(ang) * (hr - 0.02)]);
    if (i % 2 === 1 && i < helixSteps) {
      addSpPuff(
        spAquaponicsSpiral,
        Math.cos(ang) * (hr + 0.06),
        hy + 0.15,
        Math.sin(ang) * (hr + 0.06),
        0.13,
        0.09,
        0.13,
        5,
        i % 4 === 1 ? SP_MAT.leafSun : SP_MAT.leafMid,
        ang
      );
    }
  }
  spAquaponicsSpiral.addPipe(troughPts, 0.14, 6, SP_MAT.timberLight);
  spAquaponicsSpiral.addPipe(waterPts, 0.095, 6, SP_MAT.aquaGlowSoft);

  // ==========================================================================
  // 7. spMarketPavilion (1x1 — Ref 03)
  // Open-sided curved bamboo trusses & cream canvas shade canopy over warm
  // timber stalls, terracotta jars, and hanging amber lanterns!
  // ==========================================================================
  const spMarketPavilion = new MeshBuilder();
  spMarketPavilion.addBeveledBox(0, 0.08, 0, 2.18, 0.16, 1.98, 0.03, SP_MAT.travertineWarm);
  // 3 graceful arched laminated-bamboo trusses along Z
  for (const tz of [-0.76, 0, 0.76]) {
    addSpArch(spMarketPavilion, 0, 0.14, tz, 1.92, 0.72, 0.06, SP_MAT.timberLight, { steps: 10, legHeight: 0.96 });
  }
  // Curved cream canvas tensile roof spanning the trusses
  for (let i = 0; i < 6; i++) {
    const t0 = (i + 0.5) / 6;
    const ang = (t0 - 0.5) * Math.PI * 0.78;
    const rx = Math.sin(ang) * 0.98;
    const ry = 1.12 + Math.cos(ang) * 0.74;
    spMarketPavilion.addBox(rx, ry, 0, 0.42, 0.06, 1.82, {
      ...SP_MAT.canvas,
      rot: [0, 0, -ang * 0.92],
    });
  }
  // Twin warm timber market stalls inside with fresh produce crates & terracotta amphorae
  for (const sx of [-0.52, 0.52]) {
    spMarketPavilion.addBeveledBox(sx, 0.42, 0, 0.48, 0.52, 1.16, 0.025, SP_MAT.cedar);
    spMarketPavilion.addBox(sx, 0.7, 0, 0.54, 0.06, 1.24, SP_MAT.timberLight);
    // Produce baskets (greens, golden squash, coral fruit)
    spMarketPavilion.addBox(sx, 0.78, -0.34, 0.34, 0.12, 0.32, SP_MAT.leafSun);
    spMarketPavilion.addBox(sx, 0.78, 0.04, 0.34, 0.12, 0.3, SP_MAT.blossomGold);
    spMarketPavilion.addBox(sx, 0.78, 0.4, 0.32, 0.12, 0.28, SP_MAT.blossomCoral);
    // Terracotta jars beside stall corners
    addSpPuff(spMarketPavilion, sx * 1.48, 0.32, 0.56, 0.13, 0.18, 0.13, 6, SP_MAT.terracotta);
  }
  // Hanging warm amber lanterns at the 4 eaves
  for (const sx of [-0.88, 0.88]) {
    for (const sz of [-0.72, 0.72]) {
      addSpLantern(spMarketPavilion, sx, 1.06, sz, 0.085, true);
    }
  }

  // ==========================================================================
  // 8. spSeedLibrary (1x1 — Ref 03)
  // Rounded limestone-and-cedar sanctuary with arched timber doorway, stained-glass
  // rose window, and terraced side planters!
  // ==========================================================================
  const spSeedLibrary = new MeshBuilder();
  spSeedLibrary.addBeveledBox(0, 0.12, 0, 2.24, 0.24, 2.04, 0.04, SP_MAT.travertineWarm);
  // Sanctuary limestone nave body
  spSeedLibrary.addBeveledBox(0, 0.88, -0.06, 1.48, 1.28, 1.56, 0.06, SP_MAT.wardHull);
  // Curved barrel-vaulted cedar shingle roof
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const ang = (t - 0.5) * Math.PI * 0.86;
    const rx = Math.sin(ang) * 0.82;
    const ry = 1.42 + Math.cos(ang) * 0.62;
    spSeedLibrary.addBox(rx, ry, -0.06, 0.34, 0.1, 1.66, {
      ...(i % 2 === 0 ? SP_MAT.cedar : SP_MAT.wardTrim),
      rot: [0, 0, -ang * 0.9],
    });
  }
  // Arched front gable + recessed cedar timber doorway
  addSpArch(spSeedLibrary, 0, 0.22, 0.78, 0.72, 0.48, 0.065, SP_MAT.travertine, { legHeight: 0.34 });
  spSeedLibrary.addBox(0, 0.58, 0.74, 0.52, 0.72, 0.12, SP_MAT.cedarDark);
  // Ornate stained-glass rose window above doorway (glowing amber + coral + teal petals)
  spSeedLibrary.addCylinder(0, 1.44, 0.74, 0.34, 0.34, 0.09, 10, { axis: 'z', ...SP_MAT.brass });
  spSeedLibrary.addCylinder(0, 1.44, 0.77, 0.27, 0.27, 0.06, 10, { axis: 'z', ...SP_MAT.amberGlow });
  spSeedLibrary.addCylinder(0, 1.44, 0.79, 0.14, 0.14, 0.05, 8, { axis: 'z', ...SP_MAT.coralGlow });
  // Terraced side planter steps flanking left & right walls
  for (const sx of [-1, 1]) {
    for (let step = 0; step < 3; step++) {
      const sy = 0.26 + step * 0.18;
      const sz = 0.42 - step * 0.42;
      spSeedLibrary.addBox(sx * 0.94, sy, sz, 0.38, 0.24, 0.44, SP_MAT.travertine);
      addSpPuff(
        spSeedLibrary,
        sx * 0.94,
        sy + 0.18,
        sz,
        0.18,
        0.11,
        0.18,
        5,
        step % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid
      );
    }
    // Potted cypress beside entry
    spSeedLibrary.addCone(sx * 0.56, 0.54, 0.84, 0.14, 0.48, 6, SP_MAT.leafDeep);
  }

  // ==========================================================================
  // 9. spSkybridgeGallery (2x2 — Ref 03)
  // Twin pale sandstone towers bridged by an elevated vine-draped arched glass skybridge!
  // ==========================================================================
  const spSkybridgeGallery = new MeshBuilder();
  for (const sx of [-1.24, 1.24]) {
    // Tower base plinth & stepped sandstone shaft
    spSkybridgeGallery.addBeveledBox(sx, 0.16, 0, 1.26, 0.32, 1.44, 0.05, SP_MAT.travertineWarm);
    spSkybridgeGallery.addBeveledBox(sx, 1.38, 0, 1.04, 2.18, 1.18, 0.06, SP_MAT.wardHull);
    spSkybridgeGallery.addBeveledBox(sx, 2.92, 0, 0.92, 1.08, 1.04, 0.05, SP_MAT.travertine);
    // Decorative stone cornice & rooftop garden parapet
    spSkybridgeGallery.addBeveledBox(sx, 3.52, 0, 1.06, 0.18, 1.18, 0.03, SP_MAT.travertineWarm);
    spSkybridgeGallery.addBox(sx, 3.64, 0, 0.8, 0.08, 0.9, SP_MAT.moss);
    addSpPuff(spSkybridgeGallery, sx, 3.82, 0, 0.32, 0.22, 0.32, 6, SP_MAT.leafSun, sx);
    // Arched tall windows on front & back faces
    for (const sz of [-1, 1]) {
      spSkybridgeGallery.addBox(sx, 1.18, sz * 0.6, 0.38, 0.88, 0.06, SP_MAT.solarGlass);
      spSkybridgeGallery.addBox(sx, 2.94, sz * 0.53, 0.36, 0.52, 0.06, SP_MAT.amberGlowSoft);
    }
  }
  // Elevated arched stone & glass skybridge joining the twin towers
  addSpArch(spSkybridgeGallery, 0, 1.56, 0.34, 1.88, 0.42, 0.08, SP_MAT.travertine);
  addSpArch(spSkybridgeGallery, 0, 1.56, -0.34, 1.88, 0.42, 0.08, SP_MAT.travertine);
  spSkybridgeGallery.addBeveledBox(0, 2.02, 0, 1.86, 0.18, 0.84, 0.03, SP_MAT.travertineWarm);
  // Glass gallery enclosure + curved skylight canopy
  spSkybridgeGallery.addBox(0, 2.42, 0, 1.78, 0.64, 0.72, SP_MAT.solarGlassLight);
  spSkybridgeGallery.addBeveledBox(0, 2.8, 0, 1.84, 0.12, 0.82, 0.03, SP_MAT.brass);
  for (const bx of [-0.56, 0, 0.56]) {
    spSkybridgeGallery.addBox(bx, 2.44, 0, 0.06, 0.68, 0.78, SP_MAT.brass);
  }
  // Cascading vines draped gracefully beneath the arched skybridge (Ref 03!)
  for (let i = 0; i < 6; i++) {
    const vx = -0.72 + i * 0.29;
    addSpVine(spSkybridgeGallery, vx, 2.12, 0.42, 0.68 + (i % 2) * 0.22, 2900 + i, i % 3 === 1);
    addSpVine(spSkybridgeGallery, vx, 2.12, -0.42, 0.58 + ((i + 1) % 2) * 0.2, 2920 + i, false);
  }

  // ==========================================================================
  // 10. spBambooWorkshop (1x1 — Ref 03)
  // Curved laminated-bamboo trusses, skylight turquoise solar-shingle roof,
  // and open timber/copper craft bays!
  // ==========================================================================
  const spBambooWorkshop = new MeshBuilder();
  spBambooWorkshop.addBeveledBox(0, 0.09, 0, 2.26, 0.18, 2.06, 0.04, SP_MAT.travertineWarm);
  // Rear & side low craft walls + open arched front bays
  spBambooWorkshop.addBox(0, 0.56, -0.86, 1.98, 0.78, 0.16, SP_MAT.wardHull);
  for (const sx of [-0.94, 0, 0.94]) {
    spBambooWorkshop.addBox(sx, 0.68, 0.82, 0.14, 1.04, 0.14, SP_MAT.timberLight);
    spBambooWorkshop.addBox(sx, 0.68, -0.82, 0.14, 1.04, 0.14, SP_MAT.timberLight);
  }
  // Curved laminated-bamboo gable trusses
  for (const sz of [-0.82, 0, 0.82]) {
    addSpArch(spBambooWorkshop, 0, 0.76, sz, 1.94, 0.76, 0.055, SP_MAT.timberLight, { steps: 8 });
  }
  // Pitched turquoise solar-shingle roof + translucent glass ridge skylight (Ref 03)
  for (const sx of [-1, 1]) {
    spBambooWorkshop.addBox(sx * 0.58, 1.54, 0, 1.24, 0.09, 2.04, {
      ...SP_MAT.solarGlass,
      rot: [0, 0, -sx * 0.52],
    });
    // Skylight glass upper strip
    spBambooWorkshop.addBox(sx * 0.28, 1.74, 0, 0.52, 0.06, 1.88, {
      ...SP_MAT.solarGlassLight,
      rot: [0, 0, -sx * 0.52],
    });
  }
  spBambooWorkshop.addBox(0, 1.88, 0, 0.14, 0.12, 2.08, SP_MAT.cedar);
  // Interior timber workbenches & stacked copper/lumber craft bays
  spBambooWorkshop.addBeveledBox(-0.46, 0.42, -0.1, 0.64, 0.44, 0.96, 0.02, SP_MAT.cedar);
  spBambooWorkshop.addBeveledBox(0.46, 0.42, -0.1, 0.64, 0.44, 0.96, 0.02, SP_MAT.cedar);
  spBambooWorkshop.addCylinder(0.46, 0.72, -0.1, 0.11, 0.11, 0.68, 6, { axis: 'z', ...SP_MAT.copper });
  spBambooWorkshop.addBox(-0.46, 0.72, -0.1, 0.42, 0.14, 0.72, SP_MAT.timberLight);
  // Warm interior workshop glow
  spBambooWorkshop.addBox(0, 1.06, -0.74, 1.38, 0.28, 0.06, SP_MAT.amberGlowSoft);

  return {
    spSupertreeTower: wrap('spSupertreeTower', spSupertreeTower),
    spConservatoryDome: wrap('spConservatoryDome', spConservatoryDome),
    spVerticalForestTower: wrap('spVerticalForestTower', spVerticalForestTower),
    spRammedEarthHab: wrap('spRammedEarthHab', spRammedEarthHab),
    spArtNouveauHall: wrap('spArtNouveauHall', spArtNouveauHall),
    spAquaponicsSpiral: wrap('spAquaponicsSpiral', spAquaponicsSpiral),
    spMarketPavilion: wrap('spMarketPavilion', spMarketPavilion),
    spSeedLibrary: wrap('spSeedLibrary', spSeedLibrary),
    spSkybridgeGallery: wrap('spSkybridgeGallery', spSkybridgeGallery),
    spBambooWorkshop: wrap('spBambooWorkshop', spBambooWorkshop),
  };
}
