/**
 * Wave 5 Living Cyberpunk City Buildings, Transit & Street Illumination Props for MALFUTURE: Neon Monolith.
 *
 * Exports:
 *   - buildWave5CityProps({ MeshBuilder, M, makePart, makeModel }) -> 8 prop models
 *   - WAVE5_CITY_PROP_STATS -> destructibility & radius stats
 *   - WAVE5_COLORED_PROP_TYPES -> list of Wave 5 props supporting district color tinting
 *   - WAVE5_LIGHT_EMITTERS -> point light colors & radii for nearby neon illumination
 */

import type { MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import type { CityPropStat } from './cityPropsWave4.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from './models.js';

export interface CityLightEmitter {
  r: number;
  g: number;
  b: number;
  rad: number;
  y: number;
  intensity: number;
}

export const WAVE5_CITY_PROP_STATS: Record<string, CityPropStat> = {
  neonCapsuleHotel: { hp: 280, radius: 1.75, footprint: 1, explosive: false, kind: 'civic' },
  monorailStation: { hp: 310, radius: 1.95, footprint: 1, explosive: false, kind: 'urban' },
  skyGardenTerrace: { hp: 295, radius: 1.8, footprint: 1, explosive: false, kind: 'civic' },
  synthBroadcastSpire: { hp: 230, radius: 1.5, footprint: 1, explosive: false, kind: 'urban' },
  holoArcadePlaza: { hp: 225, radius: 1.8, footprint: 1, explosive: false, kind: 'civic' },
  orbitalLiftAnchor: { hp: 360, radius: 2.0, footprint: 1, explosive: false, kind: 'urban' },
  substationRelayTower: { hp: 210, radius: 1.6, footprint: 1, explosive: true, kind: 'urban' },
  cyberBazaarPavilion: { hp: 165, radius: 1.75, footprint: 1, explosive: false, kind: 'civic' },
};

export const WAVE5_COLORED_PROP_TYPES: string[] = [
  'neonCapsuleHotel',
  'monorailStation',
  'skyGardenTerrace',
  'synthBroadcastSpire',
  'holoArcadePlaza',
  'orbitalLiftAnchor',
  'substationRelayTower',
  'cyberBazaarPavilion',
];

export const WAVE5_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  neonCapsuleHotel: { r: 0.25, g: 0.9, b: 1.0, rad: 12.5, y: 2.6, intensity: 0.85 },
  monorailStation: { r: 0.3, g: 0.86, b: 1.0, rad: 12.0, y: 2.1, intensity: 0.8 },
  skyGardenTerrace: { r: 0.45, g: 1.0, b: 0.65, rad: 11.5, y: 2.4, intensity: 0.72 },
  synthBroadcastSpire: { r: 1.0, g: 0.38, b: 0.25, rad: 13.0, y: 4.2, intensity: 0.9 },
  holoArcadePlaza: { r: 1.0, g: 0.78, b: 0.28, rad: 12.0, y: 1.8, intensity: 0.85 },
  orbitalLiftAnchor: { r: 1.0, g: 0.64, b: 0.22, rad: 12.0, y: 2.8, intensity: 0.75 },
  substationRelayTower: { r: 0.28, g: 0.96, b: 1.0, rad: 12.0, y: 2.5, intensity: 0.92 },
  cyberBazaarPavilion: { r: 1.0, g: 0.72, b: 0.24, rad: 11.0, y: 1.5, intensity: 0.88 },
};

