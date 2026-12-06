/**
 * Legacy/pre-built map recipe dispatcher + 6-player core recipes:
 * six_sector_ring, spire_citadel_hex, grand_causeway.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import {
  BIOME,
  fbm2D,
  paintDisk,
  computeRegularSpawns,
  type LegacyMapContext,
  type LegacyMapRecipe,
} from './constants.js';
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintSeepStream,
  paintRollingHills,
  paintTerracedPlateau,
  paintSwitchbackRamp,
  paintWaterStream,
  paintFordCrossing,
} from './terrainSculpting.js';
import { applyCore2PRecipe } from './presetsCore2P.js';
import { applyCoreMultiRecipe } from './presetsCoreMulti.js';
import { applyWave1Recipe } from './presetsWave1.js';
import { applyWave2Recipe } from './presetsWave2.js';
import { applySurvivalRecipe } from './presetsSurvival.js';
import { applyNomadRecipe } from './presetsNomad.js';
import { applySiegeRecipe } from './presetsSiege.js';
import { applyGauntletRecipe } from './presetsGauntlet.js';

function applyCore6PRecipe(ctx: LegacyMapContext): boolean {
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

  if (id === 'six_sector_ring') {
    // 6P Megacity: Six perimeter districts orbiting a ring boulevard and contested metro core
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.2;
    const spawns = computeRegularSpawns(6, 55, 150, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.26;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.12;
      }
    }

    // 6 compact acid-coolant basins nestled in the mid-ring pockets between spokes
    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(GC + Math.cos(rad) * 33), Math.round(GC + Math.sin(rad) * 33)];
      const p1 = [Math.round(GC + Math.cos(rad) * 41), Math.round(GC + Math.sin(rad) * 41)];
      paintSeepStream([p0, p1], 1.8, 4.3, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Outer corner cliffs
    for (const [cx, cz, cr] of [
      [10, 10, 6.2],
      [133, 10, 6.2],
      [10, 133, 6.2],
      [133, 133, 6.2],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Crisp 2-tile metro ring boulevards + 6 radial spokes to compact central intersection
    paintRingRoad(GC, GC, 23, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.14, GS, false, presetRoads);
    paintRingRoad(GC, GC, 48, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.14, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5, GS, false, presetRoads);

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 16), tz: Math.round(GC + Math.sin(rad) * 16), variant: 2 });
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 56), tz: Math.round(GC + Math.sin(rad) * 56), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 28), tz: Math.round(GC + Math.sin(rad) * 28) });
    }
    return true;
  }

  if (id === 'spire_citadel_hex') {
    // 6P Voltaic Caldera: Six symmetrical bastions converging on an elevated Voltaic citadel
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 0.85;
    const spawns = computeRegularSpawns(6, 55, 150, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 16.5) {
          // Elevated central Voltaic Citadel plateau
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 1.35 + (n - 0.5) * 0.2;
          moisture[idx] = 0.2;
        } else if (dCenter < 19.5) {
          // Citadel cliff wall (bridged by 6 ramps)
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.65;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 25.5) {
          // Sunken glowing acid moat encircling the citadel
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.82;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 31.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.2;
          moisture[idx] = clamp(1.0 - (dCenter - 25.5) / 6.0, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.38 + smoothstep(32, 54, dCenter) * 0.85;
          moisture[idx] = clamp(0.45 * (1.0 - (dCenter - 31.0) / 18.0), 0.12, 0.45);
        }
      }
    }

    // 6 wide bridge-ramps crossing the acid moat and climbing onto the central citadel
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const moatOuter = [Math.round(GC - ux * 33), Math.round(GC - uz * 33)];
      const citadelEdge = [Math.round(GC - ux * 13), Math.round(GC - uz * 13)];
      paintAsphaltPolyline(
        [[s.tx, s.tz], moatOuter],
        1.15,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(0.85, 0.25, t),
        GS,
        false,
        presetRoads
      );
      paintAsphaltPolyline(
        [moatOuter, citadelEdge],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(0.25, 1.35, t),
        GS,
        false,
        presetRoads
      );
    }
    paintDisk(biomes, GC, GC, 2.4, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.4, 1.35, GS);
    paintDisk(walkGrid, GC, GC, 2.4, 1, GS);
    paintDisk(buildGrid, GC, GC, 2.4, 0, GS);
    paintRingRoad(GC, GC, 46, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.65, GS, false, presetRoads);
    const spireBridges: Array<[number, number, number, number, number]> = [];
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      spireBridges.push([
        Math.round(GC - ux * 29),
        Math.round(GC - uz * 29),
        Math.round(GC - ux * 16),
        Math.round(GC - uz * 16),
        1.6,
      ]);
    }
    expansionHints.explicitBridges = spireBridges;

    for (const [cx, cz, cr] of [
      [10, 10, 6.2],
      [133, 10, 6.2],
      [10, 133, 6.2],
      [133, 133, 6.2],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.6, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 11), tz: Math.round(GC + Math.sin(rad) * 11), variant: 2 });
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 40), tz: Math.round(GC + Math.sin(rad) * 40), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 34), tz: Math.round(GC + Math.sin(rad) * 34) });
    }
    return true;
  }

  if (id === 'grand_causeway') {
    // 'grand_causeway' — 6P Acid Marsh 3v3 Split Theater (3 West vs 3 East across bridged acid canal)
    ctx.theme = 'acid_marsh';
    ctx.baseHeight = 0.26;
    const spawns = [
      { tx: 20, tz: 118 }, // West-South (Slot 0)
      { tx: 123, tz: 25 }, // East-North (Slot 1)
      { tx: 18, tz: GC }, // West-Mid   (Slot 2)
      { tx: 125, tz: GC }, // East-Mid   (Slot 3)
      { tx: 20, tz: 25 }, // West-North (Slot 4)
      { tx: 123, tz: 118 }, // East-South (Slot 5)
    ];
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 29) - 0.5) * 8.0;
        const dCanal = Math.abs(tx - GC + warp);
        if (dCanal < 6.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.92;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCanal < 13.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCanal - 6.5) / 7.5, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.34;
          moisture[idx] = clamp(0.56 - (dCanal - 13.5) * 0.025, 0.14, 0.56);
        }
      }
    }

    // Central fortified Voltaic island inside the grand canal
    paintDisk(biomes, GC, GC, 12.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 12.0, 0.26, GS);
    paintDisk(walkGrid, GC, GC, 12.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 12.0, 0, GS);

    // Scenic flank rock walls behind north & south edges
    for (const [cx, cz, cr] of [
      [46, 8, 5.0],
      [97, 8, 5.0],
      [46, 135, 5.0],
      [97, 135, 5.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // 5 crisp 2-tile West <-> East grand causeway bridges + West & East north-south supply highways
    for (const bz of [25, 49, GC, 95, 118]) {
      paintAsphaltPolyline(
        [
          [24, bz - 0.5],
          [119, bz - 0.5],
        ],
        0.95,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.28,
        GS,
        false,
        presetRoads
      );
    }
    paintAsphaltPolyline(
      [
        [31.5, 20],
        [31.5, 123],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [110.5, 20],
        [110.5, 123],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [20, 24.5],
        [32, 24.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [18, 71.5],
        [32, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [20, 117.5],
        [32, 117.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [123, 24.5],
        [111, 24.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [125, 71.5],
        [111, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [123, 117.5],
        [111, 117.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );
    expansionHints.explicitBridges = [25, 49, 95, 118].map((bz): [number, number, number, number, number] => [
      56,
      bz - 0.5,
      87,
      bz - 0.5,
      1.5,
    ]);

    seepNodes.push(
      { tx: GC, tz: 65, variant: 2 },
      { tx: GC, tz: 79, variant: 2 },
      { tx: 46, tz: 36, variant: 1 },
      { tx: 46, tz: GC, variant: 1 },
      { tx: 46, tz: 108, variant: 1 },
      { tx: 97, tz: 36, variant: 1 },
      { tx: 97, tz: GC, variant: 1 },
      { tx: 97, tz: 108, variant: 1 }
    );
    salvageNodes.push(
      { tx: 52, tz: 25 },
      { tx: 52, tz: GC },
      { tx: 52, tz: 118 },
      { tx: 91, tz: 25 },
      { tx: 91, tz: GC },
      { tx: 91, tz: 118 }
    );
    return true;
  }

  if (id === 'nomad_badlands') {
    // Wave 2 Signature 4: Nomad Badlands (6P default, 3P supported) — Badlands mesas + cryo leaks + broad armor dunes
    ctx.theme = 'wasteland';
    ctx.baseHeight = 0.28;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    const spawns = computeRegularSpawns(pCount, 56, 150, GS);
    ctx.spawns = spawns;

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.12;
    }
    paintRollingHills(
      heights,
      biomes,
      seed,
      { baseHeight: 0.3, amplitude: 0.48, frequency: 0.03, duneWeight: 0.55, duneAngle: 0.58 },
      GS
    );

    // Badlands oasis channel & shallow fords in mid-outer sector
    paintWaterStream(
      [
        [26, 92],
        [38, GC],
        [26, 52],
      ],
      2.5,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 71,
      GS
    );
    paintWaterStream(
      [
        [117, 52],
        [105, GC],
        [117, 92],
      ],
      2.5,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 73,
      GS
    );
    paintFordCrossing(28, GC, 42, GC, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);
    paintFordCrossing(101, GC, 115, GC, 2.4, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);

    // Central high badlands mesa + 3 flanking terraced mesas (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(GC, GC, 13, 13, 2.25, biomes, heights, walkGrid, buildGrid, seed + 83, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [54, 76],
        [56, 66],
        [62, 70],
      ],
      1.9,
      0.35,
      2.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [90, 68],
        [88, 78],
        [82, 74],
      ],
      1.9,
      0.35,
      2.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      const mx = Math.round(GC + Math.cos(rad) * 32);
      const mz = Math.round(GC + Math.sin(rad) * 32);
      paintTerracedPlateau(mx, mz, 9, 9, 2.05, biomes, heights, walkGrid, buildGrid, seed + deg, spawns, {}, GS);
      const rx0 = Math.round(GC + Math.cos(rad) * 44);
      const rz0 = Math.round(GC + Math.sin(rad) * 44);
      const rxMid = Math.round(rx0 - Math.sin(rad) * 6);
      const rzMid = Math.round(rz0 + Math.cos(rad) * 6);
      const rxTop = Math.round(GC + Math.cos(rad) * 36);
      const rzTop = Math.round(GC + Math.sin(rad) * 36);
      paintSwitchbackRamp(
        [
          [rx0, rz0],
          [rxMid, rzMid],
          [rxTop, rzTop],
        ],
        1.8,
        0.32,
        2.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS
      );
    }

    // Broad outer armor ring road + spokes
    paintRingRoad(GC, GC, 48, 1.15, 24, biomes, heights, walkGrid, buildGrid, null, GS, true, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS, true, presetRoads);

    for (let i = 0; i < 6; i++) {
      const rad = (i * 60 * Math.PI) / 180;
      seepNodes.push({
        tx: clamp(Math.round(GC + Math.cos(rad) * 26), 10, GS - 11),
        tz: clamp(Math.round(GC + Math.sin(rad) * 26), 10, GS - 11),
        variant: i % 2 === 0 ? 2 : 1,
      });
      salvageNodes.push({
        tx: clamp(Math.round(GC + Math.cos(rad) * (i % 2 === 0 ? 46 : 36)), 12, GS - 13),
        tz: clamp(Math.round(GC + Math.sin(rad) * (i % 2 === 0 ? 46 : 36)), 12, GS - 13),
      });
    }
    expansionHints.explicitCryoLeaks = [
      [50, 50],
      [93, 93],
      [50, 93],
      [93, 50],
      [GC, 42],
    ];
    expansionHints.explicitGeoVents = [
      [GC, GC],
      [44, GC],
      [99, GC],
    ];
    return true;
  }

  return false;
}

export function runLegacyMapRecipe(
  id: string,
  seed: number,
  reqPlayers: number | null,
  GS: number,
  opts?: { siegeSplit?: '1v1' | '1v2' | '2v1' | '2v2' | '1v3' } | null
): LegacyMapRecipe {
  const GC = GS * 0.5;
  const GN = GS * GS;
  const heights = new Float32Array(GN);
  const biomes = new Uint8Array(GN);
  const moisture = new Float32Array(GN);
  const walkGrid = new Uint8Array(GN);
  const buildGrid = new Uint8Array(GN);
  walkGrid.fill(1);
  buildGrid.fill(1);

  const ctx: LegacyMapContext = {
    id,
    seed,
    reqPlayers,
    siegeSplit: opts?.siegeSplit,
    GS,
    GC,
    GN,
    heights,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    spawns: [
      { tx: 16, tz: 127 },
      { tx: 127, tz: 16 },
    ],
    seepNodes: [],
    salvageNodes: [],
    baseHeight: 2.0,
    theme: 'megacity',
    preserveRoadElevation: false,
    presetRoads: [],
    expansionHints: {},
  };

  for (const applyRecipe of [
    applyCore2PRecipe,
    applyCoreMultiRecipe,
    applyCore6PRecipe,
    applyWave1Recipe,
    applyWave2Recipe,
    applySurvivalRecipe,
    applyNomadRecipe,
    applySiegeRecipe,
    applyGauntletRecipe,
  ]) {
    if (applyRecipe(ctx)) break;
  }

  return {
    genHeights: ctx.heights,
    genBiomes: ctx.biomes,
    genMoisture: ctx.moisture,
    genWalkGrid: ctx.walkGrid,
    genBuildGrid: ctx.buildGrid,
    spawns: ctx.spawns,
    seepNodes: ctx.seepNodes,
    salvageNodes: ctx.salvageNodes,
    baseHeight: ctx.baseHeight,
    theme: ctx.theme,
    preserveRoadElevation: ctx.preserveRoadElevation,
    presetRoads: ctx.presetRoads,
    expansionHints: ctx.expansionHints,
    starterClusters: ctx.starterClusters,
    breachPortals: ctx.breachPortals,
    survival: ctx.survival,
    siege: ctx.siege,
    gauntlet: ctx.gauntlet,
    oasisBasins: ctx.oasisBasins,
    roleSpawns: ctx.roleSpawns,
    citadelBlueprint: ctx.citadelBlueprint,
  };
}
