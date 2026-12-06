/**
 * Monolith Siege: Asymmetric Fortress Map Architecture & 2 Signature Siege Maps:
 * - monolith_citadel (voltaic_caldera theme): 2-tier plateau fortress, 3 ramped/bridged
 *   avenues, shallow BIOME.FORD flank channels, mid-ring Salvage Relays & Cryo traps,
 *   and outer Attacker staging rings with Starfire/Voltaic fields & Tech Landmarks.
 * - iron_bastion (megacity theme): East-ridge urban fortress behind a flooded acid canal
 *   crossed by 4 destructible bridges and 2 collapsible tunnel portals, packed with
 *   Garrison Strongpoints, Live Street Transformers, and wide western staging yards.
 *
 * Pure deterministic map recipes (144x144 gen grid upsampled to 192x192).
 */

import { MAP_SIZE, clamp, lerp } from '../../engine/math.js';
import type { GameModeId, MapMeta, MonolithSiegeSplit } from '../types.js';
import {
  BIOME,
  SIEGE_MAP_SEEDS,
  fbm2D,
  paintDisk,
  type CitadelBlueprintHint,
  type LegacyMapContext,
  type RoleSpawns,
  type SpawnPoint,
} from './constants.js';
export { SIEGE_MAP_SEEDS };
import { paintAsphaltPolyline, paintRingRoad } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintFordCrossing,
  paintRollingHills,
  paintSwitchbackRamp,
  paintTerracedPlateau,
} from './terrainSculpting.js';

/** Canonical Monolith Siege Citadel plateau elevation threshold (>= 1.8 for High-Ground bonuses). */
export const SIEGE_CITADEL_HEIGHT = {
  minHighGround: 1.8,
  outerBailey: 1.92,
  innerKeep: 2.48,
  eastRidge: 1.92,
  stagingGround: 0.28,
} as const;

export const SIEGE_MAPS: MapMeta[] = [
  {
    id: 'monolith_citadel',
    name: 'Monolith Citadel',
    shortName: 'Citadel',
    players: 4,
    configurablePlayers: [2, 3, 4],
    supportedPlayers: [2, 3, 4],
    size: MAP_SIZE,
    theme: 'voltaic_caldera',
    badge: '2-Tier Fortress',
    tag: 'Asymmetric Citadel',
    tagline:
      'Elevated 2-tier volcanic citadel above an acid moat with 3 bridged avenues, skimmer ford flanks, and outer Starfire rings',
    subtitle:
      'Elevated 2-tier volcanic citadel above an acid moat with 3 bridged avenues, skimmer ford flanks, and outer Starfire rings',
    desc: 'Fortify a towering 2-tier volcanic citadel overlooking a glowing acid moat. Defenders command high-ground Outer Bailey and Inner Keep terraces, while Attackers stage across rich outer Starfire/Voltaic rings to breach three bridged ramp avenues or raid via shallow skimmer ford channels.',
    teamsHint: '1v1, 1v2, 2v2, or 1v3 Monolith Siege',
    suggestedAlliances: ['1v1', '1v2', '2v2', '1v3'],
    layout: 'siege_2tier_citadel',
    seed: SIEGE_MAP_SEEDS.monolith_citadel,
    modeTags: ['monolith_siege'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH', 'FORD'],
      citadelHeight: SIEGE_CITADEL_HEIGHT.innerKeep,
      outerBaileyHeight: SIEGE_CITADEL_HEIGHT.outerBailey,
      bridgeCount: 3,
      fordCount: 3,
      splits: ['1v1', '1v2', '2v2', '1v3'],
    },
    terrainFeatures: {
      asymmetricSiege: true,
      twoTierCitadel: true,
      elevatedCorePlateau: true,
      acidMoat: true,
      destructibleBridges: true,
      shallowFords: true,
      starfirePockets: true,
    },
    expansion: true,
  },
  {
    id: 'iron_bastion',
    name: 'Iron Bastion',
    shortName: 'Bastion',
    players: 4,
    configurablePlayers: [2, 3, 4],
    supportedPlayers: [2, 3, 4],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: '4-Bridge Canal',
    tag: 'Urban Fortress',
    tagline:
      'East-ridge urban fortress behind a flooded acid canal with 4 destructible bridges, 2 collapsible tunnels, and western staging yards',
    subtitle:
      'East-ridge urban fortress behind a flooded acid canal with 4 destructible bridges, 2 collapsible tunnels, and western staging yards',
    desc: 'Defend an elevated east-ridge megacity bastion packed with Garrison Strongpoints and Live Street Transformers behind a flooded acid canal. Attackers marshal in wide western industrial staging yards to storm four destructible canal bridges and two collapsible mountain tunnel portals.',
    teamsHint: '1v1, 1v2, 2v2, or 1v3 Monolith Siege',
    suggestedAlliances: ['1v1', '1v2', '2v2', '1v3'],
    layout: 'siege_east_bastion',
    seed: SIEGE_MAP_SEEDS.iron_bastion,
    modeTags: ['monolith_siege'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH'],
      citadelHeight: SIEGE_CITADEL_HEIGHT.eastRidge,
      bridgeCount: 4,
      tunnelCount: 2,
      splits: ['1v1', '1v2', '2v2', '1v3'],
    },
    terrainFeatures: {
      asymmetricSiege: true,
      eastRidgeFortress: true,
      elevatedCorePlateau: true,
      acidCanal: true,
      destructibleBridges: true,
      collapsibleTunnels: true,
      garrisonPrecincts: true,
      streetTransformers: true,
    },
    expansion: true,
  },
];