export function buildWave5CityProps({ MeshBuilder, M, makePart, makeModel }: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });
  const addPlinth = (mb: MeshBuilderType, w: number, d: number, h = 0.2, mat: MaterialDef = M.concrete): number => {
    mb.addBox(0, h * 0.5, 0, w, h, d, mat);
    return h;
  };

  // 1. neonCapsuleHotel: Stacked cantilevered sleeping pod modules + vertical neon blade + rooftop bar
  const neonCapsuleHotel = new MeshBuilder();
  const yNH = addPlinth(neonCapsuleHotel, 2.75, 2.35, 0.2, M.concrete);
  neonCapsuleHotel.addBeveledBox(0, yNH + 1.55, -0.08, 1.52, 3.1, 1.44, 0.08, M.cityHull);
  for (let fl = 0; fl < 4; fl++) {
    const fy = yNH + 0.52 + fl * 0.72;
    const xOff = fl % 2 === 0 ? -0.32 : 0.32;
    neonCapsuleHotel.addBeveledBox(xOff, fy, 0.62, 0.98, 0.44, 0.54, 0.05, M.cityTrim);
    neonCapsuleHotel.addBox(xOff, fy, 0.9, 0.74, 0.16, 0.05, fl % 2 === 0 ? M.cityNeonA : M.cityNeonB);
  }
  neonCapsuleHotel.addBox(-0.92, yNH + 1.8, 0.24, 0.16, 2.15, 0.58, M.cityTrim);
  neonCapsuleHotel.addBox(-1.01, yNH + 1.8, 0.24, 0.04, 1.92, 0.42, M.cityNeonA);
  neonCapsuleHotel.addBox(0.24, yNH + 3.22, 0.1, 0.96, 0.22, 0.92, M.steel);
  neonCapsuleHotel.addCylinder(-0.34, yNH + 3.65, -0.25, 0.03, 0.06, 1.05, 6, M.steel);
  neonCapsuleHotel.addBox(-0.34, yNH + 4.18, -0.25, 0.14, 0.14, 0.14, M.redNeon);

  // 2. monorailStation: Elevated transit deck, streamlined parked carriage & illuminated platform strips
  const monorailStation = new MeshBuilder();
  const yMS = addPlinth(monorailStation, 3.35, 2.15, 0.18, M.concrete);
  for (const rx of [-1.05, 0, 1.05]) {
    monorailStation.addBox(rx, yMS + 0.65, -0.62, 0.24, 1.3, 0.24, M.cityTrim);
    monorailStation.addBox(rx, yMS + 0.65, 0.62, 0.24, 1.3, 0.24, M.cityTrim);
  }
  monorailStation.addBeveledBox(0, yMS + 1.32, 0, 3.2, 0.22, 1.62, 0.05, M.cityHull);
  monorailStation.addBox(0, yMS + 1.44, 0.74, 3.0, 0.06, 0.08, M.cityNeonA);
  monorailStation.addBox(0, yMS + 1.44, -0.74, 3.0, 0.06, 0.08, M.cityNeonA);
  // Sleek transit car atop deck
  monorailStation.addBeveledBox(0, yMS + 1.72, 0, 2.38, 0.48, 0.68, 0.1, M.chalk);
  monorailStation.addBox(0, yMS + 1.76, 0.35, 1.85, 0.18, 0.03, M.cyanGlow);
  monorailStation.addBox(0, yMS + 1.76, -0.35, 1.85, 0.18, 0.03, M.cyanGlow);
  monorailStation.addBeveledBox(0, yMS + 2.36, 0, 2.68, 0.12, 1.76, 0.04, M.cityTrim);
  monorailStation.addBox(0, yMS + 2.43, 0, 1.9, 0.06, 0.42, M.cityNeonB);

  // 3. skyGardenTerrace: Terraced eco-brutalist residential ziggurat with glowing conservatory tiers
  const skyGardenTerrace = new MeshBuilder();
  const ySG = addPlinth(skyGardenTerrace, 2.9, 2.75, 0.2, M.concrete);
  const tiers = [
    { y: 0.42, w: 2.35, h: 0.84, d: 2.2, glow: M.cityNeonB },
    { y: 1.24, w: 1.8, h: 0.82, d: 1.7, glow: M.greenGlow },
    { y: 2.04, w: 1.26, h: 0.82, d: 1.2, glow: M.cityNeonA },
    { y: 2.78, w: 0.78, h: 0.68, d: 0.78, glow: M.amberGlow },
  ];
  for (const t of tiers) {
    skyGardenTerrace.addBeveledBox(0, ySG + t.y, 0, t.w, t.h, t.d, 0.06, M.cityHull);
    skyGardenTerrace.addBox(0, ySG + t.y + t.h * 0.24, t.d * 0.5 + 0.02, t.w * 0.76, 0.14, 0.05, t.glow);
    skyGardenTerrace.addBox(t.w * 0.5 + 0.02, ySG + t.y + t.h * 0.24, 0, 0.05, 0.14, t.d * 0.72, t.glow);
  }
  for (const [fx, fy, fz] of [
    [-0.92, 0.92, 0.82],
    [0.88, 0.92, -0.78],
    [-0.62, 1.74, -0.58],
    [0.58, 1.74, 0.56],
  ]) {
    skyGardenTerrace.addPrism(fx, ySG + fy, fz, 5, 0.28, 0.42, 0.42, { ...M.foliageSun, capBottom: false });
  }

  // 4. synthBroadcastSpire: Tall tapered telecom tower with concentric neon halos + dish array
  const synthBroadcastSpire = new MeshBuilder();
  const ySB = addPlinth(synthBroadcastSpire, 2.4, 2.4, 0.22, M.concrete);
  synthBroadcastSpire.addBeveledBox(0, ySB + 0.52, 0, 1.65, 1.04, 1.65, 0.08, M.cityHullMatte);
  synthBroadcastSpire.addCylinder(0, ySB + 2.55, 0, 0.14, 0.44, 3.15, 8, { ...M.cityTrim, capBottom: false });
  const haloRings: Array<[number, number, MaterialDef]> = [
    [1.85, 0.74, M.cityNeonA],
    [2.7, 0.56, M.cityNeonB],
    [3.45, 0.4, M.redNeon],
  ];
  for (const [ry, rr, mat] of haloRings) {
    synthBroadcastSpire.addPrism(0, ySB + ry, 0, 8, rr, rr, 0.12, { ...mat, capBottom: false });
  }
  synthBroadcastSpire.addCylinder(0, ySB + 4.45, 0, 0.03, 0.1, 0.95, 6, M.steel);
  synthBroadcastSpire.addBox(0, ySB + 4.96, 0, 0.18, 0.18, 0.18, M.amberGlow);

  // 5. holoArcadePlaza: Entertainment complex with glowing wedge marquee, holographic roof cube & Neon steps
  const holoArcadePlaza = new MeshBuilder();
  const yHA = addPlinth(holoArcadePlaza, 3.0, 2.55, 0.18, M.concrete);
  holoArcadePlaza.addBeveledBox(0, yHA + 0.68, -0.22, 2.45, 1.36, 1.68, 0.07, M.cityHull);
  holoArcadePlaza.addBox(0, yHA + 0.92, 0.65, 2.15, 0.52, 0.12, M.cityTrim);
  holoArcadePlaza.addBox(0, yHA + 0.92, 0.73, 1.94, 0.36, 0.05, M.cityNeonA);
  holoArcadePlaza.addBox(-0.62, yHA + 0.32, 0.76, 0.68, 0.44, 0.1, M.cityNeonB);
  holoArcadePlaza.addBox(0.62, yHA + 0.32, 0.76, 0.68, 0.44, 0.1, M.yellowScreen);
  holoArcadePlaza.addBox(0, yHA + 1.54, -0.22, 0.88, 0.34, 0.88, M.steel);
  holoArcadePlaza.addBox(0, yHA + 1.98, -0.22, 0.56, 0.56, 0.56, { ...M.cyanGlow, rot: [0.35, 0.78, 0.35] });

  // 6. orbitalLiftAnchor: Massive structural cable winch anchor pylon with inclined buttresses & hazard beacons
  const orbitalLiftAnchor = new MeshBuilder();
  const yOA = addPlinth(orbitalLiftAnchor, 3.2, 2.85, 0.24, M.concrete);
  orbitalLiftAnchor.addBeveledBox(0, yOA + 1.35, 0, 1.38, 2.7, 1.38, 0.08, M.gunmetal);
  for (const [bx, bz, rz] of [
    [-0.86, 0, -0.34],
    [0.86, 0, 0.34],
    [0, -0.86, 0],
    [0, 0.86, 0],
  ]) {
    const rx = bz !== 0 ? (bz > 0 ? -0.34 : 0.34) : 0;
    orbitalLiftAnchor.addBox(bx, yOA + 0.98, bz, 0.44, 2.1, 0.44, { ...M.cityTrim, rot: [rx, 0, rz] });
  }
  orbitalLiftAnchor.addCylinder(0, yOA + 2.88, 0, 0.42, 0.56, 0.46, 8, M.steel);
  orbitalLiftAnchor.addCylinder(0, yOA + 3.45, 0, 0.07, 0.09, 1.35, 6, M.cyanSoft);
  orbitalLiftAnchor.addBox(-0.68, yOA + 2.45, 0.68, 0.18, 0.18, 0.18, M.amberGlow);
  orbitalLiftAnchor.addBox(0.68, yOA + 2.45, -0.68, 0.18, 0.18, 0.18, M.amberGlow);

  // 7. substationRelayTower: High-voltage transformer hub with glowing cyan arc coils & cooling fins
  const substationRelayTower = new MeshBuilder();
  const ySRT = addPlinth(substationRelayTower, 2.75, 2.35, 0.2, M.concrete);
  substationRelayTower.addBeveledBox(-0.36, ySRT + 0.62, 0, 1.24, 1.24, 1.48, 0.06, M.cityHullMatte);
  substationRelayTower.addBox(-0.36, ySRT + 0.78, 0.76, 0.86, 0.24, 0.06, M.cityNeonA);
  for (const cz of [-0.52, 0, 0.52]) {
    substationRelayTower.addCylinder(0.64, ySRT + 0.88, cz, 0.16, 0.22, 1.76, 8, M.steel);
    substationRelayTower.addCylinder(0.64, ySRT + 1.25, cz, 0.25, 0.25, 0.14, 8, M.cyanGlow);
    substationRelayTower.addCylinder(0.64, ySRT + 1.62, cz, 0.23, 0.23, 0.14, 8, M.cyanGlow);
  }
  substationRelayTower.addPipe(
    [
      [-0.36, ySRT + 1.26, 0],
      [0.64, ySRT + 1.78, 0],
    ],
    0.06,
    5,
    M.copper
  );

  // 8. cyberBazaarPavilion: Warm illuminated cyberpunk street market canopy with vendor booths & lanterns
  const cyberBazaarPavilion = new MeshBuilder();
  const yCB = addPlinth(cyberBazaarPavilion, 2.95, 2.3, 0.14, M.concrete);
  for (const bx of [-0.95, 0.95]) {
    for (const bz of [-0.74, 0.74]) {
      cyberBazaarPavilion.addBox(bx, yCB + 0.64, bz, 0.12, 1.28, 0.12, M.steel);
    }
  }
  cyberBazaarPavilion.addBeveledBox(0, yCB + 1.32, -0.34, 2.55, 0.1, 0.92, 0.03, { ...M.cityHull, rot: [-0.22, 0, 0] });
  cyberBazaarPavilion.addBeveledBox(0, yCB + 1.32, 0.34, 2.55, 0.1, 0.92, 0.03, { ...M.cityHull, rot: [0.22, 0, 0] });
  cyberBazaarPavilion.addBox(-0.62, yCB + 0.34, 0, 0.88, 0.68, 1.24, M.cityTrim);
  cyberBazaarPavilion.addBox(0.58, yCB + 0.34, 0, 0.88, 0.68, 1.24, M.cityTrim);
  cyberBazaarPavilion.addBox(-0.62, yCB + 0.56, 0.64, 0.66, 0.22, 0.05, M.amberGlow);
  cyberBazaarPavilion.addBox(0.58, yCB + 0.56, 0.64, 0.66, 0.22, 0.05, M.cityNeonA);
  for (const lx of [-0.85, -0.28, 0.28, 0.85]) {
    cyberBazaarPavilion.addCylinder(lx, yCB + 1.12, 0, 0.1, 0.1, 0.2, 6, M.yellowScreen);
  }

  return {
    neonCapsuleHotel: wrap('neonCapsuleHotel', neonCapsuleHotel),
    monorailStation: wrap('monorailStation', monorailStation),
    skyGardenTerrace: wrap('skyGardenTerrace', skyGardenTerrace),
    synthBroadcastSpire: wrap('synthBroadcastSpire', synthBroadcastSpire),
    holoArcadePlaza: wrap('holoArcadePlaza', holoArcadePlaza),
    orbitalLiftAnchor: wrap('orbitalLiftAnchor', orbitalLiftAnchor),
    substationRelayTower: wrap('substationRelayTower', substationRelayTower),
    cyberBazaarPavilion: wrap('cyberBazaarPavilion', cyberBazaarPavilion),
  };
}
