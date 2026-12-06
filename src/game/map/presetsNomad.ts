/**
 * Nomadic Protocol Signature Map: Caravan Wastes (`caravan_wastes`)
 * - `wasteland` theme supporting 2P, 4P, and 6P (plus 3P fallback)
 * - 7 distinct resource oasis basins (1 central Starfire crossroads + 6 ring canyon basins)
 * - Wide MCV-friendly canyon highways, Stealth Bio-Park ambush gorges, and Cryo-Coolant bottlenecks
 */

import { MAP_SIZE, clamp } from '../../engine/math.js';
import type { GameModeId, MapMeta } from '../types.js';
import {
  BIOME,
  NOMAD_MAP_SEEDS,
  computeRegularSpawns,
  paintDisk,
  type LegacyMapContext,
  type OasisBasinDef,
  type SpawnPoint,
} from './constants.js';
export { NOMAD_MAP_SEEDS };
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import { paintCliffMesa, paintRollingHills } from './terrainSculpting.js';

export const NOMAD_MAPS: MapMeta[] = [
  {
    id: 'caravan_wastes',
    name: 'Caravan Wastes',
    shortName: 'Caravan',
    players: 4,
    configurablePlayers: [2, 4, 6],
    supportedPlayers: [2, 4, 6],
    size: MAP_SIZE,
    theme: 'wasteland',
    badge: '7 Oasis Basins',
    tag: 'Nomad Frontier',
    tagline:
      'Seven canyon oasis basins linked by wide MCV highways, Stealth Bio-Park ambush gorges, and Cryo bottlenecks',
    subtitle:
      'Seven canyon oasis basins linked by wide MCV highways, Stealth Bio-Park ambush gorges, and Cryo bottlenecks',
    desc: 'Seven distinct frontier oasis basins ringed by wide MCV-friendly canyon highways. Ambush migrating convoys from overgrown Stealth Bio-Park gorges or bog down pursuing armor through ruptured Cryo-Coolant bottlenecks.',
    teamsHint: '2P, 4P, or 6P Nomadic Protocol Caravan Theater',
    suggestedAlliances: ['1v1', '2v2', '3v3', 'FFA'],
    layout: 'nomad_oasis_canyons',
    seed: NOMAD_MAP_SEEDS.caravan_wastes,
    modeTags: ['nomadic_mcv'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'ASPHALT', 'CONCRETE'],
      oasisBasins: 7,
      elevationRange: [0.08, 2.25],
      hazards: { stealthParks: 4, cryoLeaks: 4, geoVents: 4 },
    },
    terrainFeatures: {
      broadDunes: true,
      oasisBasins: 7,
      wideHighways: true,
      stealthParks: true,
      cryoLeaks: true,
      geoVents: true,
    },
    expansion: true,
  },
];

export const NOMAD_MAP_CATALOG = NOMAD_MAPS;
export const NOMAD_MAP_BY_ID: Record<string, MapMeta> = Object.fromEntries(NOMAD_MAPS.map((m) => [m.id, m]));

function paintFlatOasisBasin(
  cx: number,
  cz: number,
  radius: number,
  heightVal: number,
  moistureVal: number,
  ctx: LegacyMapContext
): void {
  const { biomes, heights, moisture, walkGrid, buildGrid, GS } = ctx;
  const rCeil = Math.ceil(radius + 2);
  for (let dz = -rCeil; dz <= rCeil; dz++) {
    const tz = Math.round(cz + dz);
    if (tz < 2 || tz >= GS - 2) continue;
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const tx = Math.round(cx + dx);
      if (tx < 2 || tx >= GS - 2) continue;
      const d = Math.hypot(tx - cx, tz - cz);
      const idx = tz * GS + tx;
      if (d <= radius) {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = heightVal;
        moisture[idx] = moistureVal;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      } else if (d <= radius + 2.0) {
        const t = (d - radius) / 2.0;
        heights[idx] = heights[idx] * t + heightVal * (1 - t);
        moisture[idx] = Math.max(moisture[idx], moistureVal * (1 - t));
      }
    }
  }
}

