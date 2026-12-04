/**
 * Wave 1 Expansion map recipes:
 * orbital_graveyard, maglev_ringline, shattered_causeway, resonator_spire, blackout_megaplex.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import { BIOME, fbm2D, distToSegment, paintDisk, computeRegularSpawns, type LegacyMapContext } from './constants.js';
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import { paintCliffMesa, paintSeepStream } from './terrainSculpting.js';

export function applyWave1Recipe(ctx: LegacyMapContext): boolean {
  const {
    id,
    seed,
    reqPlayers,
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

  if (id === 'orbital_graveyard') {
    // Expansion 1: Orbital Graveyard (2P/4P default 4P) — pre-Fracture dreadnought crater spine, 5 Singularity Cores, Starfire pockets
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 0.65;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    let spawns;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: 125 },
        { tx: 125, tz: 18 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 20, tz: 123 },
        { tx: 123, tz: 20 },
        { tx: 20, tz: 20 },
        { tx: 123, tz: 123 },
      ];
    } else {
      spawns = computeRegularSpawns(pCount, 55, 150, GS);
    }
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const warpZ = (fbm2D(tx * 0.05, tz * 0.05, seed + 41) - 0.5) * 3.2;
        const inTrenchX = tx >= 20 && tx <= 123;
        const dTrench = Math.abs(tz - GC + warpZ);
        if (inTrenchX && dTrench < 8.0) {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = -0.32 + (n - 0.5) * 0.16;
          moisture[idx] = 0.44;
        } else if (inTrenchX && dTrench >= 8.0 && dTrench < 10.6) {
          // Upturned dreadnought trench rim ridges (broken cleanly at bridge crossings)
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.65;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.36 + smoothstep(26, 60, dCenter) * 0.55;
          moisture[idx] = 0.2;
        }
      }
    }

    // 3 glowing reactor impact craters inside the dreadnought spine
    for (const cx of [44, GC, 100]) {
      paintSeepStream(
        [
          [cx - 2, GC],
          [cx + 2, GC],
        ],
        3.8,
        6.2,
        biomes,
        heights,
        moisture,
        walkGrid,
        buildGrid,
        seed + cx,
        GS
      );
    }

    // Outer caldera cliff mesas framing flanks
    for (const [cx, cz, cr] of [
      [10, GC, 5.2],
      [133, GC, 5.2],
      [GC, 10, 5.5],
      [GC, 133, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.5, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Dreadnought crossing causeway bridges + perimeter ring & spawn spokes
    for (const bx of [44, GC, 100]) {
      paintAsphaltPolyline(
        [
          [bx - 0.5, 59],
          [bx - 0.5, 85],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.25,
        GS,
        false,
        presetRoads
      );
    }
    paintRingRoad(GC, GC, 46, 1.05, 28, biomes, heights, walkGrid, buildGrid, 0.52, GS, true, presetRoads);
    paintRingRoad(GC, GC, 24, 1.0, 20, biomes, heights, walkGrid, buildGrid, 0.25, GS, true, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 0, GS, true, presetRoads);

    // Starfire Vitrix pockets (variant: 3) along the dreadnought spine + Voltaic outer fields
    seepNodes.push(
      { tx: 58, tz: GC, variant: 3 },
      { tx: 86, tz: GC, variant: 3 },
      { tx: GC, tz: 56, variant: 3 },
      { tx: GC, tz: 88, variant: 3 },
      { tx: 34, tz: 48, variant: 2 },
      { tx: 109, tz: 95, variant: 2 },
      { tx: 34, tz: 95, variant: 2 },
      { tx: 109, tz: 48, variant: 2 }
    );
    salvageNodes.push(
      { tx: 32, tz: GC },
      { tx: 111, tz: GC },
      { tx: 56, tz: 36 },
      { tx: 87, tz: 107 },
      { tx: 56, tz: 107 },
      { tx: 87, tz: 36 }
    );
    expansionHints.explicitBridges = [
      [43.5, 64, 43.5, 80, 1.6],
      [71.5, 64, 71.5, 80, 1.6],
      [99.5, 64, 99.5, 80, 1.6],
    ];
    expansionHints.explicitRelics = [
      [GC, GC],
      [44, 62],
      [100, 82],
      [58, 84],
      [86, 60],
    ];
    return true;
  }

  if (id === 'maglev_ringline') {
    // Expansion 2: Maglev Ringline (4P/6P default 4P) — multi-district city encircled by elevated Maglev Freight Loop + 4 Waystations
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.22;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 4;
    let spawns;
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
    } else {
      spawns = computeRegularSpawns(pCount, 55, 150, GS);
    }
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.14;
      }
    }

    // Elevated Maglev Freight Ring embankment & track corridor (r ~ 36 octagonal loop)
    const maglevPts: Array<[number, number]> = [
      [GC, 34],
      [98, 44],
      [108, GC],
      [98, 100],
      [GC, 110],
      [46, 100],
      [36, GC],
      [46, 44],
    ];
    const maglevClosed = [...maglevPts, maglevPts[0]];
    paintAsphaltPolyline(maglevClosed, 2.2, biomes, heights, walkGrid, buildGrid, 0.72, GS);
    // Gentle sloped outer/inner shoulders along the maglev embankment
    for (let tz = 28; tz <= 116; tz++) {
      for (let tx = 28; tx <= 116; tx++) {
        const idx = tz * GS + tx;
        if (biomes[idx] === BIOME.ASPHALT) continue;
        let minD = Infinity;
        for (let i = 0; i < maglevPts.length; i++) {
          const [ax, az] = maglevPts[i];
          const [bx, bz] = maglevPts[(i + 1) % maglevPts.length];
          const d = distToSegment(tx, tz, ax, az, bx, bz);
          if (d < minD) minD = d;
        }
        if (minD < 4.5) {
          heights[idx] = lerp(0.72, 0.16, (minD - 2.2) / 2.3);
        }
      }
    }

    // 4 dedicated Waystation plazas at GN/E/S/W of the loop
    const wsCoords = [
      [GC, 34],
      [108, GC],
      [GC, 110],
      [36, GC],
    ];
    for (const [wx, wz] of wsCoords) {
      paintDisk(biomes, wx, wz, 3.6, BIOME.ASPHALT, GS);
      paintDisk(heights, wx, wz, 3.6, 0.72, GS);
      paintDisk(walkGrid, wx, wz, 3.6, 1, GS);
    }

    // Coolant basins inside the 4 urban quadrants + orthogonal boulevards
    paintSeepStream(
      [
        [52, 52],
        [57, 57],
      ],
      1.8,
      4.4,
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
        [91, 52],
        [86, 57],
      ],
      1.8,
      4.4,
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
        [52, 91],
        [57, 86],
      ],
      1.8,
      4.4,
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
        [91, 91],
        [86, 86],
      ],
      1.8,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 4,
      GS
    );

    paintAsphaltPolyline(
      [
        [12, 71.5],
        [131, 71.5],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      null,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [71.5, 12],
        [71.5, 131],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      null,
      GS,
      false,
      presetRoads
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, null, 2.6, GS, false, presetRoads);

    seepNodes.push(
      { tx: 60, tz: 60, variant: 2 },
      { tx: 83, tz: 83, variant: 2 },
      { tx: 60, tz: 83, variant: 2 },
      { tx: 83, tz: 60, variant: 2 },
      { tx: GC, tz: 20, variant: 1 },
      { tx: GC, tz: 123, variant: 1 },
      { tx: 20, tz: GC, variant: 1 },
      { tx: 123, tz: GC, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 46 },
      { tx: GC, tz: 97 },
      { tx: 34, tz: 34 },
      { tx: 109, tz: 109 }
    );
    expansionHints.explicitMaglev = maglevPts;
    expansionHints.explicitWaystations = [
      [GC, 34, 0],
      [108, GC, 2],
      [GC, 110, 4],
      [36, GC, 6],
    ];
    expansionHints.explicitGarrisons = [
      [54, 48],
      [89, 95],
      [54, 95],
      [89, 48],
      [48, GC],
      [95, GC],
    ];
    return true;
  }

  if (id === 'shattered_causeway') {
    // Expansion 3: Shattered Causeway (2P/4P default 2P) — 5 destructible bridges over wide glowing acid sea + island vaults
    ctx.theme = 'acid_marsh';
    ctx.baseHeight = 0.3;
    const pCount = reqPlayers || 2;
    let spawns;
    if (pCount === 2) {
      spawns = [
        { tx: 18, tz: GC },
        { tx: 125, tz: GC },
      ];
    } else if (pCount === 3) {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: GC },
        { tx: 20, tz: 25 },
      ];
    } else if (pCount === 4) {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: 25 },
        { tx: 20, tz: 25 },
        { tx: 123, tz: 118 },
      ];
    } else {
      spawns = [
        { tx: 20, tz: 118 },
        { tx: 123, tz: 25 },
        { tx: 18, tz: GC },
        { tx: 125, tz: GC },
        { tx: 20, tz: 25 },
        { tx: 123, tz: 118 },
      ];
    }
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 61) - 0.5) * 4.5;
        const dSea = Math.abs(tx - GC + warp);
        if (dSea < 13.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.95;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dSea < 19.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.22;
          moisture[idx] = clamp(1.0 - (dSea - 13.5) / 6.5, 0.58, 0.96);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = (n - 0.5) * 0.32;
          moisture[idx] = clamp(0.55 - (dSea - 19.5) * 0.03, 0.14, 0.55);
        }
      }
    }

    // 4 fortified mid-sea Vault Islands alternating piers to West & East shores (never creating a dry bypass)
    const islandSpecs = [
      { cx: GC, cz: 36, shoreX: 54, coastX: 32 },
      { cx: GC, cz: 60, shoreX: 89, coastX: 111 },
      { cx: GC, cz: 84, shoreX: 54, coastX: 32 },
      { cx: GC, cz: 108, shoreX: 89, coastX: 111 },
    ];
    for (const isl of islandSpecs) {
      paintDisk(biomes, isl.cx, isl.cz, 5.2, BIOME.DIRT, GS);
      paintDisk(heights, isl.cx, isl.cz, 5.2, 0.3, GS);
      paintDisk(walkGrid, isl.cx, isl.cz, 5.2, 1, GS);
      paintDisk(buildGrid, isl.cx, isl.cz, 5.2, 0, GS);
      paintAsphaltPolyline(
        [
          [isl.coastX, isl.cz],
          [isl.shoreX, isl.cz],
          [isl.cx, isl.cz],
        ],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.3,
        GS,
        false,
        presetRoads
      );
    }

    // 5 major destructible East-West highway causeway bridges across the acid sea
    const bridgeRows = [24, 48, GC, 96, 120];
    for (const bz of bridgeRows) {
      paintAsphaltPolyline(
        [
          [24, bz - 0.5],
          [119, bz - 0.5],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.32,
        GS,
        false,
        presetRoads
      );
    }
    // West & East coastal supply highways linking all 5 bridgeheads and spawns
    paintAsphaltPolyline(
      [
        [32, 18],
        [32, 125],
      ],
      1.05,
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
        [111, 18],
        [111, 125],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.32,
      GS,
      false,
      presetRoads
    );
    for (const s of spawns) {
      const targetX = s.tx < GC ? 32 : 111;
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [targetX, s.tz],
        ],
        1.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.32,
        GS,
        false,
        presetRoads
      );
    }

    seepNodes.push(
      { tx: 46, tz: 36, variant: 2 },
      { tx: 97, tz: 36, variant: 2 },
      { tx: 46, tz: 108, variant: 2 },
      { tx: 97, tz: 108, variant: 2 },
      { tx: 42, tz: GC, variant: 1 },
      { tx: 101, tz: GC, variant: 1 },
      { tx: 38, tz: 54, variant: 1 },
      { tx: 105, tz: 89, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: 24 },
      { tx: 97, tz: 24 },
      { tx: 46, tz: 120 },
      { tx: 97, tz: 120 },
      { tx: 48, tz: GC },
      { tx: 95, tz: GC }
    );
    expansionHints.explicitBridges = [
      ...bridgeRows.map((bz): [number, number, number, number, number] => [56, bz - 0.5, 87, bz - 0.5, 1.6]),
      ...islandSpecs.map((isl): [number, number, number, number, number] => {
        const isWest = isl.shoreX < isl.cx;
        const ax = isWest ? isl.shoreX : isl.cx + 5;
        const bx = isWest ? isl.cx - 5 : isl.shoreX;
        return [ax, isl.cz, bx, isl.cz, 1.5];
      }),
    ];
    expansionHints.explicitVaults = islandSpecs.map((isl) => [isl.cx, isl.cz]);
    return true;
  }

  if (id === 'resonator_spire') {
    // Expansion 4: Resonator Spire (3P/6P default 6P) — terraced hill climbing to 3 central elevated Sacred Resonators for KOTH
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 0.45;
    ctx.preserveRoadElevation = true;
    const pCount = reqPlayers || 6;
    const angleOff = pCount === 3 || pCount === 6 ? 150 : 135;
    const spawns = computeRegularSpawns(pCount, 56, angleOff, GS);
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const dCenter = Math.hypot(tx - GC, tz - GC);
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        if (dCenter < 20.0) {
          // Tier 3: Top Sacred Citadel Plateau
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 2.05 + (n - 0.5) * 0.14;
          moisture[idx] = 0.16;
        } else if (dCenter < 22.8) {
          // Upper cliff wall
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 2.15;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter < 37.0) {
          // Tier 2: Middle Terrace Ring
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 1.25 + (n - 0.5) * 0.18;
          moisture[idx] = 0.18;
        } else if (dCenter < 39.8) {
          // Lower cliff wall
          biomes[idx] = BIOME.CLIFF;
          heights[idx] = 1.35;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else {
          // Tier 1: Outer Foothills
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.45 + (n - 0.5) * 0.24;
          moisture[idx] = 0.2;
        }
      }
    }

    // 6 wide paved climb ramps from outer foothills -> mid terrace -> top Sacred Citadel
    const rampCount = 6;
    for (let i = 0; i < rampCount; i++) {
      const rad = ((i * 60 + 30) * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      const foot = [Math.round(GC + ux * 45), Math.round(GC + uz * 45)];
      const mid = [Math.round(GC + ux * 31), Math.round(GC + uz * 31)];
      const top = [Math.round(GC + ux * 16), Math.round(GC + uz * 16)];
      paintAsphaltPolyline(
        [foot, mid],
        1.45,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(0.45, 1.25, t),
        GS,
        false,
        presetRoads
      );
      paintAsphaltPolyline(
        [mid, top],
        1.45,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        (t) => lerp(1.25, 2.05, t),
        GS,
        false,
        presetRoads
      );
    }
    paintRingRoad(GC, GC, 30, 1.05, 24, biomes, heights, walkGrid, buildGrid, 1.25, GS, false, presetRoads);
    paintRingRoad(GC, GC, 15, 1.0, 18, biomes, heights, walkGrid, buildGrid, 2.05, GS, false, presetRoads);
    paintRingRoad(GC, GC, 50, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.45, GS, false, presetRoads);
    for (const s of spawns) {
      const dx = GC - s.tx;
      const dz = GC - s.tz;
      const len = Math.hypot(dx, dz) || 1;
      const rim = [Math.round(GC - (dx / len) * 48), Math.round(GC - (dz / len) * 48)];
      paintAsphaltPolyline(
        [[s.tx, s.tz], rim],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.45,
        GS,
        false,
        presetRoads
      );
    }

    // 3 prominent elevated concrete pads for the 3 central Sacred Resonators
    const sacredTargets: Array<[number, number]> = [
      [GC, 62],
      [63, 77],
      [81, 77],
    ];
    for (const [sx, sz] of sacredTargets) {
      paintDisk(biomes, sx, sz, 3.0, BIOME.ASPHALT, GS);
      paintDisk(heights, sx, sz, 3.0, 2.05, GS);
      paintDisk(walkGrid, sx, sz, 3.0, 1, GS);
    }

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      seepNodes.push({
        tx: Math.round(GC + Math.cos(rad) * 48),
        tz: Math.round(GC + Math.sin(rad) * 48),
        variant: deg % 120 === 0 ? 2 : 1,
      });
      salvageNodes.push({ tx: Math.round(GC + Math.cos(rad) * 30), tz: Math.round(GC + Math.sin(rad) * 30) });
    }
    expansionHints.explicitSacred = sacredTargets;
    expansionHints.sacredMinHeight = 1.85;
    return true;
  }

  if (id === 'blackout_megaplex') {
    // Expansion 5: Blackout Megaplex (2P/4P default 2P) — neon-rain night map with Overwatch Sensor Spires & frequent Ion Storms
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.18;
    const pCount = reqPlayers || 2;
    let spawns;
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
    } else {
      spawns = computeRegularSpawns(pCount, 54, 150, GS);
    }
    ctx.spawns = spawns;

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.055, tz * 0.055, seed);
        heights[idx] = (n - 0.5) * 0.22;
        biomes[idx] = BIOME.DIRT;
        moisture[idx] = 0.2;
      }
    }

    // Neon-acid industrial cooling pockets flanking the central Overwatch corridor
    paintSeepStream(
      [
        [34, 52],
        [38, 60],
      ],
      2.0,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 11,
      GS
    );
    paintSeepStream(
      [
        [109, 91],
        [105, 83],
      ],
      2.0,
      4.6,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 17,
      GS
    );
    paintSeepStream(
      [
        [52, 34],
        [60, 38],
      ],
      1.9,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 23,
      GS
    );
    paintSeepStream(
      [
        [91, 109],
        [83, 105],
      ],
      1.9,
      4.4,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + 29,
      GS
    );

    paintAsphaltPolyline(
      [
        [12, 71.5],
        [131, 71.5],
      ],
      1.0,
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
        [71.5, 12],
        [71.5, 131],
      ],
      1.0,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.14,
      GS,
      false,
      presetRoads
    );
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.8, GS, false, presetRoads);

    seepNodes.push(
      { tx: 56, tz: 56, variant: 2 },
      { tx: 87, tz: 87, variant: 2 },
      { tx: 56, tz: 87, variant: 1 },
      { tx: 87, tz: 56, variant: 1 },
      { tx: 30, tz: 90, variant: 1 },
      { tx: 113, tz: 53, variant: 1 }
    );
    salvageNodes.push(
      { tx: 46, tz: GC },
      { tx: 97, tz: GC },
      { tx: GC, tz: 42 },
      { tx: GC, tz: 101 },
      { tx: 36, tz: 36 },
      { tx: 107, tz: 107 }
    );
    return true;
  }

  return false;
}
