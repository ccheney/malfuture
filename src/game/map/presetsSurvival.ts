/**
 * Siege Protocol: 3-Ring Concentric Survival Map Architecture & 3 Signature Presets:
 * - bastion_caldera (voltaic_caldera theme)
 * - spire_causeway (acid_marsh theme)
 * - deadlock_precinct (megacity neon-night theme)
 *
 * Pure deterministic map recipes (144x144 gen grid upsampled to 192x192).
 */

import { MAP_SIZE, TILE_SIZE, clamp, lerp } from '../../engine/math.js';
import type { GameModeId, MapMeta, SiegePortalDef } from '../types.js';
import {
  BIOME,
  SURVIVAL_MAP_SEEDS,
  fbm2D,
  paintDisk,
  type ExplicitCoordEntry,
  type LegacyMapContext,
  type SpawnPoint,
} from './constants.js';
export { SURVIVAL_MAP_SEEDS };
import { paintAsphaltPolyline, paintRingRoad } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintFordCrossing,
  paintRollingHills,
  paintSeepStream,
  paintSwitchbackRamp,
  paintTerracedPlateau,
} from './terrainSculpting.js';

/** Canonical 3-ring survival radii (in 192x192 match tiles and 144x144 gen tiles). */
export const SURVIVAL_RINGS = {
  core: { minRadius192: 28, maxRadius192: 36, genRadius: 26 },
  midRing: { minRadius192: 36, maxRadius192: 68, genInner: 27, genOuter: 51 },
  outerRim: { minRadius192: 68, maxRadius192: 94, genInner: 51, genOuter: 70 },
  coreMinHeight: 1.8,
  corePlateauHeight: 1.95,
} as const;

export const SURVIVAL_MAPS: MapMeta[] = [
  {
    id: 'bastion_caldera',
    name: 'Bastion Caldera',
    shortName: 'Bastion',
    players: 4,
    configurablePlayers: [1, 2, 3, 4],
    supportedPlayers: [1, 2, 3, 4],
    size: MAP_SIZE,
    theme: 'voltaic_caldera',
    badge: '360° Citadel',
    tag: 'Survival Citadel',
    tagline: '360° concentric central plateau fortress ringed by an acid moat and 4 highway Breach Portals',
    subtitle: '360° concentric central plateau fortress ringed by an acid moat and 4 highway Breach Portals',
    desc: 'Hold an elevated central basalt fortress above a mid-ring acid moat spanned by two destructible bridges and two shallow fords, while Starfire craters and four highway Breach Portals ring the caldera rim.',
    teamsHint: '1P Solo or 2P–4P Co-op Siege Protocol',
    suggestedAlliances: ['Co-op'],
    layout: 'survival_concentric_bastion',
    seed: SURVIVAL_MAP_SEEDS.bastion_caldera,
    modeTags: ['siege_protocol'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH', 'FORD'],
      coreHeight: 1.95,
      bridgeCount: 2,
      fordCount: 2,
      breachPortalCount: 4,
    },
    terrainFeatures: {
      survivalConcentric: true,
      elevatedCorePlateau: true,
      acidMoat: true,
      destructibleBridges: true,
      shallowFords: true,
      starfirePockets: true,
    },
    expansion: true,
    survival: true,
  },
  {
    id: 'spire_causeway',
    name: 'Spire Causeway',
    shortName: 'Causeway',
    players: 4,
    configurablePlayers: [1, 2, 3, 4],
    supportedPlayers: [1, 2, 3, 4],
    size: MAP_SIZE,
    theme: 'acid_marsh',
    badge: '3-Bridge Bay',
    tag: 'Survival Causeway',
    tagline:
      'Asymmetric southern megacity peninsula defended across 3 bridges + central viaduct from northern Breach Portals',
    subtitle:
      'Asymmetric southern megacity peninsula defended across 3 bridges + central viaduct from northern Breach Portals',
    desc: 'Anchor your Citadel atop a cliff-backed southern megacity peninsula overlooking a luminous acid bay. Sabotage or hold three parallel destructible highway bridges and the central viaduct against waves pouring through northern Breach Portals.',
    teamsHint: '1P Solo or 2P–4P Co-op Siege Protocol',
    suggestedAlliances: ['Co-op'],
    layout: 'survival_asymmetric_causeway',
    seed: SURVIVAL_MAP_SEEDS.spire_causeway,
    modeTags: ['siege_protocol'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH', 'FORD'],
      coreHeight: 1.95,
      bridgeCount: 3,
      viaductCount: 1,
      fordCount: 2,
      breachPortalCount: 4,
    },
    terrainFeatures: {
      survivalAsymmetric: true,
      elevatedCorePlateau: true,
      acidBay: true,
      destructibleBridges: true,
      centralViaduct: true,
      shallowFords: true,
    },
    expansion: true,
    survival: true,
  },
  {
    id: 'deadlock_precinct',
    name: 'Deadlock Precinct',
    shortName: 'Deadlock',
    players: 4,
    configurablePlayers: [1, 2, 3, 4],
    supportedPlayers: [1, 2, 3, 4],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: 'Neon Maglev Loop',
    tag: 'Survival Precinct',
    tagline: 'Central civic plaza ringed by 4 cyberpunk quadrants, Garrison Strongpoints, Holo-Arches & a Maglev Loop',
    subtitle: 'Central civic plaza ringed by 4 cyberpunk quadrants, Garrison Strongpoints, Holo-Arches & a Maglev Loop',
    desc: 'Fortify the elevated central civic plaza under permanent neon rain as waves breach through four outer cyberpunk quadrants packed with Garrison Strongpoints, Collapsible Holo-Arches, Street Transformers, Stealth Bio-Parks, and a circling Maglev Freight Loop.',
    teamsHint: '1P Solo or 2P–4P Co-op Siege Protocol',
    suggestedAlliances: ['Co-op'],
    layout: 'survival_neon_precinct',
    seed: SURVIVAL_MAP_SEEDS.deadlock_precinct,
    modeTags: ['siege_protocol'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH', 'FORD'],
      coreHeight: 1.95,
      maglevLoop: true,
      waystationCount: 4,
      breachPortalCount: 4,
    },
    terrainFeatures: {
      survivalConcentric: true,
      elevatedCorePlateau: true,
      forceNight: true,
      neonRain: true,
      maglevLoop: true,
      garrisonPrecincts: true,
      stealthParks: true,
      streetTransformers: true,
      collapsibleChokes: true,
    },
    expansion: true,
    survival: true,
  },
];