export function applyNomadRecipe(ctx: LegacyMapContext): boolean {
  const {
    id,
    seed,
    reqPlayers,
    GS,
    GC,
    GN,
    heights,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    seepNodes,
    salvageNodes,
    presetRoads,
    expansionHints,
  } = ctx;

  if (id !== 'caravan_wastes') return false;

  ctx.theme = 'wasteland';
  ctx.baseHeight = 0.28;
  ctx.preserveRoadElevation = true;

  const pCount = reqPlayers || 4;
  let spawns: SpawnPoint[];
  if (pCount === 2) {
    spawns = [
      { tx: 18, tz: 125 },
      { tx: 125, tz: 18 },
    ];
  } else if (pCount === 4) {
    spawns = [
      { tx: 18, tz: 125 },
      { tx: 125, tz: 18 },
      { tx: 18, tz: 18 },
      { tx: 125, tz: 125 },
    ];
  } else if (pCount === 3) {
    spawns = computeRegularSpawns(3, 55, 145, GS);
  } else {
    spawns = computeRegularSpawns(6, 56, 150, GS);
  }
  ctx.spawns = spawns;

  // Rolling frontier desert dunes
  for (let i = 0; i < GN; i++) {
    biomes[i] = BIOME.DIRT;
    moisture[i] = 0.14;
  }
  paintRollingHills(
    heights,
    biomes,
    seed,
    { baseHeight: 0.28, amplitude: 0.36, frequency: 0.032, duneWeight: 0.55, duneAngle: 0.55 },
    GS
  );

  // 7 distinct flat, MCV-deployable Resource Oasis Basins (1 central + 6 ring canyons)
  const oasisBasins: OasisBasinDef[] = [{ id: 'oasis_center', tx: GC, tz: GC, radius: 10 }];
  paintFlatOasisBasin(GC, GC, 10.0, 0.14, 0.38, ctx);

  const ringAnglesDeg = [0, 60, 120, 180, 240, 300];
  for (let i = 0; i < ringAnglesDeg.length; i++) {
    const deg = ringAnglesDeg[i];
    const rad = (deg * Math.PI) / 180;
    const bx = clamp(Math.round(GC + Math.cos(rad) * 36), 18, GS - 19);
    const bz = clamp(Math.round(GC + Math.sin(rad) * 36), 18, GS - 19);
    oasisBasins.push({ id: `oasis_${deg}`, tx: bx, tz: bz, radius: 8.5 });
    paintFlatOasisBasin(bx, bz, 8.5, 0.16, 0.34, ctx);
  }
  ctx.oasisBasins = oasisBasins;

  // Inner canyon gorge mesas at r=22 along 30/90/150/210/270/330 (clear of arteries & oasis rings)
  for (const deg of [30, 90, 150, 210, 270, 330]) {
    const rad = (deg * Math.PI) / 180;
    const mx = Math.round(GC + Math.cos(rad) * 21);
    const mz = Math.round(GC + Math.sin(rad) * 21);
    paintCliffMesa(mx, mz, 4.2, 2.05, biomes, heights, walkGrid, buildGrid, seed + deg, spawns, GS);
  }

  // Wide MCV-friendly canyon highways: Outer Caravan Ring + Inner Oasis Ring + 3 Cross-Canyon Arteries + Spawn Spokes
  paintRingRoad(GC, GC, 49, 1.55, 24, biomes, heights, walkGrid, buildGrid, null, GS, true, presetRoads);
  paintRingRoad(GC, GC, 36, 1.55, 24, biomes, heights, walkGrid, buildGrid, null, GS, true, presetRoads);

  for (const [degA, degB] of [
    [0, 180],
    [60, 240],
    [120, 300],
  ]) {
    const radA = (degA * Math.PI) / 180;
    const radB = (degB * Math.PI) / 180;
    const ax = Math.round(GC + Math.cos(radA) * 49);
    const az = Math.round(GC + Math.sin(radA) * 49);
    const bx = Math.round(GC + Math.cos(radB) * 49);
    const bz = Math.round(GC + Math.sin(radB) * 49);
    paintAsphaltPolyline(
      [
        [ax, az],
        [GC, GC],
        [bx, bz],
      ],
      1.5,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      null,
      GS,
      true,
      presetRoads
    );
  }
  paintDisk(biomes, GC, GC, 2.6, BIOME.ASPHALT, GS);
  paintDisk(walkGrid, GC, GC, 2.6, 1, GS);
  paintDisk(buildGrid, GC, GC, 2.6, 0, GS);

  paintSpawnSpokesAndRing(spawns, 1.5, biomes, heights, walkGrid, buildGrid, null, 0, GS, true, presetRoads);

  // Resource Seep Nodes offset inside each of the 7 Oasis Basins (central Starfire + 6 ring Voltaic/Viridian)
  seepNodes.push({ tx: GC + 5, tz: GC + 1, variant: 3 });
  for (let i = 0; i < ringAnglesDeg.length; i++) {
    const deg = ringAnglesDeg[i];
    const rad = (deg * Math.PI) / 180;
    const ox = Math.round(GC + Math.cos(rad) * 36 + Math.cos(rad + Math.PI * 0.5) * 4);
    const oz = Math.round(GC + Math.sin(rad) * 36 + Math.sin(rad + Math.PI * 0.5) * 4);
    seepNodes.push({
      tx: clamp(ox, 12, GS - 13),
      tz: clamp(oz, 12, GS - 13),
      variant: i % 2 === 0 ? 2 : 1,
    });
  }

  // Contested canyon corridor Salvage Relays
  for (const deg of [30, 90, 150, 210, 270, 330]) {
    const rad = (deg * Math.PI) / 180;
    salvageNodes.push({
      tx: clamp(Math.round(GC + Math.cos(rad) * 42), 12, GS - 13),
      tz: clamp(Math.round(GC + Math.sin(rad) * 42), 12, GS - 13),
    });
  }

  // Stealth Bio-Park ambush gorges tucked between inner canyon mesas and the Oasis Ring
  expansionHints.explicitStealthParks = [
    [Math.round(GC + Math.cos((35 * Math.PI) / 180) * 29), Math.round(GC + Math.sin((35 * Math.PI) / 180) * 29)],
    [Math.round(GC + Math.cos((145 * Math.PI) / 180) * 29), Math.round(GC + Math.sin((145 * Math.PI) / 180) * 29)],
    [Math.round(GC + Math.cos((215 * Math.PI) / 180) * 29), Math.round(GC + Math.sin((215 * Math.PI) / 180) * 29)],
    [Math.round(GC + Math.cos((325 * Math.PI) / 180) * 29), Math.round(GC + Math.sin((325 * Math.PI) / 180) * 29)],
  ];

  // Cryo-Coolant bottlenecks flanking the canyon transit passes
  expansionHints.explicitCryoLeaks = [
    [48, 69],
    [96, 75],
    [60, 48],
    [84, 96],
  ];

  expansionHints.explicitGeoVents = [
    [GC, 26],
    [GC, 118],
    [26, GC],
    [118, GC],
  ];

  return true;
}
