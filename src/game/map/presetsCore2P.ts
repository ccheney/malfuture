/**
 * Core 2-player map recipes: rustbasin, bridgehead, caldera.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import { BIOME, fbm2D, paintDisk, type LegacyMapContext } from './constants.js';
import { paintAsphaltPolyline } from './roadsAndUrban.js';
import { paintCliffMesa, paintFordCrossing, paintSeepStream, paintWaterBay } from './terrainSculpting.js';

export function applyCore2PRecipe(ctx: LegacyMapContext): boolean {
  const {
    id,
    seed,
    GS,
    GC,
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

  if (id === 'rustbasin') {
    ctx.theme = 'wasteland';
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.052, tz * 0.052, seed);
        const ridge = fbm2D(tx * 0.095, tz * 0.095, seed + 17) - 0.5;
        heights[idx] = (n - 0.5) * 0.65 + ridge * 0.25;
        biomes[idx] = BIOME.DIRT;
      }
    }

    // Winding diagonal toxic canyon river across valley
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const warp = (fbm2D(tx * 0.06, tz * 0.06, seed + 31) - 0.5) * 11.0;
        const dDiag = Math.abs(tx - tz + warp);
        if (dDiag < 3.4) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.62;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dDiag < 10.2) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.2;
          moisture[idx] = clamp(1.0 - (dDiag - 3.4) / 7.2, 0.55, 0.95);
          buildGrid[idx] = 0;
        } else if (dDiag < 20.0) {
          moisture[idx] = clamp(0.65 * (1.0 - (dDiag - 10.2) / 10.0), 0.12, 0.65);
        } else {
          moisture[idx] = 0.12;
        }
      }
    }

    // Symmetrical navigable waterfront cooling basins & shallow fords in NW & SE pockets
    paintWaterBay(19, 48, 7.5, 5.5, biomes, heights, moisture, walkGrid, buildGrid, seed + 51, GS);
    paintWaterBay(124, 95, 7.5, 5.5, biomes, heights, moisture, walkGrid, buildGrid, seed + 59, GS);
    paintFordCrossing(16, 48, 23, 48, 2.0, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(120, 95, 127, 95, 2.0, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);

    // Acid-seep side streams visible near SW & NE expansions
    paintSeepStream(
      [
        [30, 96],
        [38, 102],
        [46, 106],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [113, 47],
        [105, 41],
        [97, 37],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 7,
      GS
    );
    paintSeepStream(
      [
        [24, 34],
        [34, 24],
      ],
      1.7,
      4.2,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 19,
      GS
    );
    paintSeepStream(
      [
        [119, 109],
        [109, 119],
      ],
      1.7,
      4.2,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 23,
      GS
    );

    // Three crisp 2-tile highway bridges over the central acid river + tight center intersection
    paintAsphaltPolyline(
      [
        [37, 45],
        [51, 33],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [92, 110],
        [106, 98],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [63, 81],
        [81, 63],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.08,
      GS,
      false,
      presetRoads
    );
    expansionHints.explicitBridges = [
      [37, 45, 51, 33, 1.5],
      [63, 81, 81, 63, 1.5],
      [92, 110, 106, 98, 1.5],
    ];
    paintDisk(biomes, GC, GC, 2.3, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.3, 0.08, GS);
    paintDisk(walkGrid, GC, GC, 2.3, 1, GS);
    paintDisk(buildGrid, GC, GC, 2.3, 0, GS);

    // Elevated SW & NE base plateaus (14x14 build zones + ramps + feeder highways)
    const plateaus = [
      {
        x0: 9,
        z0: 120,
        x1: 22,
        z1: 133,
        ramps: [
          [
            [16, 119],
            [20, 110],
          ],
          [
            [23, 127],
            [32, 125],
          ],
        ],
        roads: [
          [
            [20, 110],
            [28, 92],
            [48, 80],
            [GC, GC],
          ],
          [
            [32, 125],
            [64, 122],
            [92, 110],
          ],
        ],
      },
      {
        x0: 121,
        z0: 10,
        x1: 134,
        z1: 23,
        ramps: [
          [
            [127, 24],
            [123, 33],
          ],
          [
            [120, 16],
            [111, 18],
          ],
        ],
        roads: [
          [
            [123, 33],
            [115, 51],
            [95, 63],
            [GC, GC],
          ],
          [
            [111, 18],
            [79, 21],
            [51, 33],
          ],
        ],
      },
    ];

    for (const p of plateaus) {
      for (let tz = p.z0 - 3; tz <= p.z1 + 3; tz++) {
        for (let tx = p.x0 - 3; tx <= p.x1 + 3; tx++) {
          if (tx < 0 || tx >= GS || tz < 0 || tz >= GS) continue;
          const idx = tz * GS + tx;
          const inside = tx >= p.x0 && tx <= p.x1 && tz >= p.z0 && tz <= p.z1;
          if (!inside) {
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.1;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      for (const ramp of p.ramps) {
        paintAsphaltPolyline(
          ramp,
          1.35,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          (tProj) => lerp(2.0, 0.0, tProj),
          GS,
          false,
          presetRoads
        );
      }
      for (const road of p.roads) {
        paintAsphaltPolyline(road, 1.05, biomes, heights, walkGrid, buildGrid, 0.08, GS, false, presetRoads);
      }
    }

    // Perimeter sector-edge highway spurs (for clean Sector Edge Blast Portals)
    const rustEdgeSpurs = [
      [
        [64, 122],
        [68, 141],
      ],
      [
        [79, 21],
        [75, 2],
      ],
      [
        [28, 92],
        [2, 82],
      ],
      [
        [115, 51],
        [141, 61],
      ],
    ];
    for (const spur of rustEdgeSpurs) {
      paintAsphaltPolyline(spur, 1.05, biomes, heights, walkGrid, buildGrid, 0.08, GS, false, presetRoads);
    }

    // Flanking scenic terraced rock mesas & canyon ridges with open valley passes
    const rockRidges = [
      [10, 68, 5.2],
      [133, 75, 5.2],
      [68, 133, 4.8],
      [75, 10, 4.8],
      [10, 10, 6.2],
      [133, 133, 6.2],
      [44, 62, 3.6],
      [99, 81, 3.6],
    ];
    for (const [rx, rz, rr] of rockRidges) {
      paintCliffMesa(rx, rz, rr, 2.65, biomes, heights, walkGrid, buildGrid, seed + rx + rz, ctx.spawns, GS);
    }
    paintCliffMesa(52, 22, 4.0, 2.45, biomes, heights, walkGrid, buildGrid, seed + 173, ctx.spawns, GS);
    paintCliffMesa(91, 121, 4.0, 2.45, biomes, heights, walkGrid, buildGrid, seed + 197, ctx.spawns, GS);

    ctx.baseHeight = 2.0;

    seepNodes.push(
      { tx: 61, tz: 66, variant: 2 },
      { tx: 82, tz: 77, variant: 2 },
      { tx: 36, tz: 92, variant: 1 },
      { tx: 107, tz: 51, variant: 1 },
      { tx: 46, tz: 24, variant: 1 },
      { tx: 97, tz: 119, variant: 1 },
      { tx: 28, tz: 54, variant: 1 },
      { tx: 115, tz: 89, variant: 1 }
    );

    salvageNodes.push(
      { tx: 40, tz: 114 },
      { tx: 103, tz: 29 },
      { tx: 30, tz: 74 },
      { tx: 113, tz: 69 },
      { tx: 60, tz: 36 },
      { tx: 83, tz: 107 }
    );
    return true;
  }

  if (id === 'bridgehead') {
    ctx.theme = 'acid_marsh';
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const dDiag = Math.abs(tx - tz);
        if (dDiag < 16.5) {
          biomes[idx] = dDiag < 10.5 ? BIOME.SEEP : BIOME.MARSH;
          heights[idx] = dDiag < 10.5 ? -0.95 : -0.25;
          moisture[idx] = dDiag < 10.5 ? 1.0 : 0.78;
          walkGrid[idx] = dDiag < 10.5 ? 0 : 1;
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.35;
          moisture[idx] = clamp(0.62 - (dDiag - 16.5) * 0.03, 0.12, 0.62);
        }
      }
    }

    // Side acid basins near base edges
    paintSeepStream(
      [
        [32, 92],
        [40, 99],
      ],
      2.0,
      4.8,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [111, 51],
        [103, 44],
      ],
      2.0,
      4.8,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 13,
      GS
    );

    // Central fortified Voltaic island inside chasm
    paintDisk(biomes, GC, GC, 13.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 13.0, 0.25, GS);
    paintDisk(walkGrid, GC, GC, 13.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 13.0, 0, GS);

    // Outer megacity canyon cliff rims behind SW/NE flanks + sculpted valley flank ridges
    const cliffBanks = [
      [3, 110, 6, 139],
      [6, 137, 34, 140],
      [137, 4, 140, 34],
      [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of cliffBanks) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * GS + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.9;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }
    paintCliffMesa(44, 13, 4.4, 2.3, biomes, heights, walkGrid, buildGrid, seed + 211, ctx.spawns, GS);
    paintCliffMesa(99, 130, 4.4, 2.3, biomes, heights, walkGrid, buildGrid, seed + 223, ctx.spawns, GS);

    // Navigable outer waterfront shipping basins & shallow fords
    paintWaterBay(11, 70, 5.5, 6.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 233, GS);
    paintWaterBay(132, 73, 5.5, 6.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 241, GS);
    paintFordCrossing(11, 66, 11, 75, 1.9, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(132, 68, 132, 77, 1.9, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);

    // 4 wide industrial highway causeways across the chasm + arterial ring roads
    const bridges = [
      [
        [26, 118],
        [GC, GC],
        [118, 26],
      ],
      [
        [22, 48],
        [48, 22],
      ],
      [
        [95, 121],
        [121, 95],
      ],
      [
        [42, 82],
        [62, 62],
      ],
      [
        [82, 102],
        [102, 82],
      ],
      [
        [18, 114],
        [20, 82],
        [22, 48],
      ],
      [
        [121, 95],
        [123, 62],
        [125, 29],
      ],
      [
        [26, 127],
        [60, 125],
        [95, 121],
      ],
      [
        [48, 22],
        [83, 18],
        [117, 16],
      ],
      [
        [20, 82],
        [2, 82],
      ],
      [
        [123, 62],
        [141, 62],
      ],
      [
        [60, 125],
        [60, 141],
      ],
      [
        [83, 18],
        [83, 2],
      ],
    ];
    for (const road of bridges) {
      paintAsphaltPolyline(road, 1.35, biomes, heights, walkGrid, buildGrid, 0.25, GS, false, presetRoads);
    }
    expansionHints.explicitBridges = [
      [25, 45, 45, 25, 1.5],
      [98, 118, 118, 98, 1.5],
      [43, 81, 62, 62, 1.5],
      [82, 102, 102, 82, 1.5],
      [53, 91, 64, 80, 1.5],
      [80, 64, 91, 53, 1.5],
    ];

    ctx.baseHeight = 0.25;

    seepNodes.push(
      { tx: 66, tz: 66, variant: 2 },
      { tx: 78, tz: 78, variant: 2 },
      { tx: 34, tz: 88, variant: 1 },
      { tx: 109, tz: 55, variant: 1 },
      { tx: 34, tz: 36, variant: 1 },
      { tx: 109, tz: 107, variant: 1 },
      { tx: 54, tz: 108, variant: 1 },
      { tx: 89, tz: 35, variant: 1 }
    );

    salvageNodes.push(
      { tx: GC, tz: 62 },
      { tx: GC, tz: 82 },
      { tx: 32, tz: 52 },
      { tx: 111, tz: 91 },
      { tx: 52, tz: 114 },
      { tx: 91, tz: 29 }
    );
    return true;
  }

  if (id === 'caldera') {
    ctx.theme = 'voltaic_caldera';
    // 'caldera' — Expansive Concentric Crater with Rocky Containment Rings
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 5.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.68;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 18.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 5.5) / 13.5, 0.5, 0.95);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.45 + smoothstep(26, 52, dCenter) * 0.65;
          moisture[idx] = clamp(0.48 * (1.0 - (dCenter - 18.0) / 22.0), 0.12, 0.48);
        }
      }
    }

    paintSeepStream(
      [
        [34, 96],
        [42, 102],
        [50, 108],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed,
      GS
    );
    paintSeepStream(
      [
        [109, 47],
        [101, 41],
        [93, 35],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 11,
      GS
    );

    // 4 crisp 2-tile radial containment highways leading into the caldera bowl + perimeter lanes
    paintAsphaltPolyline(
      [
        [18, 118],
        [28, 98],
        [46, 84],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [25, 126],
        [48, 120],
        [64, 96],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [125, 25],
        [115, 45],
        [97, 59],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [118, 17],
        [95, 23],
        [79, 47],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [22, GC],
        [44, 44],
        [GC, 22],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.35,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [GC, 121],
        [99, 99],
        [121, GC],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.35,
      GS,
      false,
      presetRoads
    );

    // Perimeter sector-edge arterial spurs
    for (const spur of [
      [
        [22, GC],
        [2, GC],
      ],
      [
        [121, GC],
        [141, GC],
      ],
      [
        [GC, 22],
        [GC, 2],
      ],
      [
        [GC, 121],
        [GC, 141],
      ],
    ]) {
      paintAsphaltPolyline(spur, 1.05, biomes, heights, walkGrid, buildGrid, 0.35, GS, false, presetRoads);
    }

    // Flanking navigable geothermal cooling lagoons & shallow fords
    paintWaterBay(24, 42, 6.0, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 251, GS);
    paintWaterBay(119, 101, 6.0, 5.0, biomes, heights, moisture, walkGrid, buildGrid, seed + 257, GS);
    paintFordCrossing(20, 42, 28, 42, 1.9, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);
    paintFordCrossing(115, 101, 123, 101, 1.9, biomes, heights, moisture, walkGrid, buildGrid, -0.22, GS);

    const bankRects = [
      [3, 108, 6, 139],
      [6, 137, 34, 140],
      [137, 4, 140, 35],
      [109, 3, 138, 6],
    ];
    for (const [x0, z0, x1, z1] of bankRects) {
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const idx = tz * GS + tx;
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 2.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    for (const [cx, cz, cr] of [
      [9, 9, 5.8],
      [132, 132, 8.5],
      [52, 52, 3.8],
      [91, 91, 3.8],
      [54, 18, 4.4],
      [89, 125, 4.4],
      [18, 54, 4.4],
      [125, 89, 4.4],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.5, biomes, heights, walkGrid, buildGrid, seed + cx + cz, ctx.spawns, GS);
    }

    ctx.baseHeight = 0.45;

    seepNodes.push(
      { tx: 66, tz: GC, variant: 2 },
      { tx: 78, tz: GC, variant: 2 },
      { tx: 34, tz: 34, variant: 1 },
      { tx: 109, tz: 109, variant: 1 },
      { tx: 46, tz: 96, variant: 1 },
      { tx: 97, tz: 47, variant: 1 },
      { tx: 32, tz: 108, variant: 1 },
      { tx: 111, tz: 35, variant: 1 }
    );

    salvageNodes.push(
      { tx: 54, tz: GC },
      { tx: 89, tz: GC },
      { tx: GC, tz: 54 },
      { tx: GC, tz: 89 },
      { tx: 36, tz: 114 },
      { tx: 107, tz: 29 }
    );
    return true;
  }

  return false;
}