export const SURVIVAL_MAP_CATALOG = SURVIVAL_MAPS;
export const SURVIVAL_MAP_BY_ID: Record<string, MapMeta> = Object.fromEntries(SURVIVAL_MAPS.map((m) => [m.id, m]));

function clampPlayerCount(reqPlayers: number | null): 1 | 2 | 3 | 4 {
  const n = Math.floor(Number(reqPlayers) || 4);
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 4;
}

/** Compute 1P–4P co-op spawns inside a concentric Core Zone plateau (gen-grid coords). */
export function computeSurvivalCoreSpawns(reqPlayers: number | null, cx: number, cz: number): SpawnPoint[] {
  const count = clampPlayerCount(reqPlayers);
  if (count === 1) {
    return [{ tx: cx, tz: cz + 2 }];
  }
  if (count === 2) {
    return [
      { tx: cx - 11, tz: cz },
      { tx: cx + 11, tz: cz },
    ];
  }
  if (count === 3) {
    return [
      { tx: cx, tz: cz - 12 },
      { tx: cx - 11, tz: cz + 8 },
      { tx: cx + 11, tz: cz + 8 },
    ];
  }
  return [
    { tx: cx - 8, tz: cz - 8 },
    { tx: cx + 8, tz: cz - 8 },
    { tx: cx - 8, tz: cz + 8 },
    { tx: cx + 8, tz: cz + 8 },
  ];
}

/**
 * Paint a smooth driveable ramp apron (`BIOME.RAMP` shoulders + continuous `BIOME.ASPHALT` centerline)
 * climbing from `hOuter` to `hCore` so `orphanAsphaltFragments` stays 0 and vehicles drive smoothly.
 */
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
  // Keep ramp shoulder tiles marked as RAMP even when asphalt centerline didn't cover them,
  // and ensure all tiles along the approach are walkable.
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

/**
 * Stamp the elevated Core Citadel plateau (`height >= 1.8`, flat `buildGrid = 1`) and carve
 * ramped natural chokes (6–10 tiles wide in 192x192) into the escarpment rim.
 */