export const SIEGE_MAP_CATALOG = SIEGE_MAPS;
export const SIEGE_MAP_BY_ID: Record<string, MapMeta> = Object.fromEntries(SIEGE_MAPS.map((m) => [m.id, m]));

export interface ResolvedSiegeSplit {
  split: MonolithSiegeSplit;
  defenderCount: 1 | 2;
  attackerCount: 1 | 2 | 3;
  isExplicit: boolean;
}

/**
 * Resolve player count + optional `siegeSplit` into canonical Monolith Siege team split counts.
 */
export function resolveSiegeSplit(reqPlayers: number | null, siegeSplit?: MonolithSiegeSplit): ResolvedSiegeSplit {
  if (siegeSplit === '1v1') return { split: '1v1', defenderCount: 1, attackerCount: 1, isExplicit: true };
  if (siegeSplit === '1v2') return { split: '1v2', defenderCount: 1, attackerCount: 2, isExplicit: true };
  if (siegeSplit === '2v1') return { split: '2v1', defenderCount: 2, attackerCount: 1, isExplicit: true };
  if (siegeSplit === '2v2') return { split: '2v2', defenderCount: 2, attackerCount: 2, isExplicit: true };
  if (siegeSplit === '1v3') return { split: '1v3', defenderCount: 1, attackerCount: 3, isExplicit: true };

  const n = Math.floor(Number(reqPlayers) || 4);
  if (n <= 2) return { split: '1v1', defenderCount: 1, attackerCount: 1, isExplicit: false };
  if (n === 3) return { split: '1v2', defenderCount: 1, attackerCount: 2, isExplicit: false };
  // Default 4P aligns with Simulation's default 1 Defender + 3 Attackers while exposing D1 in roleSpawns.
  return { split: '1v3', defenderCount: 1, attackerCount: 3, isExplicit: false };
}

function buildRoleAndActiveSpawns(
  defPool: readonly SpawnPoint[],
  atkPool: readonly SpawnPoint[],
  splitInfo: ResolvedSiegeSplit
): { spawns: SpawnPoint[]; roleSpawns: RoleSpawns } {
  const activeDef = defPool.slice(0, splitInfo.defenderCount);
  const activeAtk = atkPool.slice(0, splitInfo.attackerCount);
  const spawns = [...activeDef, ...activeAtk];
  if (splitInfo.isExplicit || splitInfo.split === '1v1') {
    return {
      spawns,
      roleSpawns: {
        defender: activeDef.map((s) => ({ ...s })),
        attacker: activeAtk.map((s) => ({ ...s })),
      },
    };
  }
  // Default 3P/4P (no explicit siegeSplit): expose full D0..D1 and A0..A2 pools so swaps (1v2 <-> 2v1, 1v3 <-> 2v2) work cleanly.
  return {
    spawns,
    roleSpawns: {
      defender: defPool.map((s) => ({ ...s })),
      attacker: atkPool.map((s) => ({ ...s })),
    },
  };
}

