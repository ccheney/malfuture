/**
 * Solarpunk skirmish map recipe: Helios Commons (`helios_commons`).
 *
 * True N-fold radial symmetry supporting 2, 3, 4, 5, and 6 players fairly on one
 * sunlit terraced basin with zero toxic acid (`BIOME.SEEP`) tiles.
 */

import { clamp, smoothstep } from '../../engine/math.js';
import { BIOME, computeRegularSpawns, type LegacyMapContext } from './constants.js';
import { forEachNoiseTile, paintDiskZone, paintPortalSpur, unitDirToCenter } from './presetHelpers.js';
import { paintAsphaltPolyline, paintRingRoad } from './roadsAndUrban.js';
import { paintCliffMesa, paintFordCrossing, paintWaterStream } from './terrainSculpting.js';

const SUPPORTED_SOLARPUNK_COUNTS = new Set([2, 3, 4, 5, 6]);

function startAngleForCount(pCount: number): number {
  if (pCount === 2) return 135;
  if (pCount === 3) return 150;
  if (pCount === 4) return 135;
  if (pCount === 5) return 126;
  return 150;
}

export function applySolarpunkRecipe(ctx: LegacyMapContext): boolean {
  if (ctx.id !== 'helios_commons') return false;

  const {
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

  const pCount = reqPlayers && SUPPORTED_SOLARPUNK_COUNTS.has(reqPlayers) ? reqPlayers : 4;
  const startAngle = startAngleForCount(pCount);
  const spawns = computeRegularSpawns(pCount, 53, startAngle, GS);

  ctx.theme = 'solarpunk';
  ctx.baseHeight = 0.34;
  ctx.spawns = spawns;

  // Ordered N-fold radial angles (spokes) and sector bisectors (half-step between spokes)
  const stepDeg = 360 / pCount;
  const spokeAnglesDeg: number[] = [];
  const bisectorAnglesDeg: number[] = [];
  for (let i = 0; i < pCount; i++) {
    const deg = (startAngle + i * stepDeg) % 360;
    spokeAnglesDeg.push(deg);
    bisectorAnglesDeg.push((deg + stepDeg * 0.5) % 360);
  }

  // 1. Concentric sunlit terraced basin — ZERO BIOME.SEEP tiles
  forEachNoiseTile(ctx, 0.05, (tx, tz, idx, n) => {
    const r = Math.hypot(tx - GC, tz - GC);
    if (r <= 14.5) {
      // Central Sunwell Island — flat elevated garden terrace
      biomes[idx] = BIOME.DIRT;
      heights[idx] = 0.28 + (n - 0.5) * 0.06;
      moisture[idx] = 0.32;
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
    } else if (r <= 19.5) {
      // Clean turquoise freshwater canal ring
      biomes[idx] = BIOME.WATER;
      heights[idx] = -0.68;
      moisture[idx] = 1.0;
      walkGrid[idx] = 0;
      buildGrid[idx] = 0;
    } else if (r <= 21.5) {
      // Terraced rain-garden wetland verge along outer canal bank
      biomes[idx] = BIOME.MARSH;
      heights[idx] = 0.16 + (n - 0.5) * 0.04;
      moisture[idx] = 0.72;
      walkGrid[idx] = 1;
      buildGrid[idx] = 0;
    } else if (r <= 44.0) {
      // Mid-Ring Commons — gentle desaturated sage-earth meadow
      const rise = smoothstep(32, 44, r) * 0.08;
      biomes[idx] = BIOME.DIRT;
      heights[idx] = 0.22 + rise + (n - 0.5) * 0.1;
      moisture[idx] = clamp(0.36 - (r - 21.5) * 0.006, 0.2, 0.36);
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
    } else {
      // Outer Garden-Ward Plateaus
      const rise = smoothstep(44, 52, r) * 0.04;
      biomes[idx] = BIOME.DIRT;
      heights[idx] = 0.3 + rise + (n - 0.5) * 0.06;
      moisture[idx] = 0.22;
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
    }
  });

  // 2. Flatten buildable Garden-Ward spawn plateaus
  for (let i = 0; i < spawns.length; i++) {
    paintDiskZone(ctx, spawns[i].tx, spawns[i].tz, 11.5, BIOME.DIRT, 0.34, 1);
  }

  // 3. Bisector bioswale creeks (clean freshwater + rain-garden marsh banks) & shallow pebble fords
  for (let i = 0; i < bisectorAnglesDeg.length; i++) {
    const deg = bisectorAnglesDeg[i];
    const rad = (deg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uz = Math.sin(rad);

    // Wide shallow pebble ford across the inner canal at each bisector for fluid flanking
    paintFordCrossing(
      Math.round(GC + ux * 13.5),
      Math.round(GC + uz * 13.5),
      Math.round(GC + ux * 21.5),
      Math.round(GC + uz * 21.5),
      2.3,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      -0.12,
      GS
    );

    // Shallow radial turquoise bioswale creek in the mid-ring Commons (r = 25..41)
    const c0 = [clamp(Math.round(GC + ux * 25), 6, GS - 7), clamp(Math.round(GC + uz * 25), 6, GS - 7)];
    const c1 = [clamp(Math.round(GC + ux * 33), 6, GS - 7), clamp(Math.round(GC + uz * 33), 6, GS - 7)];
    const c2 = [clamp(Math.round(GC + ux * 41), 6, GS - 7), clamp(Math.round(GC + uz * 41), 6, GS - 7)];
    paintWaterStream(
      [c0, c1, c2],
      1.45,
      2.7,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      seed + Math.round(deg),
      GS
    );

    // Shallow pebble ford where the mid-ring boulevard (r = 32) crosses each bioswale creek
    const px = -uz;
    const pz = ux;
    const midX = GC + ux * 32;
    const midZ = GC + uz * 32;
    paintFordCrossing(
      Math.round(midX - px * 4.0),
      Math.round(midZ - pz * 4.0),
      Math.round(midX + px * 4.0),
      Math.round(midZ + pz * 4.0),
      2.3,
      biomes,
      heights,
      moisture,
      walkGrid,
      buildGrid,
      -0.1,
      GS
    );
  }

  // 4. Decorative mossy limestone outcrops framing far outer perimeter arcs between spawns
  for (let i = 0; i < bisectorAnglesDeg.length; i++) {
    const deg = bisectorAnglesDeg[i];
    const rad = (deg * Math.PI) / 180;
    const mx = clamp(Math.round(GC + Math.cos(rad) * 63), 8, GS - 9);
    const mz = clamp(Math.round(GC + Math.sin(rad) * 63), 8, GS - 9);
    paintCliffMesa(
      mx,
      mz,
      4.6,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + Math.round(deg) + 19,
      spawns,
      GS,
      true
    );
  }
  for (const [cx, cz, cr] of [
    [9, 9, 4.4],
    [GS - 10, 9, 4.4],
    [9, GS - 10, 4.4],
    [GS - 10, GS - 10, 4.4],
  ]) {
    paintCliffMesa(cx, cz, cr, 1.8, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS, true);
  }

  // 5. Limestone promenades: inner plaza ring + mid-ring boulevard + outer connector ring + N radial spokes
  paintRingRoad(GC, GC, 5.5, 0.95, 16, biomes, heights, walkGrid, buildGrid, 0.28, GS, false, presetRoads);
  paintRingRoad(GC, GC, 32, 1.05, 24, biomes, heights, walkGrid, buildGrid, 0.26, GS, false, presetRoads);
  paintRingRoad(GC, GC, 49, 1.0, 30, biomes, heights, walkGrid, buildGrid, 0.32, GS, false, presetRoads);

  const explicitBridges: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < spawns.length; i++) {
    const sp = spawns[i];
    const { ux, uz } = unitDirToCenter(sp.tx, sp.tz, GC);
    const innerTarget = [Math.round(GC - ux * 5.5), Math.round(GC - uz * 5.5)];
    paintAsphaltPolyline(
      [[sp.tx, sp.tz], innerTarget],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.3,
      GS,
      false,
      presetRoads
    );
    // Explicit arched canal bridge along each spawn's spoke across the inner canal (r = 21.5 -> 13.5)
    explicitBridges.push([
      Math.round(GC - ux * 21.5),
      Math.round(GC - uz * 21.5),
      Math.round(GC - ux * 13.5),
      Math.round(GC - uz * 13.5),
      1.6,
    ]);
  }
  expansionHints.explicitBridges = explicitBridges;

  // 2–4 clean valley entrance spurs from outer ring out to map edges (off-bisector, clear of cliffs & spawns)
  // so edge gateways (`spGardenGatewayPortal`) dress the map perimeter symmetrically.
  const portalAnglesDeg = pCount === 2 ? [45, 225] : pCount === 4 ? [0, 90, 180, 270] : [0, 120, 240];
  for (let i = 0; i < portalAnglesDeg.length; i++) {
    const rad = (portalAnglesDeg[i] * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uz = Math.sin(rad);
    const px0 = clamp(Math.round(GC + ux * 49), 4, GS - 5);
    const pz0 = clamp(Math.round(GC + uz * 49), 4, GS - 5);
    const px1 = clamp(Math.round(GC + ux * 69), 2, GS - 3);
    const pz1 = clamp(Math.round(GC + uz * 69), 2, GS - 3);
    // Skip a spur if it passes close to any spawn
    if (spawns.some((s) => Math.hypot(px1 - s.tx, pz1 - s.tz) < 16)) continue;
    paintPortalSpur(px0, pz0, px1, pz1, 0.32, ctx, 1.05);
  }

  // 6. Fair, symmetric resource & contested relay layout for 2P, 3P, 4P, 5P, and 6P
  // Note: `seepNodes` are Vitrix crystal deposit anchors (kept on clean walkable BIOME.DIRT).
  const pushPairedBisectorNodes = (innerRelayR: number, outerRelayR: number, expR: number): void => {
    for (const deg of bisectorAnglesDeg) {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      salvageNodes.push({ tx: Math.round(GC + ux * innerRelayR), tz: Math.round(GC + uz * innerRelayR) });
      salvageNodes.push({ tx: Math.round(GC + ux * outerRelayR), tz: Math.round(GC + uz * outerRelayR) });
      seepNodes.push({ tx: Math.round(GC + ux * 10.2), tz: Math.round(GC + uz * 10.2), variant: 2 });
      seepNodes.push({ tx: Math.round(GC + ux * expR), tz: Math.round(GC + uz * expR), variant: 1 });
    }
  };

  if (pCount === 2) {
    // 2P: 4 equidistant contested relays along the perpendicular bisectors (45 deg & 225 deg)
    pushPairedBisectorNodes(26, 56, 46);
    // Mirrored natural expansion crystal pockets (one per player, 45 deg off each spoke)
    for (const deg of spokeAnglesDeg) {
      const rad = ((deg - 45) * Math.PI) / 180;
      seepNodes.push({ tx: Math.round(GC + Math.cos(rad) * 46), tz: Math.round(GC + Math.sin(rad) * 46), variant: 1 });
    }
  } else if (pCount === 3) {
    // 3P: 6 equidistant contested relays (inner + outer along all 3 bisectors) + central & natural expansions
    pushPairedBisectorNodes(27, 56, 45);
  } else {
    // 4P, 5P, 6P: N equidistant contested relays on the mid-ring bisectors + N central + N natural expansions
    const relayR = pCount === 4 ? 35 : pCount === 5 ? 36 : 37;
    for (const deg of bisectorAnglesDeg) {
      const rad = (deg * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uz = Math.sin(rad);
      // Offset relay slightly along the ring from the bisector creek so it sits on crisp dry meadow
      const offDeg = deg + 8;
      const offRad = (offDeg * Math.PI) / 180;
      salvageNodes.push({
        tx: clamp(Math.round(GC + Math.cos(offRad) * relayR), 14, GS - 15),
        tz: clamp(Math.round(GC + Math.sin(offRad) * relayR), 14, GS - 15),
      });
      // Central Sunwell Island high-yield Vitrix crystal blooms
      seepNodes.push({
        tx: Math.round(GC + ux * 10.2),
        tz: Math.round(GC + uz * 10.2),
        variant: 2,
      });
      // Outer mid-ring expansion Vitrix crystal pockets (clean dry meadow past creek head)
      seepNodes.push({
        tx: clamp(Math.round(GC + ux * 46), 12, GS - 13),
        tz: clamp(Math.round(GC + uz * 46), 12, GS - 13),
        variant: 1,
      });
    }
  }

  return true;
}