function paintSurvivalCorePlateau(
  ctx: LegacyMapContext,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  plateauHeight: number,
  approachSegments: ReadonlyArray<{ ax: number; az: number; bx: number; bz: number; hOuter: number }>
): void {
  const { biomes, heights, walkGrid, buildGrid, spawns, seed, GS, presetRoads } = ctx;
  paintTerracedPlateau(
    cx,
    cz,
    rx,
    rz,
    plateauHeight,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    seed + 17,
    spawns,
    { cliffThickness: 2.3, chamfer: 0.14 },
    GS
  );

  // Ensure the entire Core interior is flat, walkable, and buildable
  for (let tz = Math.max(4, Math.floor(cz - rz)); tz <= Math.min(GS - 5, Math.ceil(cz + rz)); tz++) {
    for (let tx = Math.max(4, Math.floor(cx - rx)); tx <= Math.min(GS - 5, Math.ceil(cx + rx)); tx++) {
      const nx = Math.abs(tx - cx) / Math.max(1, rx);
      const nz = Math.abs(tz - cz) / Math.max(1, rz);
      if (Math.pow(Math.pow(nx, 2.6) + Math.pow(nz, 2.6), 1 / 2.6) <= 0.96) {
        const idx = tz * GS + tx;
        biomes[idx] = BIOME.DIRT;
        heights[idx] = plateauHeight;
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
      }
    }
  }

  for (const seg of approachSegments) {
    paintRampWithCenterRoad(
      seg.ax,
      seg.az,
      seg.bx,
      seg.bz,
      2.6,
      1.15,
      seg.hOuter,
      plateauHeight,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );
  }
}

/** Construct canonical Breach Portal definitions from gen-grid portal specs. */
function buildSurvivalBreachPortals(
  specs: ReadonlyArray<{ id: string; name: string; tx: number; tz: number; sector: string; laneTag: string }>,
  genSize: number
): SiegePortalDef[] {
  const scale = MAP_SIZE / genSize;
  return specs.map((p) => {
    const tx = clamp(Math.round(p.tx * scale), 1, MAP_SIZE - 2);
    const tz = clamp(Math.round(p.tz * scale), 1, MAP_SIZE - 2);
    return {
      id: p.id,
      name: p.name,
      tx,
      tz,
      x: (tx + 0.5) * TILE_SIZE,
      z: (tz + 0.5) * TILE_SIZE,
      sector: p.sector,
      laneTag: p.laneTag,
    };
  });
}