function paintRampWithCenterRoad(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  rampHalfW: number,
  roadHalfW: number,
  hStart: number,
  hEnd: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  gridSize: number,
  recordTo?: Array<Array<[number, number]>>
): void {
  paintSwitchbackRamp(
    [
      [ax, az],
      [bx, bz],
    ],
    rampHalfW,
    hStart,
    hEnd,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    gridSize
  );
  paintAsphaltPolyline(
    [
      [ax, az],
      [bx, bz],
    ],
    roadHalfW,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    (t) => lerp(hStart, hEnd, t),
    gridSize,
    false,
    recordTo
  );
  const minX = clamp(Math.floor(Math.min(ax, bx) - rampHalfW - 1), 2, gridSize - 3);
  const maxX = clamp(Math.ceil(Math.max(ax, bx) + rampHalfW + 1), 2, gridSize - 3);
  const minZ = clamp(Math.floor(Math.min(az, bz) - rampHalfW - 1), 2, gridSize - 3);
  const maxZ = clamp(Math.ceil(Math.max(az, bz) + rampHalfW + 1), 2, gridSize - 3);
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] === BIOME.RAMP) {
        walkGrid[idx] = 1;
        buildGrid[idx] = 0;
      }
    }
  }
}

function paintFlatDiskZone(
  cx: number,
  cz: number,
  radius: number,
  heightVal: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  GS: number
): void {
  const r2 = radius * radius;
  const minX = clamp(Math.floor(cx - radius), 2, GS - 3);
  const maxX = clamp(Math.ceil(cx + radius), 2, GS - 3);
  const minZ = clamp(Math.floor(cz - radius), 2, GS - 3);
  const maxZ = clamp(Math.ceil(cz + radius), 2, GS - 3);
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if ((tx - cx) ** 2 + (tz - cz) ** 2 > r2) continue;
      const idx = tz * GS + tx;
      biomes[idx] = BIOME.DIRT;
      heights[idx] = heightVal;
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
    }
  }
}

function paintPortalSpur(ax: number, az: number, bx: number, bz: number, h: number, ctx: LegacyMapContext): void {
  paintAsphaltPolyline(
    [
      [ax, az],
      [bx, bz],
    ],
    1.1,
    ctx.biomes,
    ctx.heights,
    ctx.walkGrid,
    ctx.buildGrid,
    h,
    ctx.GS,
    false,
    ctx.presetRoads
  );
}

function buildCitadelBlueprint(anchorTx: number, anchorTz: number, radius: number): CitadelBlueprintHint {
  // Coordinates are in 144x144 gen-grid and scaled to 192x192 in mapGen.ts.
  // Yard occupies 4x4 at (anchorTx - 2, anchorTz - 2); offsets keep clear of Yard, Refinery & exit aprons.
  const yardTx = anchorTx - 2;
  const yardTz = anchorTz - 2;
  return {
    centerTx: yardTx,
    centerTz: yardTz,
    radius,
    structures: [
      { type: 'power', tx: yardTx - 5, tz: yardTz - 3 },
      { type: 'power', tx: yardTx, tz: yardTz - 4 },
      { type: 'power', tx: yardTx + 4, tz: yardTz - 3 },
      { type: 'extractor', tx: yardTx - 5, tz: yardTz + 2 },
      { type: 'repairbay', tx: yardTx - 1, tz: yardTz + 4 },
      { type: 'droidbay', tx: yardTx + 4, tz: yardTz + 4 },
    ],
  };
}

