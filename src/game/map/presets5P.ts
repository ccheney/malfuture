/**
 * Dedicated 5-player map recipes covering all missing 5P map sets:
 * - Core 5P Skirmish (3): `pentad_concourse` (megacity), `pentagon_caldera` (voltaic_caldera), `fivefold_estuary` (acid_marsh)
 * - Wave 1 Expansion 5P (1): `pentad_ringline` (megacity maglev freight loop)
 * - Wave 2 Expansion 5P (1): `canyon_pentad` (wasteland terraced mesas, oasis fords & hazards)
 *
 * Every recipe uses true 72-degree pentagonal radial symmetry (`startAngle = 54`) so all 5 spawns
 * have identical distances to neighbors, contested relays, and central objectives.
 */

import { clamp, lerp, smoothstep } from '../../engine/math.js';
import { BIOME, computeRegularSpawns, type LegacyMapContext } from './constants.js';
import {
  fillDirtAndRollingHills,
  forEachNoiseTile,
  paintCliffMesaList,
  paintDiskZone,
  paintFlatNoiseTerrain,
  unitDirToCenter,
} from './presetHelpers.js';
import { paintAsphaltPolyline, paintRingRoad, paintSpawnSpokesAndRing } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintFordCrossing,
  paintSeepStream,
  paintSwitchbackRamp,
  paintTerracedPlateau,
  paintWaterStream,
} from './terrainSculpting.js';

const PENTAD_START_DEG = 54;
const PENTAD_SPAWN_DEGS: readonly number[] = [54, 126, 198, 270, 342];
const PENTAD_MID_DEGS: readonly number[] = [18, 90, 162, 234, 306];

function polarTile(gc: number, deg: number, radius: number, gs: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [
    clamp(Math.round(gc + Math.cos(rad) * radius), 8, gs - 9),
    clamp(Math.round(gc + Math.sin(rad) * radius), 8, gs - 9),
  ];
}

function pushPentadEconomy(
  ctx: LegacyMapContext,
  angles: readonly number[],
  innerSeepR: number,
  outerSeepR: number,
  salvageR: number,
  innerVariant = 2,
  outerVariant = 1
): void {
  const { GC, GS, seepNodes, salvageNodes } = ctx;
  for (let i = 0; i < angles.length; i++) {
    const deg = angles[i];
    const [ix, iz] = polarTile(GC, deg, innerSeepR, GS);
    const [ox, oz] = polarTile(GC, deg, outerSeepR, GS);
    const [sx, sz] = polarTile(GC, deg, salvageR, GS);
    seepNodes.push({ tx: ix, tz: iz, variant: innerVariant });
    seepNodes.push({ tx: ox, tz: oz, variant: outerVariant });
    salvageNodes.push({ tx: sx, tz: sz });
  }
}

function pointToSegmentDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 1e-6 ? clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function apply5PRecipe(ctx: LegacyMapContext): boolean {
  const { id, seed, GS, GC, heights, biomes, moisture, walkGrid, buildGrid, presetRoads, expansionHints } = ctx;

  if (id === 'pentad_concourse') {
    // Core 5P Megacity: Five arcology districts orbiting a pentagonal ring boulevard and neon metro core
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.2;
    const spawns = computeRegularSpawns(5, 54, PENTAD_START_DEG, GS);
    ctx.spawns = spawns;

    paintFlatNoiseTerrain(ctx, 0.26, 0.12);

    // 5 compact acid-coolant basins nestled in mid-ring pockets between the 5 radial spokes
    for (const deg of PENTAD_MID_DEGS) {
      const p0 = polarTile(GC, deg, 32, GS);
      const p1 = polarTile(GC, deg, 40, GS);
      paintSeepStream([p0, p1], 1.8, 4.3, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    paintCliffMesaList(
      ctx,
      [
        [10, 10, 6.0],
        [133, 10, 6.0],
        [10, 133, 6.0],
        [133, 133, 6.0],
      ],
      2.3,
      (cx, cz) => cx + cz
    );

    paintRingRoad(GC, GC, 24, 1.05, 25, biomes, heights, walkGrid, buildGrid, 0.14, GS, false, presetRoads);
    paintRingRoad(GC, GC, 47, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.14, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, 0.14, 2.5, GS, false, presetRoads);

    pushPentadEconomy(ctx, PENTAD_MID_DEGS, 16, 54, 28, 2, 1);
    return true;
  }

  if (id === 'pentagon_caldera') {
    // Core 5P Voltaic Caldera: Five terraced command ridges overlooking a sunken Voltaic super-crater
    ctx.theme = 'voltaic_caldera';
    ctx.baseHeight = 0.52;
    const spawns = computeRegularSpawns(5, 54, PENTAD_START_DEG, GS);
    ctx.spawns = spawns;

    forEachNoiseTile(ctx, 0.055, (tx, tz, idx, n) => {
      const dist = Math.hypot(tx - GC, tz - GC);
      const isCore = dist < 5.0;
      const isRing = !isCore && dist < 15.0;
      biomes[idx] = isCore ? BIOME.SEEP : isRing ? BIOME.MARSH : BIOME.DIRT;
      heights[idx] = isCore ? -0.74 : isRing ? -0.18 : (n - 0.5) * 0.4 + smoothstep(24, 56, dist) * 0.78;
      moisture[idx] = isCore
        ? 1.0
        : isRing
          ? clamp(1.0 - (dist - 5.0) / 11.0, 0.54, 0.96)
          : clamp(0.46 * (1.0 - (dist - 15.0) / 22.0), 0.12, 0.46);
      if (isCore) walkGrid[idx] = 0;
      if (isCore || isRing) buildGrid[idx] = 0;
    });

    // 5 basalt cliff mesas framing the mid-sector flanks between spawns
    for (const deg of PENTAD_MID_DEGS) {
      const [mx, mz] = polarTile(GC, deg, 45, GS);
      paintCliffMesa(mx, mz, 5.8, 2.45, biomes, heights, walkGrid, buildGrid, seed + deg, spawns, GS);
    }

    paintRingRoad(GC, GC, 21, 1.05, 25, biomes, heights, walkGrid, buildGrid, 0.12, GS, false, presetRoads);
    paintRingRoad(GC, GC, 47, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.48, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, null, 0, GS, false, presetRoads);

    pushPentadEconomy(ctx, PENTAD_MID_DEGS, 15, 55, 29, 2, 1);
    return true;
  }

  if (id === 'fivefold_estuary') {
    // Core 5P Acid Marsh: Five-armed acid estuary encircling a central refinery island with 5 bridge causeways
    ctx.theme = 'acid_marsh';
    ctx.baseHeight = 0.24;
    const spawns = computeRegularSpawns(5, 54, PENTAD_START_DEG, GS);
    ctx.spawns = spawns;

    forEachNoiseTile(ctx, 0.052, (tx, tz, idx, n) => {
      const dCenter = Math.hypot(tx - GC, tz - GC);
      if (dCenter < 14.5) {
        // Contested central refinery island
        biomes[idx] = BIOME.DIRT;
        heights[idx] = 0.28 + (n - 0.5) * 0.16;
        moisture[idx] = 0.26;
      } else if (dCenter < 24.5) {
        // Encircling acid moat bridged by 5 radial causeways
        biomes[idx] = BIOME.SEEP;
        heights[idx] = -0.82;
        moisture[idx] = 1.0;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      } else if (dCenter < 29.5) {
        biomes[idx] = BIOME.MARSH;
        heights[idx] = -0.18;
        moisture[idx] = clamp(1.0 - (dCenter - 24.5) / 5.5, 0.56, 0.96);
        buildGrid[idx] = 0;
      } else {
        biomes[idx] = BIOME.DIRT;
        heights[idx] = 0.24 + (n - 0.5) * 0.26;
        moisture[idx] = clamp(0.42 * (1.0 - (dCenter - 29.5) / 24.0), 0.14, 0.42);
      }
    });

    // Five branching estuary channels between outer spawn sectors (stopping clear of outer ring road at r=48)
    for (const deg of PENTAD_MID_DEGS) {
      const p0 = polarTile(GC, deg, 24, GS);
      const p1 = polarTile(GC, deg, 33, GS);
      const p2 = polarTile(GC, deg, 40, GS);
      paintSeepStream([p0, p1, p2], 2.0, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    // 5 wide elevated causeways crossing the acid moat into the central island + outer perimeter ring
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      const { ux, uz } = unitDirToCenter(s.tx, s.tz, GC);
      const outerBank: [number, number] = [Math.round(GC - ux * 29), Math.round(GC - uz * 29)];
      const innerEdge: [number, number] = [Math.round(GC - ux * 11), Math.round(GC - uz * 11)];
      paintAsphaltPolyline(
        [[s.tx, s.tz], outerBank],
        1.15,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        0.24,
        GS,
        false,
        presetRoads
      );
      paintAsphaltPolyline(
        [outerBank, innerEdge, [GC, GC]],
        1.25,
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
    paintRingRoad(GC, GC, 48, 1.05, 30, biomes, heights, walkGrid, buildGrid, 0.24, GS, false, presetRoads);
    paintDiskZone(ctx, GC, GC, 3.0, BIOME.ASPHALT, 0.28);

    pushPentadEconomy(ctx, PENTAD_MID_DEGS, 10, 50, 32, 2, 1);
    return true;
  }

  if (id === 'pentad_ringline') {
    // Wave 1 Expansion 5P: Five corporate wards orbiting an elevated 10-point pentagonal Maglev Freight Loop
    ctx.theme = 'megacity';
    ctx.baseHeight = 0.22;
    ctx.preserveRoadElevation = true;
    const spawns = computeRegularSpawns(5, 54, PENTAD_START_DEG, GS);
    ctx.spawns = spawns;

    paintFlatNoiseTerrain(ctx, 0.22, 0.14);

    // 10-vertex elevated pentagonal Maglev Freight Loop (r = 35)
    const maglevPts: Array<[number, number]> = [];
    for (let i = 0; i < 10; i++) {
      const deg = PENTAD_START_DEG + i * 36;
      maglevPts.push(polarTile(GC, deg, 35, GS));
    }
    paintAsphaltPolyline([...maglevPts, maglevPts[0]], 2.1, biomes, heights, walkGrid, buildGrid, 0.7, GS);
    const segCount = maglevPts.length;
    for (let tz = 26; tz <= 118; tz++) {
      const row = tz * GS;
      for (let tx = 26; tx <= 118; tx++) {
        if (biomes[row + tx] === BIOME.ASPHALT) continue;
        let nearest = 99;
        for (let i = 0; i < segCount; i++) {
          const a = maglevPts[i];
          const b = maglevPts[(i + 1) % segCount];
          const segDist = pointToSegmentDist(tx, tz, a[0], a[1], b[0], b[1]);
          if (segDist < nearest) nearest = segDist;
        }
        if (nearest < 4.4) heights[row + tx] = lerp(0.7, 0.16, (nearest - 2.1) / 2.3);
      }
    }

    // 5 dedicated Waystation plazas at the 5 mid-sector vertices along the Maglev Loop
    const explicitWaystations: Array<[number, number, number]> = [];
    for (let i = 0; i < 5; i++) {
      const segIdx = i * 2 + 1;
      const [wx, wz] = maglevPts[segIdx];
      paintDiskZone(ctx, wx, wz, 3.5, BIOME.ASPHALT, 0.7);
      explicitWaystations.push([wx, wz, segIdx]);
    }

    // 5 inner coolant basins between radial spokes
    for (const deg of PENTAD_MID_DEGS) {
      const p0 = polarTile(GC, deg, 18, GS);
      const p1 = polarTile(GC, deg, 24, GS);
      paintSeepStream([p0, p1], 1.7, 4.1, biomes, heights, moisture, walkGrid, buildGrid, seed + deg, GS);
    }

    paintRingRoad(GC, GC, 48, 1.05, 30, biomes, heights, walkGrid, buildGrid, null, GS, false, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.05, biomes, heights, walkGrid, buildGrid, null, 2.6, GS, false, presetRoads);

    pushPentadEconomy(ctx, PENTAD_MID_DEGS, 12, 53, 42, 2, 1);
    expansionHints.explicitMaglev = maglevPts;
    expansionHints.explicitWaystations = explicitWaystations;
    expansionHints.explicitGarrisons = PENTAD_SPAWN_DEGS.map((deg) => polarTile(GC, deg, 25, GS));
    return true;
  }

  if (id === 'canyon_pentad') {
    // Wave 2 Expansion 5P (Wasteland): Five ramped badlands mesas overlooking a central oasis lagoon & 5 tactical fords
    ctx.theme = 'wasteland';
    ctx.baseHeight = 0.28;
    ctx.preserveRoadElevation = true;
    const cpStartDeg = 18;
    const cpSpawnDegs = [18, 90, 162, 234, 306];
    const cpMidDegs = [54, 126, 198, 270, 342];
    const spawns = computeRegularSpawns(5, 51, cpStartDeg, GS);
    ctx.spawns = spawns;

    fillDirtAndRollingHills(ctx, 0.14, {
      baseHeight: 0.28,
      amplitude: 0.34,
      frequency: 0.036,
      duneWeight: 0.42,
      duneAngle: 0.42,
    });

    // Central freshwater oasis pools nestled between the 5 radial avenues, linked by 5 wide shallow tactical fords
    for (let i = 0; i < 5; i++) {
      const deg = cpMidDegs[i];
      const p0 = polarTile(GC, deg - 18, 17, GS);
      const pMid = polarTile(GC, deg, 19, GS);
      const p1 = polarTile(GC, deg + 18, 17, GS);
      paintWaterStream([p0, pMid, p1], 2.5, 4.4, biomes, heights, moisture, walkGrid, buildGrid, seed + i * 17, GS);
    }
    for (const deg of cpSpawnDegs) {
      const [fx0, fz0] = polarTile(GC, deg, 12, GS);
      const [fx1, fz1] = polarTile(GC, deg, 24, GS);
      paintFordCrossing(fx0, fz0, fx1, fz1, 3.2, biomes, heights, moisture, walkGrid, buildGrid, -0.18, GS);
    }

    // 5 high-ground buildable badlands mesas along the mid-sector flanks + driveable switchback ramps
    for (let i = 0; i < cpMidDegs.length; i++) {
      const deg = cpMidDegs[i];
      const [mx, mz] = polarTile(GC, deg, 35, GS);
      paintTerracedPlateau(
        mx,
        mz,
        7.5,
        7.5,
        2.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        seed + deg * 3,
        spawns,
        {},
        GS
      );
      const [r0x, r0z] = polarTile(GC, deg, 24, GS);
      const [r1x, r1z] = polarTile(GC, deg + 8, 29, GS);
      const [r2x, r2z] = polarTile(GC, deg, 32, GS);
      paintSwitchbackRamp(
        [
          [r0x, r0z],
          [r1x, r1z],
          [r2x, r2z],
        ],
        1.9,
        0.28,
        2.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS
      );
    }

    paintRingRoad(GC, GC, 46, 1.1, 30, biomes, heights, walkGrid, buildGrid, null, GS, true, presetRoads);
    paintSpawnSpokesAndRing(spawns, 1.1, biomes, heights, walkGrid, buildGrid, null, 2.6, GS, true, presetRoads);

    pushPentadEconomy(ctx, cpMidDegs, 9, 53, 27, 2, 1);

    expansionHints.explicitStealthParks = cpMidDegs.map((deg) => polarTile(GC, deg, 24, GS));
    expansionHints.explicitCryoLeaks = cpSpawnDegs.map((deg) => polarTile(GC, deg + 18, 33, GS));
    expansionHints.explicitGeoVents = cpMidDegs.map((deg) => polarTile(GC, deg, 46, GS));
    return true;
  }

  return false;
}