function paintPortalApproachSpur(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  h: number,
  ctx: LegacyMapContext
): void {
  paintAsphaltPolyline(
    [
      [ax, az],
      [bx, bz],
    ],
    1.15,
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

/**
 * Connect Core spawns to the Core ring/axis roads so every spawn pad has clean asphalt links.
 */
function connectCoreSpawnsToCenterRoads(
  spawns: readonly SpawnPoint[],
  cx: number,
  cz: number,
  plateauHeight: number,
  ctx: LegacyMapContext
): void {
  if (spawns.length === 1) {
    paintAsphaltPolyline(
      [
        [spawns[0].tx, spawns[0].tz],
        [cx, cz],
      ],
      1.05,
      ctx.biomes,
      ctx.heights,
      ctx.walkGrid,
      ctx.buildGrid,
      plateauHeight,
      ctx.GS,
      false,
      ctx.presetRoads
    );
    return;
  }
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    paintAsphaltPolyline(
      [
        [s.tx, s.tz],
        [cx, cz],
      ],
      1.05,
      ctx.biomes,
      ctx.heights,
      ctx.walkGrid,
      ctx.buildGrid,
      plateauHeight,
      ctx.GS,
      false,
      ctx.presetRoads
    );
  }
}

export function applySurvivalRecipe(ctx: LegacyMapContext): boolean {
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

  // =========================================================================
  // 1. BASTION CALDERA (voltaic_caldera) — 360° Concentric Plateau + Acid Moat
  // =========================================================================
  if (id === 'bastion_caldera') {
    ctx.theme = 'voltaic_caldera';
    ctx.survival = true;
    ctx.baseHeight = SURVIVAL_RINGS.corePlateauHeight;
    ctx.preserveRoadElevation = true;
    const pCount = clampPlayerCount(reqPlayers);
    const spawns = computeSurvivalCoreSpawns(pCount, GC, GC);
    ctx.spawns = spawns;

    // Bounded Core starter Viridian clusters inside Core plateau, outside spawn pads & roads
    ctx.starterClusters =
      pCount === 1
        ? [
            { tx: 58, tz: 60 },
            { tx: 86, tz: 84 },
          ]
        : pCount === 2
          ? [
              { tx: 59, tz: 58 },
              { tx: 85, tz: 86 },
            ]
          : pCount === 3
            ? [
                { tx: 57, tz: 62 },
                { tx: 87, tz: 62 },
                { tx: 86, tz: 86 },
              ]
            : [
                { tx: 54, tz: 63 },
                { tx: 90, tz: 63 },
                { tx: 54, tz: 81 },
                { tx: 90, tz: 81 },
              ];

    // Base outer volcanic basin topography
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.05, tz * 0.05, seed);
        const dCenter = Math.hypot(tx - GC, tz - GC);
        if (dCenter >= 29 && dCenter <= 36.5) {
          // Mid-ring acid moat (broken at N/S bridges & E/W fords)
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.82;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (dCenter > 36.5 && dCenter <= 40.5) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = clamp(1.0 - (dCenter - 36.5) / 4.2, 0.56, 0.94);
          buildGrid[idx] = 0;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.25 + (n - 0.5) * 0.28 + Math.max(0, (dCenter - 52) / 22) * 0.45;
          moisture[idx] = 0.18;
        }
      }
    }

    // Shallow BIOME.FORD flank crossings across West & East moat sectors
    paintFordCrossing(34, GC, 45, GC, 3.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(99, GC, 110, GC, 3.2, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Outer caldera corner mesas framing the Outer Rim Starfire craters
    for (const [cx, cz, cr] of [
      [12, 12, 6.0],
      [132, 12, 6.0],
      [12, 132, 6.0],
      [132, 132, 6.0],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.3, biomes, heights, walkGrid, buildGrid, seed + cx * 3 + cz, spawns, GS);
    }

    // Mid-Ring cliff sector dividers separating the 4 honeycomb expansion pockets
    for (const [cx, cz, cr] of [
      [42, 42, 3.8],
      [102, 42, 3.8],
      [42, 102, 3.8],
      [102, 102, 3.8],
    ]) {
      paintCliffMesa(cx, cz, cr, 1.9, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS, true);
    }

    // Core elevated plateau (r=25 in 144 -> 33.3 in 192) + 4 ramped chokes (N, S, E, W)
    paintSurvivalCorePlateau(ctx, GC, GC, 25, 25, SURVIVAL_RINGS.corePlateauHeight, [
      { ax: GC, az: 43, bx: GC, bz: 52, hOuter: 0.28 },
      { ax: GC, az: 101, bx: GC, bz: 92, hOuter: 0.28 },
      { ax: 43, az: GC, bx: 52, bz: GC, hOuter: 0.28 },
      { ax: 101, az: GC, bx: 92, bz: GC, hOuter: 0.28 },
    ]);

    // Core inner circular boulevard + spawn connections
    paintRingRoad(
      GC,
      GC,
      17,
      1.0,
      24,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SURVIVAL_RINGS.corePlateauHeight,
      GS,
      false,
      presetRoads
    );
    connectCoreSpawnsToCenterRoads(spawns, GC, GC, SURVIVAL_RINGS.corePlateauHeight, ctx);
    paintDisk(biomes, GC, GC, 2.2, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.2, SURVIVAL_RINGS.corePlateauHeight, GS);
    paintDisk(walkGrid, GC, GC, 2.2, 1, GS);

    // Mid-Ring outer collector ring road (r=47) + N/S bridges over the acid moat
    paintRingRoad(GC, GC, 47, 1.1, 32, biomes, heights, walkGrid, buildGrid, 0.28, GS, false, presetRoads);
    paintAsphaltPolyline(
      [
        [GC, 25],
        [GC, 44],
      ],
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
    paintAsphaltPolyline(
      [
        [GC, 100],
        [GC, 119],
      ],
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

    // West & East land highways from ramp bases to the inner moat bank & from outer ring to Breach Portals
    paintAsphaltPolyline(
      [
        [42, GC],
        [45, GC],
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
        [99, GC],
        [102, GC],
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

    // 4 Highway Breach Portals (N, S, W, E)
    paintPortalApproachSpur(GC, 2, GC, 25, 0.3, ctx);
    paintPortalApproachSpur(GC, 141, GC, 119, 0.3, ctx);
    paintPortalApproachSpur(2, GC, 25, GC, 0.3, ctx);
    paintPortalApproachSpur(141, GC, 119, GC, 0.3, ctx);

    // 2 Destructible Bridges over the North & South acid moat
    expansionHints.explicitBridges = [
      [GC, 28, GC, 38, 1.6],
      [GC, 106, GC, 116, 1.6],
    ];

    // Resource Gradient: T2 Voltaic in 4 Mid-Ring honeycomb sectors + T3 Starfire craters in Outer Rim
    seepNodes.push(
      // Mid-Ring T2 Voltaic (variant: 2)
      { tx: 46, tz: 54, variant: 2 },
      { tx: 98, tz: 54, variant: 2 },
      { tx: 46, tz: 90, variant: 2 },
      { tx: 98, tz: 90, variant: 2 },
      // Outer Rim T3 Starfire craters (variant: 3)
      { tx: 22, tz: 24, variant: 3 },
      { tx: 122, tz: 24, variant: 3 },
      { tx: 22, tz: 120, variant: 3 },
      { tx: 122, tz: 120, variant: 3 }
    );

    // 2 Core starter Scrap Yards (bounded) + 4 Mid-Ring Salvage Relays (honeycomb sectors)
    salvageNodes.push(
      { tx: GC, tz: 50 },
      { tx: GC, tz: 94 },
      { tx: 54, tz: 44 },
      { tx: 90, tz: 44 },
      { tx: 54, tz: 100 },
      { tx: 90, tz: 100 }
    );

    expansionHints.explicitGeoVents = [
      [50, 50],
      [94, 50],
      [50, 94],
    ];
    expansionHints.explicitCryoLeaks = [
      [66, 46],
      [78, 98],
      [46, 66],
      [98, 78],
    ];
    expansionHints.explicitTransformers = [
      [64, 30],
      [80, 114],
      [30, 64],
      [114, 80],
    ];
    expansionHints.explicitGarrisons = [
      [58, 46],
      [86, 46],
      [58, 98],
      [86, 98],
    ];
    expansionHints.explicitRelics = [
      [26, 46],
      [118, 98],
      [46, 118],
    ];
    expansionHints.explicitVaults = [
      [28, 28],
      [116, 28],
      [28, 116],
      [116, 116],
    ];

    ctx.breachPortals = buildSurvivalBreachPortals(
      [
        { id: 'portal_north', name: 'Caldera North Breach', tx: GC, tz: 4, sector: 'N', laneTag: 'north_highway' },
        { id: 'portal_south', name: 'Caldera South Breach', tx: GC, tz: GS - 5, sector: 'S', laneTag: 'south_highway' },
        { id: 'portal_west', name: 'Caldera West Breach', tx: 4, tz: GC, sector: 'W', laneTag: 'west_ford_lane' },
        { id: 'portal_east', name: 'Caldera East Breach', tx: GS - 5, tz: GC, sector: 'E', laneTag: 'east_ford_lane' },
      ],
      GS
    );
    return true;
  }

  // =========================================================================
  // 2. SPIRE CAUSEWAY (acid_marsh) — Southern Peninsula + 3 Bridges + Viaduct
  // =========================================================================
  if (id === 'spire_causeway') {
    ctx.theme = 'acid_marsh';
    ctx.survival = true;
    ctx.baseHeight = SURVIVAL_RINGS.corePlateauHeight;
    ctx.preserveRoadElevation = true;
    const pCount = clampPlayerCount(reqPlayers);
    const coreCx = GC;
    const coreCz = 115;

    let spawns: SpawnPoint[];
    if (pCount === 1) {
      spawns = [{ tx: coreCx, tz: coreCz }];
    } else if (pCount === 2) {
      spawns = [
        { tx: 60, tz: coreCz },
        { tx: 84, tz: coreCz },
      ];
    } else if (pCount === 3) {
      spawns = [
        { tx: 55, tz: 111 },
        { tx: 89, tz: 111 },
        { tx: coreCx, tz: 125 },
      ];
    } else {
      spawns = [
        { tx: 56, tz: 107 },
        { tx: 88, tz: 107 },
        { tx: 56, tz: 124 },
        { tx: 88, tz: 124 },
      ];
    }
    ctx.spawns = spawns;

    // Bounded Core starter Viridian pockets on the southern peninsula flanks (outside 1P–4P pads)
    ctx.starterClusters = [
      { tx: 46, tz: 118 },
      { tx: 98, tz: 118 },
    ];

    // Base topography: northern staging highlands, wide central acid bay, southern peninsula & flanking marshes
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.052, tz * 0.052, seed);
        const bayWarp = (fbm2D(tx * 0.04, tz * 0.04, seed + 59) - 0.5) * 4.5;
        const inBayZ = tz >= 56 + bayWarp && tz <= 77 + bayWarp;
        const inBayX = tx >= 18 && tx <= 126;

        if (inBayX && inBayZ) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.84;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if (inBayX && tz >= 51 + bayWarp && tz <= 82 + bayWarp) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = 0.85;
          buildGrid[idx] = 0;
        } else if (tz >= 84 && tz <= 92 && tx >= 58 && tx <= 86) {
          // Low dry depression immediately north of the central Core escarpment so the central highway forms a Viaduct
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.1;
          moisture[idx] = 0.28;
        } else if (tz >= 78 && tz < 84 && tx >= 62 && tx <= 82) {
          // Elevated central viaduct abutment headland south of the acid bay
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.85;
          moisture[idx] = 0.25;
        } else if (tz <= 54) {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.55 + (n - 0.5) * 0.26;
          moisture[idx] = 0.26;
        } else {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.28 + (n - 0.5) * 0.24;
          moisture[idx] = 0.34;
        }
      }
    }

    // Back the southern peninsula with dramatic coastal cliff walls along the southern edge
    for (const [cx, cz, cr] of [
      [34, 137, 6.5],
      [56, 139, 5.5],
      [72, 139, 5.5],
      [88, 139, 5.5],
      [110, 137, 6.5],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.5, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Shallow BIOME.FORD flank crossings skirting the west & east ends of the acid bay
    paintFordCrossing(14, 54, 14, 80, 3.0, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(130, 54, 130, 80, 3.0, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // Core elevated southern megacity peninsula plateau + 3 ramped northern approaches
    paintSurvivalCorePlateau(ctx, coreCx, coreCz, 29, 19, SURVIVAL_RINGS.corePlateauHeight, [
      { ax: 44, az: 90, bx: 48, bz: 100, hOuter: 0.32 },
      { ax: 100, az: 90, bx: 96, bz: 100, hOuter: 0.32 },
    ]);

    // Central Viaduct deck spanning the low ground from the raised central abutment (z=81, h=0.85) onto the Core plateau (z=97, h=1.95)
    paintAsphaltPolyline(
      [
        [GC, 78],
        [GC, 99],
      ],
      1.35,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      (t) => (t < 0.2 ? 0.85 : t > 0.8 ? SURVIVAL_RINGS.corePlateauHeight : 0.12),
      GS,
      false,
      presetRoads
    );

    // Southern peninsula collector highway + spawn links
    paintAsphaltPolyline(
      [
        [48, 100],
        [GC, 99],
        [96, 100],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SURVIVAL_RINGS.corePlateauHeight,
      GS,
      false,
      presetRoads
    );
    for (const s of spawns) {
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [s.tx, 100],
        ],
        1.05,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        SURVIVAL_RINGS.corePlateauHeight,
        GS,
        false,
        presetRoads
      );
    }

    // 3 Parallel Destructible Highway Bridges spanning the Acid Bay (West tx=40, Center tx=72, East tx=104)
    paintAsphaltPolyline(
      [
        [40, 48],
        [40, 85],
        [44, 90],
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
    paintAsphaltPolyline(
      [
        [GC, 48],
        [GC, 78],
      ],
      1.3,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.85,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [104, 48],
        [104, 85],
        [100, 90],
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

    // Northern Shore Staging Boulevard + Mid-Ring lateral loops (ensures settlement loop & bridge connectivity)
    paintAsphaltPolyline(
      [
        [20, 48],
        [40, 48],
        [GC, 48],
        [104, 48],
        [124, 48],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.52,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [22, 24],
        [54, 24],
        [90, 24],
        [122, 24],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.55,
      GS,
      false,
      presetRoads
    );
    // Flanking west/east shore loops tying north and south shores together even if bridges are demolished
    paintAsphaltPolyline(
      [
        [20, 48],
        [20, 108],
        [48, 108],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.34,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [124, 48],
        [124, 108],
        [96, 108],
      ],
      1.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.34,
      GS,
      false,
      presetRoads
    );

    // 4 Northern Breach Portals feeding down into the northern highway grid
    paintPortalApproachSpur(22, 2, 22, 48, 0.55, ctx);
    paintPortalApproachSpur(54, 2, 54, 24, 0.55, ctx);
    paintPortalApproachSpur(54, 24, 40, 48, 0.55, ctx);
    paintPortalApproachSpur(90, 2, 90, 24, 0.55, ctx);
    paintPortalApproachSpur(90, 24, 104, 48, 0.55, ctx);
    paintPortalApproachSpur(122, 2, 122, 48, 0.55, ctx);

    expansionHints.explicitBridges = [
      [40, 54, 40, 80, 1.6],
      [GC, 54, GC, 77, 1.7],
      [104, 54, 104, 80, 1.6],
    ];

    // Resource Gradient: T2 Voltaic on Mid-Ring causeway islands/shores + T3 Starfire along Northern Rim
    seepNodes.push(
      { tx: 26, tz: 88, variant: 2 },
      { tx: 118, tz: 88, variant: 2 },
      { tx: 54, tz: 40, variant: 2 },
      { tx: 90, tz: 40, variant: 2 },
      { tx: 34, tz: 14, variant: 3 },
      { tx: 72, tz: 14, variant: 3 },
      { tx: 110, tz: 14, variant: 3 }
    );

    // 2 Core starter Scrap Yards on peninsula + 4 Mid-Ring expansion Salvage Relays
    salvageNodes.push(
      { tx: 49, tz: 127 },
      { tx: 95, tz: 127 },
      { tx: 30, tz: 44 },
      { tx: 114, tz: 44 },
      { tx: 56, tz: 86 },
      { tx: 88, tz: 86 }
    );

    expansionHints.explicitGeoVents = [
      [34, 88],
      [110, 88],
      [GC, 36],
    ];
    expansionHints.explicitCryoLeaks = [
      [40, 86],
      [GC, 82],
      [104, 86],
    ];
    expansionHints.explicitTransformers = [
      [44, 52],
      [100, 52],
      [46, 94],
      [98, 94],
    ];
    expansionHints.explicitGarrisons = [
      [38, 92],
      [106, 92],
      [62, 42],
      [82, 42],
    ];
    expansionHints.explicitRelics = [
      [20, 20],
      [GC, 18],
      [124, 20],
    ];
    expansionHints.explicitVaults = [
      [16, 36],
      [128, 36],
      [38, 18],
      [106, 18],
    ];

    ctx.breachPortals = buildSurvivalBreachPortals(
      [
        { id: 'portal_nw', name: 'Causeway NW Breach', tx: 22, tz: 4, sector: 'NW', laneTag: 'west_causeway' },
        { id: 'portal_ncw', name: 'Causeway North-West Breach', tx: 54, tz: 4, sector: 'N', laneTag: 'center_viaduct' },
        { id: 'portal_nce', name: 'Causeway North-East Breach', tx: 90, tz: 4, sector: 'N', laneTag: 'center_viaduct' },
        { id: 'portal_ne', name: 'Causeway NE Breach', tx: 122, tz: 4, sector: 'NE', laneTag: 'east_causeway' },
      ],
      GS
    );
    return true;
  }

  // =========================================================================
  // 3. DEADLOCK PRECINCT (megacity neon-night) — Civic Plaza + 4 Quadrants + Maglev Loop
  // =========================================================================
  if (id === 'deadlock_precinct') {
    ctx.theme = 'megacity';
    ctx.survival = true;
    ctx.baseHeight = SURVIVAL_RINGS.corePlateauHeight;
    ctx.preserveRoadElevation = true;
    const pCount = clampPlayerCount(reqPlayers);
    const spawns = computeSurvivalCoreSpawns(pCount, GC, GC);
    ctx.spawns = spawns;

    ctx.starterClusters =
      pCount === 1
        ? [
            { tx: 58, tz: 60 },
            { tx: 86, tz: 84 },
          ]
        : pCount === 2
          ? [
              { tx: 59, tz: 58 },
              { tx: 85, tz: 86 },
            ]
          : pCount === 3
            ? [
                { tx: 57, tz: 62 },
                { tx: 87, tz: 62 },
                { tx: 86, tz: 86 },
              ]
            : [
                { tx: 54, tz: 63 },
                { tx: 90, tz: 63 },
                { tx: 54, tz: 81 },
                { tx: 90, tz: 81 },
              ];

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.18;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.22, amplitude: 0.18, frequency: 0.036 }, GS);

    // Quadrant acid drainage canals in outer corners with shallow BIOME.FORD maintenance crossings
    for (const [ax, az, bx, bz] of [
      [20, 34, 34, 20],
      [124, 34, 110, 20],
      [20, 110, 34, 124],
      [124, 110, 110, 124],
    ]) {
      paintSeepStream(
        [
          [ax, az],
          [bx, bz],
        ],
        2.2,
        4.2,
        biomes,
        heights,
        moisture,
        walkGrid,
        buildGrid,
        seed + ax + az,
        GS
      );
      paintFordCrossing(
        Math.round((ax + bx) * 0.5) - 2,
        Math.round((az + bz) * 0.5) - 2,
        Math.round((ax + bx) * 0.5) + 2,
        Math.round((az + bz) * 0.5) + 2,
        2.2,
        biomes,
        heights,
        moisture,
        walkGrid,
        buildGrid,
        -0.18,
        GS
      );
    }

    // Elevated central Civic Plaza Core (height = 1.95) + 4 wide ramped avenue chokes
    paintSurvivalCorePlateau(ctx, GC, GC, 25, 25, SURVIVAL_RINGS.corePlateauHeight, [
      { ax: GC, az: 43, bx: GC, bz: 52, hOuter: 0.24 },
      { ax: GC, az: 101, bx: GC, bz: 92, hOuter: 0.24 },
      { ax: 43, az: GC, bx: 52, bz: GC, hOuter: 0.24 },
      { ax: 101, az: GC, bx: 92, bz: GC, hOuter: 0.24 },
    ]);

    paintRingRoad(
      GC,
      GC,
      17,
      1.0,
      24,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      SURVIVAL_RINGS.corePlateauHeight,
      GS,
      false,
      presetRoads
    );
    connectCoreSpawnsToCenterRoads(spawns, GC, GC, SURVIVAL_RINGS.corePlateauHeight, ctx);
    paintDisk(biomes, GC, GC, 2.2, BIOME.ASPHALT, GS);
    paintDisk(heights, GC, GC, 2.2, SURVIVAL_RINGS.corePlateauHeight, GS);
    paintDisk(walkGrid, GC, GC, 2.2, 1, GS);

    // Mid-Ring cyberpunk precinct avenue loop (r=38) + Outer Rim transit loop (r=56)
    paintRingRoad(GC, GC, 38, 1.1, 28, biomes, heights, walkGrid, buildGrid, 0.24, GS, false, presetRoads);
    paintRingRoad(GC, GC, 56, 1.1, 32, biomes, heights, walkGrid, buildGrid, 0.24, GS, false, presetRoads);

    // 4 Cardinal Cyberpunk Boulevards from Core ramps out to the 4 Breach Portals
    paintPortalApproachSpur(GC, 2, GC, 43, 0.24, ctx);
    paintPortalApproachSpur(GC, 141, GC, 101, 0.24, ctx);
    paintPortalApproachSpur(2, GC, 43, GC, 0.24, ctx);
    paintPortalApproachSpur(141, GC, 101, GC, 0.24, ctx);

    // Circling Maglev Freight Loop & 4 Waystations around the Mid-Ring quadrants
    const maglevPts: ExplicitCoordEntry[] = [
      [GC, 34],
      [98, 44],
      [110, GC],
      [98, 100],
      [GC, 110],
      [46, 100],
      [34, GC],
      [46, 44],
    ];
    expansionHints.explicitMaglev = maglevPts;
    expansionHints.explicitWaystations = [
      [46, 44, 7],
      [98, 44, 1],
      [98, 100, 3],
      [46, 100, 5],
    ];

    // Resource Gradient: T2 Voltaic in quadrant hubs + T3 Starfire in outer rim corners
    seepNodes.push(
      { tx: 46, tz: 54, variant: 2 },
      { tx: 98, tz: 54, variant: 2 },
      { tx: 46, tz: 90, variant: 2 },
      { tx: 98, tz: 90, variant: 2 },
      { tx: 18, tz: 42, variant: 3 },
      { tx: 126, tz: 42, variant: 3 },
      { tx: 18, tz: 102, variant: 3 },
      { tx: 126, tz: 102, variant: 3 }
    );

    // 2 Core starter Scrap Yards + 4 Mid-Ring Salvage Relays
    salvageNodes.push(
      { tx: GC, tz: 50 },
      { tx: GC, tz: 94 },
      { tx: 54, tz: 36 },
      { tx: 90, tz: 36 },
      { tx: 54, tz: 108 },
      { tx: 90, tz: 108 }
    );

    // 4 Cyberpunk Quadrant Garrison Strongpoints + 2 inner precinct bunkers
    expansionHints.explicitGarrisons = [
      [42, 42],
      [102, 42],
      [42, 102],
      [102, 102],
      [58, 36],
      [86, 108],
    ];

    // Stealth Bio-Parks in the 4 quadrants
    expansionHints.explicitStealthParks = [
      [38, 54],
      [106, 54],
      [38, 90],
      [106, 90],
    ];

    // Live Street Transformers along the cyberpunk avenues
    expansionHints.explicitTransformers = [
      [64, 42],
      [80, 102],
      [42, 64],
      [102, 80],
      [50, 50],
      [94, 94],
    ];

    expansionHints.explicitGeoVents = [
      [32, 32],
      [112, 32],
      [32, 112],
    ];

    expansionHints.explicitCryoLeaks = [
      [64, 46],
      [80, 98],
      [46, 64],
      [98, 80],
    ];

    expansionHints.explicitRelics = [
      [16, 62],
      [128, 82],
      [62, 128],
    ];

    expansionHints.explicitVaults = [
      [22, 22],
      [122, 22],
      [22, 122],
      [122, 122],
    ];

    ctx.breachPortals = buildSurvivalBreachPortals(
      [
        { id: 'portal_north', name: 'Precinct North Breach', tx: GC, tz: 4, sector: 'N', laneTag: 'north_boulevard' },
        {
          id: 'portal_south',
          name: 'Precinct South Breach',
          tx: GC,
          tz: GS - 5,
          sector: 'S',
          laneTag: 'south_boulevard',
        },
        { id: 'portal_west', name: 'Precinct West Breach', tx: 4, tz: GC, sector: 'W', laneTag: 'west_boulevard' },
        { id: 'portal_east', name: 'Precinct East Breach', tx: GS - 5, tz: GC, sector: 'E', laneTag: 'east_boulevard' },
      ],
      GS
    );
    return true;
  }

  return false;
}
