/**
 * Wave 2 Signature map recipes:
 * sunken_harbor, terrace_mesa, neon_undercity.
 */

import { BIOME, computeRegularSpawns, type LegacyMapContext } from './constants.js';
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import {
  paintRollingHills,
  paintTerracedPlateau,
  paintSwitchbackRamp,
  paintWaterStream,
  paintWaterBay,
  paintFordCrossing,
} from './terrainSculpting.js';

export function applyWave2Recipe(ctx: LegacyMapContext): boolean {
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

  if (id === 'sunken_harbor') {
    // Wave 2 Signature 1: Sunken Harbor (2P default, 4P supported) — Flooded coastal bays, bridges & shallow fords
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.24;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 2;
    let spawns;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 124 },
        { tx: 125, tz: 19 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 124 },
        { tx: 125, tz: 19 },
        { tx: 18, tz: 19 },
        { tx: 125, tz: 124 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 135, GS);
    }
    ctx.spawns = spawns;

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.28;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.26, amplitude: 0.44, frequency: 0.036 }, GS);

    // Flanking coastal headland plateaus (>= 1.8m) with smooth switchback ramps
    paintTerracedPlateau(26, 90, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 11, spawns, {}, GS);
    paintTerracedPlateau(117, 53, 9, 8, 1.98, biomes, heights, walkGrid, buildGrid, seed + 17, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [26, 102],
        [35, 100],
        [29, 92],
      ],
      1.8,
      0.26,
      1.98,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [117, 41],
        [108, 43],
        [114, 51],
      ],
      1.8,
      0.26,
      1.98,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Flooded deep teal-blue harbor channel & twin tidal bays bisecting the port
    paintWaterStream(
      [
        [6, 44],
        [38, 52],
        [GC, GC],
        [106, 92],
        [137, 100],
      ],
      7.5,
      10.5,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 31,
      GS
    );
    paintWaterBay(48, 58, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 41, GS);
    paintWaterBay(95, 86, 12, 10, biomes, heights, moisture, walkGrid, buildGrid, seed + 43, GS);
    paintWaterBay(GC, GC, 14, 11, biomes, heights, moisture, walkGrid, buildGrid, seed + 47, GS);

    // Shallow navigable BIOME.FORD crossings flanking the bridges
    paintFordCrossing(21, 35, 21, 58, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(56, 48, 56, 76, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(88, 68, 88, 96, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(122, 86, 122, 109, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);

    // 3 Destructible harbor highway bridges connected cleanly into north & south waterfront boulevards
    paintAsphaltPolyline(
      [
        [38, 34],
        [38, 108],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [GC, 50],
        [GC, 94],
      ],
      1.45,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [106, 34],
        [106, 110],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [18, 108],
        [38, 108],
        [GC, 94],
        [106, 110],
        [125, 110],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [18, 34],
        [38, 34],
        [GC, 50],
        [106, 34],
        [125, 34],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    for (const s of spawns) {
      const targetZ = s.tz > GC ? 108 : 34;
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [s.tx, targetZ],
        ],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.24,
        GS,
        false,
        presetRoads
      );
    }

    seepNodes.push(
      { tx: 42, tz: 88, variant: 2 },
      { tx: 101, tz: 55, variant: 2 },
      { tx: 30, tz: 112, variant: 1 },
      { tx: 113, tz: 31, variant: 1 },
      { tx: 60, tz: 104, variant: 1 },
      { tx: 83, tz: 39, variant: 1 }
    );
    salvageNodes.push(
      { tx: 38, tz: 74 },
      { tx: 106, tz: 70 },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 98 },
      { tx: 28, tz: 66 },
      { tx: 115, tz: 77 }
    );
    ctx.roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [38, 42, 38, 62, 1.6],
      [GC, 58, GC, 86, 1.6],
      [106, 82, 106, 102, 1.6],
    ];
    expansionHints.explicitTransformers = [
      [38, 76],
      [106, 68],
      [GC, 48],
      [GC, 96],
    ];
    expansionHints.explicitStealthParks = [
      [50, 98],
      [93, 45],
      [26, 76],
    ];
    return true;
  }

  if (id === 'terrace_mesa') {
    // Wave 2 Signature 2: Terrace Mesa (2P default, 4P supported) — Multi-tier plateaus + switchback ramps + geo-vents
    ctx.theme = 'wasteland';
    ctx.baseHeight = 0.28;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 2;
    let spawns;
    if (pCount === 2) {
      spawns = [
        { tx: 16, tz: 127 },
        { tx: 127, tz: 16 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 56, 135, GS);
    }
    ctx.spawns = spawns;

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.14;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.28, amplitude: 0.45, frequency: 0.038 }, GS);

    // Canyon oasis water stream + shallow fords in outer NW/SE flanks
    paintWaterStream(
      [
        [12, 66],
        [24, 74],
        [32, 82],
      ],
      2.6,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 13,
      GS
    );
    paintWaterStream(
      [
        [131, 77],
        [119, 69],
        [111, 61],
      ],
      2.6,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 19,
      GS
    );
    paintFordCrossing(18, 66, 26, 78, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(125, 77, 117, 65, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Multi-tier buildable plateaus (>= 1.8m)
    paintTerracedPlateau(GC, GC, 22, 22, 2.05, biomes, heights, walkGrid, buildGrid, seed + 23, spawns, {}, GS);
    paintTerracedPlateau(GC, GC, 11, 11, 2.95, biomes, heights, walkGrid, buildGrid, seed + 29, spawns, {}, GS);
    paintTerracedPlateau(38, 46, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 37, spawns, {}, GS);
    paintTerracedPlateau(106, 98, 12, 11, 2.15, biomes, heights, walkGrid, buildGrid, seed + 41, spawns, {}, GS);

    // Smooth driveable switchback ramps (BIOME.RAMP) climbing Tier 1 -> Tier 2 -> Tier 3
    paintSwitchbackRamp(
      [
        [42, 88],
        [52, 92],
        [55, 80],
      ],
      2.1,
      0.28,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [102, 56],
        [92, 52],
        [89, 64],
      ],
      2.1,
      0.28,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [56, 62],
        [60, 56],
        [66, 64],
      ],
      1.9,
      2.05,
      2.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [88, 82],
        [84, 88],
        [78, 80],
      ],
      1.9,
      2.05,
      2.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [24, 58],
        [32, 62],
        [35, 51],
      ],
      1.9,
      0.28,
      2.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [120, 86],
        [112, 82],
        [109, 93],
      ],
      1.9,
      0.28,
      2.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Connecting valley highways to switchback bases
    paintAsphaltPolyline(
      [
        [24, 120],
        [42, 88],
      ],
      1.1,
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
        [120, 24],
        [102, 56],
      ],
      1.1,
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
        [24, 112],
        [24, 58],
      ],
      1.05,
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
        [120, 32],
        [120, 86],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.28,
      GS,
      false,
      presetRoads
    );

    seepNodes.push(
      { tx: GC, tz: GC, variant: 3 },
      { tx: 38, tz: 46, variant: 2 },
      { tx: 106, tz: 98, variant: 2 },
      { tx: 46, tz: 106, variant: 1 },
      { tx: 97, tz: 37, variant: 1 },
      { tx: 60, tz: 120, variant: 1 },
      { tx: 83, tz: 23, variant: 1 }
    );
    salvageNodes.push(
      { tx: 58, tz: GC },
      { tx: 86, tz: GC },
      { tx: 38, tz: 88 },
      { tx: 106, tz: 56 },
      { tx: 54, tz: 34 },
      { tx: 89, tz: 109 }
    );
    ctx.roadGridLines = [22, 122];
    expansionHints.explicitGeoVents = [
      [GC, 64],
      [GC, 80],
      [38, 40],
      [106, 104],
      [48, 104],
    ];
    expansionHints.explicitSacred = [
      [GC, 66],
      [66, 77],
      [78, 77],
    ];
    expansionHints.sacredMinHeight = 1.85;
    return true;
  }

  if (id === 'neon_undercity') {
    // Wave 2 Signature 3: Neon Undercity (4P default, 2P supported) — Cyberpunk avenues + stealth bio-parks + street transformers
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.2;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    let spawns;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
        { tx: 18, tz: 18 },
        { tx: 125, tz: 125 },
      ];
    }
    ctx.spawns = spawns;

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.18;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.2, amplitude: 0.22, frequency: 0.04 }, GS);

    // Central elevated Sky-Plaza terrace (>= 1.8m) with 4 switchback ramps
    paintTerracedPlateau(GC, GC, 16, 16, 1.95, biomes, heights, walkGrid, buildGrid, seed + 17, spawns, {}, GS);
    paintSwitchbackRamp(
      [
        [GC, 48],
        [64, 51],
        [68, 59],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [GC, 96],
        [80, 93],
        [76, 85],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [48, GC],
        [51, 80],
        [59, 76],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );
    paintSwitchbackRamp(
      [
        [96, GC],
        [93, 64],
        [85, 68],
      ],
      1.9,
      0.2,
      1.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS
    );

    // Urban cooling canals (BIOME.WATER) with shallow maintenance fords & highway bridges
    paintWaterStream(
      [
        [40, 26],
        [40, 56],
      ],
      2.6,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 51,
      GS
    );
    paintWaterStream(
      [
        [103, 88],
        [103, 118],
      ],
      2.6,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 53,
      GS
    );
    paintFordCrossing(36, 36, 44, 36, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(99, 108, 107, 108, 2.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Wide cyberpunk boulevard grid & outer ring
    paintAsphaltPolyline(
      [
        [32, 48],
        [48, 48],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.22,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [96, 96],
        [112, 96],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.22,
      GS,
      false,
      presetRoads
    );
    paintRingRoad(GC, GC, 42, 1.15, 24, biomes, heights, walkGrid, buildGrid, 0.2, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS, false, presetRoads);

    seepNodes.push(
      { tx: GC, tz: GC, variant: 3 },
      { tx: 54, tz: 54, variant: 2 },
      { tx: 89, tz: 89, variant: 2 },
      { tx: 54, tz: 89, variant: 1 },
      { tx: 89, tz: 54, variant: 1 },
      { tx: 28, tz: GC, variant: 1 },
      { tx: 115, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 96 },
      { tx: 97, tz: 46 },
      { tx: 30, tz: GC },
      { tx: 113, tz: GC },
      { tx: GC, tz: 30 },
      { tx: GC, tz: 113 }
    );
    ctx.roadGridLines = [24, 48, 96, 120];
    expansionHints.explicitBridges = [
      [34, 48, 46, 48, 1.5],
      [98, 96, 110, 96, 1.5],
    ];
    expansionHints.explicitStealthParks = [
      [34, 88],
      [109, 55],
      [55, 34],
      [88, 109],
      [GC, GC],
    ];
    expansionHints.explicitTransformers = [
      [48, 48],
      [96, 96],
      [48, 96],
      [96, 48],
      [GC, 46],
      [GC, 98],
    ];
    return true;
  }

  return false;
}
