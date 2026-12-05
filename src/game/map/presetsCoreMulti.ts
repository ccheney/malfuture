/**
 * Core 3-player and 4-player map recipes:
 * triad_foundry, hex_crossing, slag_delta, quadrant_megaplex, fourway_overpass, vitrix_basin.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import { BIOME, fbm2D, paintDisk, computeRegularSpawns, type LegacyMapContext } from './constants.js';
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import { paintCliffMesa, paintSeepStream } from './terrainSculpting.js';

export function applyCoreMultiRecipe(ctx: LegacyMapContext): boolean {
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

  if (id === 'triad_foundry') {
    // 3P Megacity: Three heavy smelter districts converging on a central foundry core
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.22;
    const spawns = computeRegularSpawns(3, 54, 150, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.3;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Three industrial acid coolant trenches along the mid-sector angles (90°, 210°, 330°)
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const p0 = [Math.round(GC + Math.cos(rad) * 18), Math.round(GC + Math.sin(rad) * 18)];
      const p1 = [Math.round(GC + Math.cos(rad) * 42), Math.round(GC + Math.sin(rad) * 42)];
      const p2 = [Math.round(GC + Math.cos(rad) * 60), Math.round(GC + Math.sin(rad) * 60)];
      paintSeepStream([p0, p1, p2], 2.0, 4.8, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Outer foundry perimeter rock walls on far corners away from spawns
    for (const [cx, cz, cr] of [
      [12, 12, 6.5],
      [131, 12, 6.5],
      [GC, 134, 6.2],
      [14, 131, 5.5],
      [130, 131, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // Tight central foundry intersection + 3 crisp 2-tile smelter highways + perimeter & inner rings
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.16, 2.6, GS, false, presetRoads);
    paintRingRoad(GC, GC, 28, 1.05, 18, biomes, heights, walkGrid, buildGrid, 0.16, GS, false, presetRoads);

    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 16), tz: Math.round(GC + Math.sin(rad) * 16), variant: 2 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 28), tz: Math.round(GC + Math.sin(rad) * 28) });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 52), tz: Math.round(GC + Math.sin(rad) * 52) });
    }
    for (const deg of [120, 180, 240, 300, 0, 60]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 44), tz: Math.round(GC + Math.sin(rad) * 44), variant: 1 });
    }
    return true;
  }

  if (id === 'hex_crossing') {
    // 3P Voltaic Caldera: Tri-axis transit boulevards radiating from a hexagonal Vitrix nexus
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 0.48;
    const spawns = computeRegularSpawns(3, 54, 135, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 4.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.72;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 14.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 4.5) / 11.0, 0.52, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.42 + smoothstep(24, 56, dCenter) * 0.72;
          moisture[idx] = clamp(0.46 * (1.0 - (dCenter - 14.5) / 22.0), 0.12, 0.46);
        }
      }
    }

    // Rocky basalt mesa arcs between spawns
    for (const deg of [75, 195, 315]) {
      const rad = (deg * Math.PI) / 180;
      paintCliffMesa(
        GC + Math.cos(rad) * 46,
        GC + Math.sin(rad) * 46,
        6.2,
        2.5,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        seed + deg,
        spawns,
        GS
      );
      paintCliffMesa(
        GC + Math.cos(rad) * 62,
        GC + Math.sin(rad) * 62,
        5.4,
        2.7,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        seed + deg + 7,
        spawns,
        GS
      );
    }

    // Crisp 2-tile tri-axis highways crossing the central nexus + hexagonal inner bypass ring
    paintRingRoad(GC, GC, 24, 1.05, 6, biomes, heights, walkGrid, buildGrid, 0.24, GS, true, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, 0.24, 0, GS, true, presetRoads);

    for (const deg of [75, 195, 315]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 14), tz: Math.round(GC + Math.sin(rad) * 14), variant: 2 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 24), tz: Math.round(GC + Math.sin(rad) * 24) });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 38), tz: Math.round(GC + Math.sin(rad) * 38) });
    }
    for (const deg of [105, 165, 225, 285, 345, 45]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 45), tz: Math.round(GC + Math.sin(rad) * 45), variant: 1 });
    }
    return true;
  }

  if (id === 'slag_delta') {
    // 3P Acid Marsh: Three-branching acid estuary dividing industrial districts
    ctx.theme = 'acid_marsh';
    ctx.baseHeight = 0.24;
    const spawns = computeRegularSpawns(3, 54, 150, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.34;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.22;
      }
    }

    // Three wide branching acid estuaries from center out to edges along 90°, 210°, 330°
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const pts = [];
      for (let r = 0; r <= 70; r += 14) {
        const wobble = r === 0 || r >= 65 ? 0 : Math.sin(r * 0.14 + deg) * 4.5;
        pts.push([
          clamp(Math.round(GC + Math.cos(rad) * r - Math.sin(rad) * wobble), 3, GS - 4),
          clamp(Math.round(GC + Math.sin(rad) * r + Math.cos(rad) * wobble), 3, GS - 4),
        ]);
      }
      paintSeepStream(pts, 4.2, 10.0, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // Central fertile Vitrix island inside the estuary confluence
    paintDisk(biomes, GC, GC, 12.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 12.0, 0.22, GS);
    paintDisk(walkGrid, GC, GC, 12.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 12.0, 0, GS);

    for (const [cx, cz, cr] of [
      [12, 12, 6.0],
      [131, 12, 6.0],
      [14, 131, 5.5],
      [130, 131, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // Elevated 2-tile causeway bridges spanning all 3 estuary branches + compact central hub
    paintRingRoad(GC, GC, 22, 1.3, 18, biomes, heights, walkGrid, buildGrid, 0.26, GS, false, presetRoads);
    paintRingRoad(GC, GC, 46, 1.3, 24, biomes, heights, walkGrid, buildGrid, 0.26, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.3, biomes, heights, walkGrid, buildGrid, 0.26, 2.4, GS, true, presetRoads);
    const slagBridges: Array<[number, number, number, number, number]> = [];
    for (const deg of [90, 210, 330]) {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const px = -uz;
      const pz = ux;
      for (const r of [22, 46]) {
        const cx = GC + ux * r;
        const cz = GC + uz * r;
        const span = 6;
        slagBridges.push([
          Math.round(cx - px * span),
          Math.round(cz - pz * span),
          Math.round(cx + px * span),
          Math.round(cz + pz * span),
          1.6,
        ]);
      }
    }
    expansionHints.explicitBridges = slagBridges;

    for (const deg of [30, 150, 270]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 10), tz: Math.round(GC + Math.sin(rad) * 10), variant: 2 });
    }
    for (const deg of [60, 120, 180, 240, 300, 0]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 34), tz: Math.round(GC + Math.sin(rad) * 34), variant: 1 });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 46), tz: Math.round(GC + Math.sin(rad) * 46) });
    }
    return true;
  }

  if (id === 'quadrant_megaplex') {
    // 4P Megacity: Four fortified megacity quadrants linked by orthogonal neon boulevards
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.2;
    const spawns = [
      { tx: 18, tz: 125 }, // SW
      { tx: 125, tz: 18 }, // NE
      { tx: 18, tz: 18 }, // NW
      { tx: 125, tz: 125 }, // SE
    ];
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

    // 4 quadrant drainage basins tucked off the main boulevards
    paintSeepStream(
      [
        [42, 42],
        [48, 48],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 1,
      GS
    );
    paintSeepStream(
      [
        [101, 42],
        [95, 48],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 2,
      GS
    );
    paintSeepStream(
      [
        [42, 101],
        [48, 95],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 3,
      GS
    );
    paintSeepStream(
      [
        [101, 101],
        [95, 95],
      ],
      2.1,
      5.0,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 4,
      GS
    );

    // 4 symmetrical urban bastion rock outcrops on outer cardinal rims
    for (const [cx, cz, cr] of [
      [GC, 6, 4.5],
      [GC, 137, 4.5],
      [6, GC, 4.5],
      [137, GC, 4.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Crisp 2-tile orthogonal grand cross boulevards + compact central junction + diagonal spokes + outer ring
    paintAsphaltPolyline(
      [
        [8, 71.5],
        [135, 71.5],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [71.5, 8],
        [71.5, 135],
      ],
      0.95,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS,
      false,
      presetRoads
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5, GS, true, presetRoads);

    seepNodes.push(
      { tx: 57, tz: 57, variant: 2 },
      { tx: 86, tz: 86, variant: 2 },
      { tx: 57, tz: 86, variant: 2 },
      { tx: 86, tz: 57, variant: 2 },
      { tx: GC, tz: 24, variant: 1 },
      { tx: GC, tz: 119, variant: 1 },
      { tx: 24, tz: GC, variant: 1 },
      { tx: 119, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 97 },
      { tx: 36, tz: 36 },
      { tx: 107, tz: 107 }
    );
    return true;
  }

  if (id === 'fourway_overpass') {
    // 4P Acid Marsh: Cruciform acid canals crossed by four elevated highway causeways
    ctx.theme = 'acid_marsh';
    ctx.baseHeight = 0.25;
    const spawns = [
      { tx: 18, tz: 125 }, // SW
      { tx: 125, tz: 18 }, // NE
      { tx: 18, tz: 18 }, // NW
      { tx: 125, tz: 125 }, // SE
    ];
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warpX = (fbm2D(tx * 0.05, tz * 0.05, seed + 17) - 0.5) * 4.5;
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 37) - 0.5) * 4.5;
        const dCross = Math.min(Math.abs(tx - GC + warpX), Math.abs(tz - GC + warpZ));
        if (dCross < 4.6) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.88;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCross < 10.8) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCross - 4.6) / 6.8, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.34;
          moisture[idx] = clamp(0.55 - (dCross - 10.8) * 0.03, 0.14, 0.55);
        }
      }
    }

    // Central overpass island
    paintDisk(biomes, GC, GC, 13.0, BIOME.DIRT, GS);
    paintDisk(heights, GC, GC, 13.0, 0.25, GS);
    paintDisk(walkGrid, GC, GC, 13.0, 1, GS);
    paintDisk(buildGrid, GC, GC, 13.0, 0, GS);

    // Outer corner cliffs
    for (const [cx, cz, cr] of [
      [6, 54, 4.0],
      [137, 89, 4.0],
      [54, 6, 4.0],
      [89, 137, 4.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.2, biomes, heights, walkGrid, buildGrid, seed + cx, spawns, GS);
    }

    // 4 crisp 2-tile causeway bridges crossing the cruciform canals (aligned cleanly with gridLines) + diagonal spokes
    paintAsphaltPolyline(
      [
        [44.5, 44.5],
        [100.5, 44.5],
        [100.5, 100.5],
        [44.5, 100.5],
        [44.5, 44.5],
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
    paintSpawnSpokesAndRing(spawns, 1.25, biomes, heights, walkGrid, buildGrid, 0.28, 2.2, GS, false, presetRoads);
    expansionHints.explicitBridges = [
      [63, 44.5, 81, 44.5, 1.5],
      [63, 100.5, 81, 100.5, 1.5],
      [44.5, 63, 44.5, 81, 1.5],
      [100.5, 63, 100.5, 81, 1.5],
    ];

    seepNodes.push(
      { tx: 65, tz: 65, variant: 2 },
      { tx: 78, tz: 78, variant: 2 },
      { tx: 65, tz: 78, variant: 2 },
      { tx: 78, tz: 65, variant: 2 },
      { tx: 46, tz: 24, variant: 1 },
      { tx: 97, tz: 119, variant: 1 },
      { tx: 24, tz: 46, variant: 1 },
      { tx: 119, tz: 97, variant: 1 }
    );
    salvageNodes.push(
      { tx: GC, tz: 42 },
      { tx: GC, tz: 101 },
      { tx: 42, tz: GC },
      { tx: 101, tz: GC },
      { tx: 54, tz: 54 },
      { tx: 89, tz: 89 }
    );
    return true;
  }

  if (id === 'vitrix_basin') {
    // 4P Voltaic Caldera: Four diamond command plateaus overlooking a sunken Vitrix super-deposit
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 1.45;
    const spawns = [
      { tx: GC, tz: 125 }, // S
      { tx: GC, tz: 18 }, // GN
      { tx: 18, tz: GC }, // W
      { tx: 125, tz: GC }, // E
    ];
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 5.0) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.78;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 20.0) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dCenter - 5.0) / 16.0, 0.54, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.4 + smoothstep(26, 52, dCenter) * 1.15;
          moisture[idx] = clamp(0.48 * (1.0 - (dCenter - 20.0) / 24.0), 0.12, 0.48);
        }
      }
    }

    // 4 corner caldera mesas framing the diagonal expansion valleys
    for (const [cx, cz, cr] of [
      [12, 12, 8.0],
      [131, 131, 8.0],
      [12, 131, 8.0],
      [131, 12, 8.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.7, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Elevated plateau cliff skirts around each spawn with wide asphalt ramps into the basin
    for (const s of spawns) {
      const isWest = s.tx < GC;
      const isNorth = s.tz < GC;
      const b = {
        minX: isWest ? s.tx - 7 : s.tx - 6,
        maxX: isWest ? s.tx + 6 : s.tx + 7,
        minZ: isNorth ? s.tz - 7 : s.tz - 6,
        maxZ: isNorth ? s.tz + 6 : s.tz + 7,
      };
      for (let tz = b.minZ - 3; tz <= b.maxZ + 3; tz++) {
        for (let tx = b.minX - 3; tx <= b.maxX + 3; tx++) {
          if (tx < 1 || tx >= GS - 1 || tz < 1 || tz >= GS - 1) continue;
          const inside = tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ;
          if (!inside) {
            const idx = tz * GS + tx;
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 1.15;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          }
        }
      }
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const rampStart = [Math.round(s.tx + ux * 7), Math.round(s.tz + uz * 7)];
      const rampEnd = [Math.round(s.tx + ux * 24), Math.round(s.tz + uz * 24)];
      paintAsphaltPolyline(
        [rampStart, rampEnd],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(1.45, 0.25, t),
        GS,
        false,
        presetRoads
      );
    }

    // Crisp 2-tile inner basin ring + perimeter rim highway
    paintRingRoad(GC, GC, 24, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.22, GS, false, presetRoads);
    paintRingRoad(GC, GC, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.95, GS, false, presetRoads);

    seepNodes.push(
      { tx: 60, tz: 60, variant: 2 },
      { tx: 83, tz: 83, variant: 2 },
      { tx: 60, tz: 83, variant: 2 },
      { tx: 83, tz: 60, variant: 2 },
      { tx: 32, tz: 32, variant: 1 },
      { tx: 111, tz: 111, variant: 1 },
      { tx: 32, tz: 111, variant: 1 },
      { tx: 111, tz: 32, variant: 1 }
    );
    salvageNodes.push(
      { tx: 42, tz: 42 },
      { tx: 101, tz: 101 },
      { tx: 42, tz: 101 },
      { tx: 101, tz: 42 },
      { tx: GC, tz: 48 },
      { tx: GC, tz: 95 }
    );
    return true;
  }

  return false;
}