export function applySiegeRecipe(ctx: LegacyMapContext): boolean {
  const {
    id,
    seed,
    reqPlayers,
    siegeSplit,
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

  // =========================================================================
  // 1. MONOLITH CITADEL (voltaic_caldera) — 2-Tier Citadel + 3 Bridged Avenues + Ford Flanks
  // =========================================================================
  if (id === 'monolith_citadel') {
    ctx.theme = 'voltaic_caldera';
    ctx.siege = true;
    ctx.baseHeight = SIEGE_CITADEL_HEIGHT.stagingGround;
    ctx.preserveRoadElevation = true;

    const splitInfo = resolveSiegeSplit(reqPlayers, siegeSplit);
    const defPool: SpawnPoint[] = [
      { tx: GC, tz: GC, height: SIEGE_CITADEL_HEIGHT.innerKeep },
      { tx: GC, tz: 95, height: SIEGE_CITADEL_HEIGHT.outerBailey },
    ];
    const atkPool: SpawnPoint[] = [
      { tx: GC, tz: 17, height: SIEGE_CITADEL_HEIGHT.stagingGround },
      { tx: 24, tz: 100, height: SIEGE_CITADEL_HEIGHT.stagingGround },
      { tx: 120, tz: 100, height: SIEGE_CITADEL_HEIGHT.stagingGround },
    ];
    const { spawns, roleSpawns } = buildRoleAndActiveSpawns(defPool, atkPool, splitInfo);
    ctx.spawns = spawns;
    ctx.roleSpawns = roleSpawns;
    ctx.citadelBlueprint = buildCitadelBlueprint(GC, GC, 29);

    // Explicit starter clusters clear of Inner Keep buildings and outer spawn pads
    const clusterByRolePos = (sp: SpawnPoint, idx: number): { tx: number; tz: number } => {
      if (sp.tx === GC && sp.tz === GC) return { tx: 86, tz: 56 };
      if (sp.tx === GC && sp.tz === 95) return { tx: 57, tz: 96 };
      if (sp.tz < 40) return { tx: 88, tz: 19 };
      if (sp.tx < GC) return { tx: 16, tz: 84 };
      return idx >= 0 ? { tx: 128, tz: 84 } : { tx: 128, tz: 84 };
    };
    ctx.starterClusters = spawns.map((sp, i) => clusterByRolePos(sp, i));

    // Base outer caldera topography + mid-ring sunken acid moat (r = 33.5..39.5)
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.05, tz * 0.05, seed);
        const dCenter = Math.hypot(tx - GC, tz - GC);
        if (dCenter >= 33.5 && dCenter <= 39.5) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.84;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter > 39.5 && dCenter <= 42.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 39.5) / 3.2, 0.56, 0.94);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.28 + (n - 0.5) * 0.26 + Math.max(0, (dCenter - 58) / 22) * 0.35;
          moisture[idx] = 0.18;
        }
      }
    }

    // Shallow BIOME.FORD flank channels for skimmer raids & flanking infantry (NW 210°, NE 330°, South 105°)
    const fordAngles = [210, 330, 108];
    for (const deg of fordAngles) {
      const rad = (deg * Math.PI) / 180;
      paintFordCrossing(
        Math.round(GC + Math.cos(rad) * 32),
        Math.round(GC + Math.sin(rad) * 32),
        Math.round(GC + Math.cos(rad) * 41),
        Math.round(GC + Math.sin(rad) * 41),
        2.9,
        biomes,
        heights,
        moisture,
        walkGrid,
        buildGrid,
        -0.2,
        GS
      );
    }

    // Outer Caldera corner mesas
    for (const [cx, cz, cr] of [
      [11, 11, 5.5],
      [133, 11, 5.5],
      [11, 133, 5.5],
      [133, 133, 5.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx * 3 + cz, atkPool, GS);
    }

    // Tier 1: Outer Bailey Plateau (height = 1.92 >= 1.8)
    paintTerracedPlateau(
      GC,
      GC,
      31,
      31,
      SIEGE_CITADEL_HEIGHT.outerBailey,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 17,
      atkPool,
      { cliffThickness: 2.2, chamfer: 0.14 },
      GS
    );
    paintFlatDiskZone(GC, GC, 29.5, SIEGE_CITADEL_HEIGHT.outerBailey, biomes, heights, walkGrid, buildGrid, GS);

    // Tier 2: Inner Keep Crown (height = 2.48 >= 1.8)
    paintTerracedPlateau(
      GC,
      GC,
      12.5,
      12.5,
      SIEGE_CITADEL_HEIGHT.innerKeep,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 29,
      atkPool,
      { cliffThickness: 1.9, chamfer: 0.12 },
      GS
    );
    paintFlatDiskZone(GC, GC, 11.8, SIEGE_CITADEL_HEIGHT.innerKeep, biomes, heights, walkGrid, buildGrid, GS);

    // Ensure every Defender & Attacker base pad zone is flat & buildable even in default 4P mode
    for (const d of defPool) {
      const h = d.height ?? SIEGE_CITADEL_HEIGHT.outerBailey;
      paintFlatDiskZone(d.tx, d.tz, 8.5, h, biomes, heights, walkGrid, buildGrid, GS);
    }
    for (const a of atkPool) {
      paintFlatDiskZone(a.tx, a.tz, 9.5, SIEGE_CITADEL_HEIGHT.stagingGround, biomes, heights, walkGrid, buildGrid, GS);
    }

    // 3 Ramped/Bridged Avenues (North 270°, SW 150°, SE 30°) + Flank Ford Ramps (210°, 330°)
    const avenueAngles = [270, 150, 30];
    const explicitBridges: Array<[number, number, number, number, number]> = [];
    for (const deg of avenueAngles) {
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      // Outer avenue road from staging ring (r=56) to bridgehead (r=41)
      paintAsphaltPolyline(
        [
          [Math.round(GC + cos * 56), Math.round(GC + sin * 56)],
          [Math.round(GC + cos * 41), Math.round(GC + sin * 41)],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.stagingGround,
        GS,
        false,
        presetRoads
      );
      // Bridge span deck across the acid moat (r=41 -> r=32)
      paintAsphaltPolyline(
        [
          [Math.round(GC + cos * 42), Math.round(GC + sin * 42)],
          [Math.round(GC + cos * 31), Math.round(GC + sin * 31)],
        ],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.stagingGround,
        GS,
        false,
        presetRoads
      );
      explicitBridges.push([
        Math.round(GC + cos * 41),
        Math.round(GC + sin * 41),
        Math.round(GC + cos * 32),
        Math.round(GC + sin * 32),
        1.6,
      ]);

      // Outer Bailey ramp climbing from r=32 (0.28) up to r=24 (1.92)
      paintRampWithCenterRoad(
        Math.round(GC + cos * 32),
        Math.round(GC + sin * 32),
        Math.round(GC + cos * 24),
        Math.round(GC + sin * 24),
        2.5,
        1.2,
        SIEGE_CITADEL_HEIGHT.stagingGround,
        SIEGE_CITADEL_HEIGHT.outerBailey,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS,
        presetRoads
      );

      // Outer Bailey terrace road segment from r=24 to r=16
      paintAsphaltPolyline(
        [
          [Math.round(GC + cos * 24), Math.round(GC + sin * 24)],
          [Math.round(GC + cos * 16), Math.round(GC + sin * 16)],
        ],
        1.1,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.outerBailey,
        GS,
        false,
        presetRoads
      );

      // Inner Keep ramp climbing from r=16 (1.92) up to r=10.5 (2.48)
      paintRampWithCenterRoad(
        Math.round(GC + cos * 16),
        Math.round(GC + sin * 16),
        Math.round(GC + cos * 10.5),
        Math.round(GC + sin * 10.5),
        2.1,
        1.0,
        SIEGE_CITADEL_HEIGHT.outerBailey,
        SIEGE_CITADEL_HEIGHT.innerKeep,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS,
        presetRoads
      );
    }
    expansionHints.explicitBridges = explicitBridges;

    // Flank ramps from shallow BIOME.FORD channels onto the Outer Bailey for skimmer/flank raids
    for (const deg of [210, 330]) {
      const rad = (deg * Math.PI) / 180;
      paintSwitchbackRamp(
        [
          [Math.round(GC + Math.cos(rad) * 32.5), Math.round(GC + Math.sin(rad) * 32.5)],
          [Math.round(GC + Math.cos(rad) * 26), Math.round(GC + Math.sin(rad) * 26)],
        ],
        2.0,
        -0.1,
        SIEGE_CITADEL_HEIGHT.outerBailey,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        GS
      );
    }

    // Outer Bailey ring road (r=21) + D1 connection + Inner Keep hub
    paintRingRoad(
      GC,
      GC,
      21,
      1.0,
      24,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.outerBailey,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [GC, 93],
        [GC, 95],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.outerBailey,
      GS,
      false,
      presetRoads
    );
    paintDisk(biomes, GC, GC, 2.0, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.0, SIEGE_CITADEL_HEIGHT.innerKeep, GS);
    paintDisk(walkGrid, GC, GC, 2.0, 1, GS);

    // Outer Attacker Staging Ring Road (r=54) + 3 Edge Portal Spurs
    paintRingRoad(
      GC,
      GC,
      54,
      1.15,
      36,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.stagingGround,
      GS,
      false,
      presetRoads
    );
    paintPortalSpur(GC, 2, GC, 18, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(2, 108, 24, 100, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(141, 108, 120, 100, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(GC, 141, GC, 126, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);

    // Mid-Ring Salvage Relays (4 around the outer moat pockets) + 2 Outer Bailey flank relays
    salvageNodes.push(
      { tx: 46, tz: 38 },
      { tx: 98, tz: 38 },
      { tx: 28, tz: 72 },
      { tx: 116, tz: 72 },
      { tx: 54, tz: 112 },
      { tx: 90, tz: 112 }
    );

    // Outer Attacker Voltaic (variant 2) & Starfire (variant 3) crystal fields + Outer Bailey Voltaic
    seepNodes.push(
      { tx: 54, tz: 72, variant: 2 },
      { tx: 90, tz: 72, variant: 2 },
      { tx: 22, tz: 46, variant: 2 },
      { tx: 122, tz: 46, variant: 2 },
      { tx: 46, tz: 20, variant: 3 },
      { tx: 98, tz: 20, variant: 3 },
      { tx: 16, tz: 116, variant: 3 },
      { tx: 128, tz: 116, variant: 3 },
      { tx: 72, tz: 128, variant: 3 }
    );

    // Mid-Ring Cryo-Coolant choke traps flanking the 3 bridgehead avenues & south ford
    expansionHints.explicitCryoLeaks = [
      [66, 30],
      [34, 96],
      [110, 96],
      [80, 114],
    ];

    // Tech Landmarks: explicitly includes overwatch_spire (0) and skydrop_pad (2)
    expansionHints.explicitLandmarks = [
      [48, 28], // overwatch_spire
      [96, 28], // nano_gantry
      [72, 120], // skydrop_pad
      [18, 72], // geo_reactor
    ];

    expansionHints.explicitGarrisons = [
      [58, 52],
      [86, 52],
      [52, 86],
      [92, 86],
    ];
    expansionHints.explicitTransformers = [
      [62, 34],
      [82, 34],
      [38, 86],
      [106, 86],
    ];
    expansionHints.explicitGeoVents = [
      [38, 42],
      [106, 42],
      [72, 108],
    ];
    expansionHints.explicitStealthParks = [
      [32, 58],
      [112, 58],
      [56, 118],
      [88, 118],
    ];
    expansionHints.explicitRelics = [
      [26, 26],
      [118, 26],
      [72, 132],
    ];
    expansionHints.explicitVaults = [
      [20, 20],
      [124, 20],
      [20, 124],
      [124, 124],
    ];

    return true;
  }

  // =========================================================================
  // 2. IRON BASTION (megacity) — East-Ridge Fortress + Acid Canal + 4 Bridges + 2 Tunnels
  // =========================================================================
  if (id === 'iron_bastion') {
    ctx.theme = 'megacity';
    ctx.siege = true;
    ctx.baseHeight = SIEGE_CITADEL_HEIGHT.stagingGround;
    ctx.preserveRoadElevation = true;

    const splitInfo = resolveSiegeSplit(reqPlayers, siegeSplit);
    const defPool: SpawnPoint[] = [
      { tx: 116, tz: 72, height: SIEGE_CITADEL_HEIGHT.eastRidge },
      { tx: 116, tz: 40, height: SIEGE_CITADEL_HEIGHT.eastRidge },
    ];
    const atkPool: SpawnPoint[] = [
      { tx: 22, tz: 72, height: SIEGE_CITADEL_HEIGHT.stagingGround },
      { tx: 22, tz: 24, height: SIEGE_CITADEL_HEIGHT.stagingGround },
      { tx: 22, tz: 120, height: SIEGE_CITADEL_HEIGHT.stagingGround },
    ];
    const { spawns, roleSpawns } = buildRoleAndActiveSpawns(defPool, atkPool, splitInfo);
    ctx.spawns = spawns;
    ctx.roleSpawns = roleSpawns;
    ctx.citadelBlueprint = buildCitadelBlueprint(116, 72, 24);

    // Explicit starter clusters clear of Keep buildings and staging yards
    ctx.starterClusters = spawns.map((sp) => {
      if (sp.tx > 90 && sp.tz > 56) return { tx: 128, tz: 88 };
      if (sp.tx > 90) return { tx: 128, tz: 26 };
      if (sp.tz < 40) return { tx: 12, tz: 40 };
      if (sp.tz > 100) return { tx: 12, tz: 104 };
      return { tx: 12, tz: 60 };
    });

    // Base topography: Western Industrial Yards, Central Acid Canal (tx 62..72), East-Ridge Escarpment (tx >= 92)
    for (let i = 0; i < GS * GS; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.2;
    }
    paintRollingHills(
      heights,
      biomes,
      seed,
      { baseHeight: SIEGE_CITADEL_HEIGHT.stagingGround, amplitude: 0.14, frequency: 0.038 },
      GS
    );

    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const warp = (fbm2D(tx * 0.04, tz * 0.04, seed + 43) - 0.5) * 1.8;
        const canalMid = 67 + warp;
        const dCanal = Math.abs(tx - canalMid);

        if (dCanal < 4.8) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.86;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCanal < 7.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCanal - 4.8) / 3.0, 0.58, 0.94);
          buildGrid[idx] = 0;
        }
      }
    }

    // East-Ridge Urban Fortress plateau (tx = 93..136, tz = 16..128, height = 1.92 >= 1.8)
    paintTerracedPlateau(
      115,
      72,
      22,
      56,
      SIEGE_CITADEL_HEIGHT.eastRidge,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 61,
      atkPool,
      { cliffThickness: 2.3, chamfer: 0.08 },
      GS
    );
    for (let tz = 18; tz <= 126; tz++) {
      for (let tx = 94; tx <= 135; tx++) {
        const idx = tz * GS + tx;
        biomes[idx] = BIOME.DIRT;
        heights[idx] = SIEGE_CITADEL_HEIGHT.eastRidge;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }

    // 2 East-Bank Fortified Cliff Bastion Ridges (tx = 79..83, tz = 13..35 and tz = 109..131)
    // Both sides (tx = 75..78 and tx = 84..87) sit at low staging elevation (0.30) while the ridge crest
    // sits at 2.30, so presetRoadAdoption automatically bores 2 collapsible Tunnel Portals along tz = 24 and tz = 120!
    for (const [zMin, zMax] of [
      [13, 35],
      [109, 131],
    ]) {
      for (let tz = zMin; tz <= zMax; tz++) {
        for (let tx = 75; tx <= 87; tx++) {
          const idx = tz * GS + tx;
          if (tx >= 79 && tx <= 83) {
            biomes[idx] = BIOME.CLIFF;
            heights[idx] = 2.3;
            walkGrid[idx] = 0;
            buildGrid[idx] = 0;
          } else {
            biomes[idx] = BIOME.DIRT;
            heights[idx] = 0.3;
            walkGrid[idx] = 1;
            buildGrid[idx] = 1;
          }
        }
      }
    }

    // Ensure all Defender & Attacker base pads are flat & buildable
    for (const d of defPool) {
      paintFlatDiskZone(d.tx, d.tz, 8.5, SIEGE_CITADEL_HEIGHT.eastRidge, biomes, heights, walkGrid, buildGrid, GS);
    }
    for (const a of atkPool) {
      paintFlatDiskZone(a.tx, a.tz, 10.0, SIEGE_CITADEL_HEIGHT.stagingGround, biomes, heights, walkGrid, buildGrid, GS);
    }

    // 4 East-West Highway Avenues across the Acid Canal (tz = 24, 56, 88, 120)
    // - tz = 56 & 88: Bridge -> Ramp straight onto East-Ridge fortress
    // - tz = 24 & 120: Bridge -> Collapsible Tunnel Portal (tx = 79..83) -> Ramp onto East-Ridge fortress
    const explicitBridges: Array<[number, number, number, number, number]> = [];
    for (const bz of [24, 56, 88, 120]) {
      // Western staging yard to canal west bank
      paintAsphaltPolyline(
        [
          [22, bz],
          [58, bz],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.stagingGround,
        GS,
        false,
        presetRoads
      );
      // Destructible Bridge deck across the acid canal (tx = 58..76)
      paintAsphaltPolyline(
        [
          [58, bz],
          [76, bz],
        ],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.stagingGround,
        GS,
        false,
        presetRoads
      );
      explicitBridges.push([58, bz, 76, bz, 1.6]);

      if (bz === 24 || bz === 120) {
        // Tunnel portal highway straight through the cliff ridge (tx = 76 -> 87) at h=0.30,
        // leaving tx=79..83 CLIFF intact so crossings.ts stamps the collapsible MapTunnel!
        paintAsphaltPolyline(
          [
            [76, bz],
            [78, bz],
          ],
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
        paintAsphaltPolyline(
          [
            [84, bz],
            [87, bz],
          ],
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
        // Record continuous road through the ridge in presetRoads so presetRoadAdoption detects the cliff tunnel!
        presetRoads.push([
          [76, bz],
          [87, bz],
        ]);
        // Ramp from east tunnel exit (tx=87, h=0.30) onto East-Ridge fortress (tx=96, h=1.92)
        paintRampWithCenterRoad(
          87,
          bz,
          96,
          bz,
          2.3,
          1.15,
          0.3,
          SIEGE_CITADEL_HEIGHT.eastRidge,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          GS,
          presetRoads
        );
      } else {
        // Direct ramped avenue from canal east bank (tx=76, h=0.28) up onto East-Ridge fortress (tx=94, h=1.92)
        paintRampWithCenterRoad(
          76,
          bz,
          94,
          bz,
          2.5,
          1.2,
          SIEGE_CITADEL_HEIGHT.stagingGround,
          SIEGE_CITADEL_HEIGHT.eastRidge,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          GS,
          presetRoads
        );
      }

      // East-Ridge urban avenue continuing to eastern perimeter highway
      paintAsphaltPolyline(
        [
          [94, bz],
          [128, bz],
        ],
        1.15,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SIEGE_CITADEL_HEIGHT.eastRidge,
        GS,
        false,
        presetRoads
      );
    }
    expansionHints.explicitBridges = explicitBridges;

    // Western N-S industrial highways (tx = 22 and tx = 54) + Eastern N-S fortress highways (tx = 98 and tx = 128)
    paintAsphaltPolyline(
      [
        [22, 24],
        [22, 120],
      ],
      1.2,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.stagingGround,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [54, 24],
        [54, 120],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.stagingGround,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [98, 24],
        [98, 120],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.eastRidge,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [128, 24],
        [128, 120],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.eastRidge,
      GS,
      false,
      presetRoads
    );

    // Connect D0 (116, 72) & D1 (116, 40) to the East-Ridge urban road grid
    paintAsphaltPolyline(
      [
        [98, 72],
        [128, 72],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.eastRidge,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [116, 24],
        [116, 120],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SIEGE_CITADEL_HEIGHT.eastRidge,
      GS,
      false,
      presetRoads
    );

    // 4 Edge Portal Spurs
    paintPortalSpur(2, 72, 22, 72, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(22, 2, 22, 24, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(22, 141, 22, 120, SIEGE_CITADEL_HEIGHT.stagingGround, ctx);
    paintPortalSpur(141, 72, 128, 72, SIEGE_CITADEL_HEIGHT.eastRidge, ctx);

    // Mid-map Canal-Front & Fortress-Flank Salvage Relays
    salvageNodes.push(
      { tx: 48, tz: 40 },
      { tx: 48, tz: 104 },
      { tx: 88, tz: 40 },
      { tx: 88, tz: 104 },
      { tx: 106, tz: 110 },
      { tx: 50, tz: 72 }
    );

    // Western Staging Yard Starfire/Voltaic Fields + East-Ridge pockets
    seepNodes.push(
      { tx: 34, tz: 40, variant: 2 },
      { tx: 34, tz: 104, variant: 2 },
      { tx: 44, tz: 56, variant: 2 },
      { tx: 44, tz: 88, variant: 2 },
      { tx: 14, tz: 46, variant: 3 },
      { tx: 14, tz: 98, variant: 3 },
      { tx: 132, tz: 96, variant: 1 }
    );

    // Garrison Strongpoints packed along the East-Ridge urban bastion
    expansionHints.explicitGarrisons = [
      [100, 34],
      [100, 56],
      [100, 88],
      [100, 110],
      [108, 48],
      [108, 96],
    ];

    // Live Street Transformers along western industrial yards & eastern avenues
    expansionHints.explicitTransformers = [
      [50, 48],
      [50, 96],
      [96, 46],
      [96, 98],
      [36, 56],
      [36, 88],
    ];

    expansionHints.explicitCryoLeaks = [
      [56, 56],
      [56, 88],
      [88, 24],
      [88, 120],
    ];
    expansionHints.explicitStealthParks = [
      [42, 32],
      [42, 112],
      [106, 26],
      [106, 118],
    ];
    expansionHints.explicitGeoVents = [
      [16, 16],
      [16, 128],
      [132, 56],
    ];
    expansionHints.explicitLandmarks = [
      [40, 24], // overwatch_spire
      [40, 120], // nano_gantry
      [30, 72], // skydrop_pad
      [128, 108], // geo_reactor
    ];
    expansionHints.explicitRelics = [
      [12, 72],
      [48, 14],
      [48, 130],
    ];
    expansionHints.explicitVaults = [
      [14, 14],
      [14, 130],
      [132, 18],
      [132, 126],
    ];

    return true;
  }

  return false;
}
