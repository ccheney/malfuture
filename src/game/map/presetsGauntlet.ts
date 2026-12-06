/**
 * Tactical Gauntlet: 3 Curated No-Base Commando RTT Puzzle Operations (192x192):
 * 1. gauntlet_blackout  (megacity neon-night): Stealth Bio-Park infiltration -> Live Street
 *    Transformers -> power substations blacking out Prism Obelisks & Aegis Domes -> Sapper-hacked
 *    canal Holo-Bridge -> Megaplex Command Citadel decapitation.
 * 2. gauntlet_cryo_pass (wasteland badlands): Highland canyon ridges & Cover Fields -> Garrison
 *    Strongpoints -> Cryo-Coolant Leak armor traps (-40% speed) -> mid-canyon nano_gantry +
 *    skydrop_pad -> guarding Leviathan & Canyon Citadel.
 * 3. gauntlet_causeway  (acid_marsh coastal): Amphibious island-hopping -> skimmer relay flanks,
 *    Sapper-repaired blown Holo-Bridges, Sleeper Ambush Pods, mid-sea Vault caches (nano_kit,
 *    combat_chip, droid_squad), and fortified Catalyst Cannon array demolition.
 *
 * Pure deterministic map recipes (144x144 gen grid upsampled to 192x192 + post-stage gauntletScript).
 */

import { MAP_SIZE, TILE_SIZE, clamp, lerp } from '../../engine/math.js';
import type {
  GameModeId,
  GauntletCacheSpawnDef,
  GauntletCheckpoint,
  GauntletEnemyPlacementDef,
  GauntletObjective,
  GauntletPatrolRouteDef,
  GauntletScript,
  GauntletSectorDef,
  MapMeta,
} from '../types.js';
import {
  BIOME,
  GAUNTLET_MAP_SEEDS,
  LEGACY_GEN_SIZE,
  fbm2D,
  type GameMapLike,
  type LegacyMapContext,
  type MapProp,
  type SpawnPoint,
} from './constants.js';
export { GAUNTLET_MAP_SEEDS };
import { isBlockingAuditPropType } from './mapAudit.js';
import { blockingFootprintTiles } from './propPlacement.js';
import { paintAsphaltPolyline } from './roadsAndUrban.js';
import {
  paintCliffMesa,
  paintFordCrossing,
  paintRollingHills,
  paintSwitchbackRamp,
  paintTerracedPlateau,
} from './terrainSculpting.js';

export const GAUNTLET_MAPS: MapMeta[] = [
  {
    id: 'gauntlet_blackout',
    name: 'Operation Blackout',
    shortName: 'Blackout',
    players: 2,
    configurablePlayers: [1, 2],
    supportedPlayers: [1, 2],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: 'Stealth & Grid',
    tag: 'Gauntlet Operation',
    tagline:
      'Infiltrate neon-rain Bio-Parks, overload Street Transformers, black out inner Obelisk grids, and hack the canal bridge to decapitate the Megaplex Citadel',
    subtitle:
      'Infiltrate neon-rain Bio-Parks, overload Street Transformers, black out inner Obelisk grids, and hack the canal bridge to decapitate the Megaplex Citadel',
    desc: 'Zero-base commando infiltration under permanent neon rain. Slip through Stealth Bio-Parks, detonate Live Street Transformers to stun outer Flak Bunkers, destroy or Sapper-capture power substations to black out inner Prism Obelisks and Aegis Domes, Sapper-hack the blown canal Holo-Bridge, and decapitate the elevated Megaplex Command Citadel.',
    teamsHint: '1P Solo or 2P Co-op Tactical Gauntlet',
    suggestedAlliances: ['Co-op'],
    layout: 'gauntlet_blackout_megacity',
    seed: GAUNTLET_MAP_SEEDS.gauntlet_blackout,
    modeTags: ['tactical_gauntlet'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'SEEP', 'MARSH'],
      sectors: 4,
      checkpoints: 3,
      bridgeCount: 2,
      blownBridgeCount: 1,
      powerBlackoutPuzzle: true,
    },
    terrainFeatures: {
      tacticalGauntlet: true,
      forceNight: true,
      neonRain: true,
      stealthParks: true,
      streetTransformers: true,
      garrisonPrecincts: true,
      acidCanal: true,
      destructibleBridges: true,
    },
    expansion: true,
  },
  {
    id: 'gauntlet_cryo_pass',
    name: 'Operation Cryo Pass',
    shortName: 'Cryo Pass',
    players: 2,
    configurablePlayers: [1, 2],
    supportedPlayers: [1, 2],
    size: MAP_SIZE,
    theme: 'wasteland',
    badge: 'Highland & Cryo',
    tag: 'Gauntlet Operation',
    tagline:
      'Storm high-ground canyon ridges, lure patrolling armor through Cryo-Coolant Leaks, claim mid-canyon landmarks, and defeat the guarding Leviathan',
    subtitle:
      'Storm high-ground canyon ridges, lure patrolling armor through Cryo-Coolant Leaks, claim mid-canyon landmarks, and defeat the guarding Leviathan',
    desc: 'Highland badlands canyon assault. Use Cover Fields and ramped flanking ridges to clear Garrison Strongpoints, lure patrolling tanks and Siege Striders across ruptured Cryo-Coolant Leaks (-40% speed), secure the mid-canyon Nano-Gantry and Skydrop Pad, and break the boss Leviathan defending Canyon Citadel.',
    teamsHint: '1P Solo or 2P Co-op Tactical Gauntlet',
    suggestedAlliances: ['Co-op'],
    layout: 'gauntlet_cryo_canyon',
    seed: GAUNTLET_MAP_SEEDS.gauntlet_cryo_pass,
    modeTags: ['tactical_gauntlet'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE'],
      sectors: 4,
      checkpoints: 3,
      cryoLeaks: 4,
      highGroundRidges: true,
      bossLeviathan: true,
    },
    terrainFeatures: {
      tacticalGauntlet: true,
      highGroundRidges: true,
      garrisonPrecincts: true,
      cryoLeaks: true,
      coverFields: true,
    },
    expansion: true,
  },
  {
    id: 'gauntlet_causeway',
    name: 'Operation Causeway Strike',
    shortName: 'Causeway',
    players: 2,
    configurablePlayers: [1, 2],
    supportedPlayers: [1, 2],
    size: MAP_SIZE,
    theme: 'acid_marsh',
    badge: 'Island Assault',
    tag: 'Gauntlet Operation',
    tagline:
      'Amphibious island-hopping with skimmers, blown Holo-Bridges, Sleeper Ambush Pods, mid-sea Vault caches, and a fortified Catalyst Cannon array',
    subtitle:
      'Amphibious island-hopping with skimmers, blown Holo-Bridges, Sleeper Ambush Pods, mid-sea Vault caches, and a fortified Catalyst Cannon array',
    desc: 'Coastal acid-marsh archipelago raid. Flank island relays with hover Skimmers, repair blown Holo-Bridges with Sappers, evade armed Sleeper Ambush Pods, crack mid-sea Guarded Vaults for Nano-Kits, Combat Chips, and Droid Squads, and demolish the elevated Catalyst Cannon array.',
    teamsHint: '1P Solo or 2P Co-op Tactical Gauntlet',
    suggestedAlliances: ['Co-op'],
    layout: 'gauntlet_coastal_causeway',
    seed: GAUNTLET_MAP_SEEDS.gauntlet_causeway,
    modeTags: ['tactical_gauntlet'] as GameModeId[],
    specs: {
      biomes: ['DIRT', 'CLIFF', 'RAMP', 'ASPHALT', 'CONCRETE', 'WATER', 'SEEP', 'MARSH', 'FORD'],
      sectors: 4,
      checkpoints: 3,
      bridgeCount: 6,
      blownBridgeCount: 2,
      islandCount: 5,
      catalystArray: true,
    },
    terrainFeatures: {
      tacticalGauntlet: true,
      archipelago: true,
      destructibleBridges: true,
      shallowFords: true,
      guardedVaults: true,
      sleeperPods: true,
    },
    expansion: true,
  },
];

export const GAUNTLET_MAP_CATALOG = GAUNTLET_MAPS;
export const GAUNTLET_MAP_BY_ID: Record<string, MapMeta> = Object.fromEntries(GAUNTLET_MAPS.map((m) => [m.id, m]));

const GAUNTLET_BUILDING_SIZE: Record<string, [number, number]> = {
  yard: [4, 4],
  power: [3, 2],
  turret: [2, 2],
  sam: [2, 2],
  obelisk: [2, 2],
  emptower: [2, 2],
  aegis_dome: [3, 3],
  superweapon: [5, 4],
  sleeper: [1, 1],
};

function paintFlatRect(
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  hVal: number,
  biomeVal: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  GS: number,
  buildable = true
): void {
  const x0 = clamp(Math.floor(minX), 2, GS - 3);
  const x1 = clamp(Math.ceil(maxX), 2, GS - 3);
  const z0 = clamp(Math.floor(minZ), 2, GS - 3);
  const z1 = clamp(Math.ceil(maxZ), 2, GS - 3);
  for (let tz = z0; tz <= z1; tz++) {
    for (let tx = x0; tx <= x1; tx++) {
      const idx = tz * GS + tx;
      biomes[idx] = biomeVal;
      heights[idx] = hVal;
      walkGrid[idx] = 1;
      buildGrid[idx] = buildable ? 1 : 0;
    }
  }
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

export function applyGauntletRecipe(ctx: LegacyMapContext): boolean {
  const {
    id,
    seed,
    GS,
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
  // 1. GAUNTLET BLACKOUT (megacity neon-night)
  // =========================================================================
  if (id === 'gauntlet_blackout') {
    ctx.theme = 'megacity';
    ctx.gauntlet = true;
    ctx.baseHeight = 0.24;
    ctx.preserveRoadElevation = true;

    const spawns: SpawnPoint[] = [
      { tx: 18, tz: 124, height: 0.24 },
      { tx: 122, tz: 22, height: 1.85 },
    ];
    ctx.spawns = spawns;
    ctx.starterClusters = [
      { tx: 28, tz: 112 },
      { tx: 108, tz: 34 },
    ];

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.18;
    }
    paintRollingHills(heights, biomes, seed, { baseHeight: 0.24, amplitude: 0.14, frequency: 0.042 }, GS);

    // L-shaped Acid Canal isolating the NE Megaplex Citadel sector (west leg tx=82..87, south leg tz=52..57)
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const onWestCanal = tx >= 82 && tx <= 87 && tz >= 4 && tz <= 57;
        const onSouthCanal = tz >= 52 && tz <= 57 && tx >= 82 && tx <= 140;
        if (onWestCanal || onSouthCanal) {
          biomes[idx] = BIOME.SEEP;
          heights[idx] = -0.84;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        } else if ((tx >= 80 && tx <= 89 && tz >= 4 && tz <= 59) || (tz >= 50 && tz <= 59 && tx >= 80 && tx <= 140)) {
          biomes[idx] = BIOME.MARSH;
          heights[idx] = -0.18;
          moisture[idx] = 0.78;
          buildGrid[idx] = 0;
        }
      }
    }

    // Elevated NE Megaplex Command Citadel terrace (tx=96..136, tz=10..42, h=1.85)
    paintTerracedPlateau(
      116,
      26,
      21,
      17,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 23,
      spawns,
      { cliffThickness: 2.2, chamfer: 0.1 },
      GS
    );
    paintFlatRect(98, 12, 134, 40, 1.85, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // Keep canal approaches flat & dry for clean bridges and Sapper kiosks
    paintFlatRect(73, 24, 80, 36, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(89, 24, 96, 36, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(108, 59, 120, 68, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(108, 42, 120, 50, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // Flat staging pockets for Bio-Park, Substation Grid, and Canal Lock
    paintFlatRect(32, 92, 52, 112, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(56, 62, 78, 86, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(90, 62, 122, 86, 0.24, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // Main urban arterial grid + perimeter highways
    paintAsphaltPolyline(
      [
        [18, 124],
        [44, 102],
        [66, 74],
        [114, 74],
        [114, 61],
      ],
      1.2,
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
      [
        [44, 102],
        [44, 30],
        [78, 30],
      ],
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
      [
        [18, 124],
        [114, 124],
        [114, 74],
      ],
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

    // Bridge 1 (West Canal Bridge, intact, heavily defended): tx = 78..91, tz = 30
    paintAsphaltPolyline(
      [
        [78, 30],
        [91, 30],
      ],
      1.3,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.24,
      GS,
      false,
      presetRoads
    );
    paintRampWithCenterRoad(
      91,
      30,
      100,
      30,
      2.3,
      1.15,
      0.24,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );

    // Bridge 2 (Main South Canal Bridge, starts BLOWN for Sapper hack): tx = 114, tz = 47..61
    paintAsphaltPolyline(
      [
        [114, 61],
        [114, 47],
      ],
      1.3,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.24,
      GS,
      false,
      presetRoads
    );
    paintRampWithCenterRoad(
      114,
      47,
      114,
      38,
      2.3,
      1.15,
      0.24,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );

    // Citadel inner road loop
    paintAsphaltPolyline(
      [
        [100, 30],
        [114, 30],
        [122, 22],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      1.85,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [114, 38],
        [114, 30],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      1.85,
      GS,
      false,
      presetRoads
    );

    // 3 Edge Portal spurs
    paintPortalSpur(2, 124, 18, 124, 0.24, ctx);
    paintPortalSpur(44, 2, 44, 30, 0.24, ctx);
    paintPortalSpur(114, 141, 114, 124, 0.24, ctx);

    expansionHints.explicitBridges = [
      [114, 61, 114, 47, 1.65],
      [78, 30, 91, 30, 1.65],
    ];

    seepNodes.push(
      { tx: 34, tz: 118, variant: 1 },
      { tx: 52, tz: 44, variant: 2 },
      { tx: 126, tz: 98, variant: 2 },
      { tx: 102, tz: 16, variant: 3 }
    );
    salvageNodes.push({ tx: 46, tz: 74 }, { tx: 96, tz: 96 }, { tx: 66, tz: 34 }, { tx: 102, tz: 66 });

    expansionHints.explicitStealthParks = [
      [35, 102],
      [48, 92],
      [38, 66],
    ];
    expansionHints.explicitTransformers = [
      [48, 102],
      [56, 86],
      [72, 42],
      [98, 70],
    ];
    expansionHints.explicitGarrisons = [
      [62, 78],
      [74, 70],
      [104, 72],
      [104, 26],
    ];
    expansionHints.explicitLandmarks = [
      [54, 52], // overwatch_spire
      [74, 96], // nano_gantry
      [96, 84], // skydrop_pad
      [126, 114], // geo_reactor
    ];
    expansionHints.explicitVaults = [
      [26, 26],
      [126, 124],
      [56, 124],
      [100, 16],
    ];
    expansionHints.explicitCryoLeaks = [
      [66, 98],
      [88, 96],
      [72, 22],
    ];
    expansionHints.explicitGeoVents = [
      [20, 56],
      [128, 108],
      [68, 126],
    ];
    return true;
  }

  // =========================================================================
  // 2. GAUNTLET CRYO PASS (wasteland badlands)
  // =========================================================================
  if (id === 'gauntlet_cryo_pass') {
    ctx.theme = 'wasteland';
    ctx.gauntlet = true;
    ctx.baseHeight = 0.3;
    ctx.preserveRoadElevation = true;

    const spawns: SpawnPoint[] = [
      { tx: 18, tz: 72, height: 0.3 },
      { tx: 124, tz: 72, height: 2.05 },
    ];
    ctx.spawns = spawns;
    ctx.starterClusters = [
      { tx: 28, tz: 58 },
      { tx: 114, tz: 88 },
    ];

    for (let i = 0; i < GN; i++) {
      biomes[i] = BIOME.DIRT;
      moisture[i] = 0.12;
    }
    paintRollingHills(
      heights,
      biomes,
      seed,
      { baseHeight: 0.3, amplitude: 0.24, frequency: 0.036, duneWeight: 0.35, duneAngle: 0.3 },
      GS
    );

    // Canyon perimeter cliffs (top & bottom badlands walls)
    for (const [cx, cz, cr] of [
      [56, 12, 6.2],
      [88, 12, 6.2],
      [56, 132, 6.2],
      [88, 132, 6.2],
    ]) {
      paintCliffMesa(cx, cz, cr, 2.35, biomes, heights, walkGrid, buildGrid, seed + cx + cz, spawns, GS);
    }

    // Two flanking High-Ground Canyon Ridges (North & South, h=1.85) overlooking Cryo-Coolant Gorge
    paintTerracedPlateau(
      68,
      36,
      26,
      9,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 31,
      spawns,
      { cliffThickness: 2.1, chamfer: 0.12 },
      GS
    );
    paintFlatRect(46, 29, 90, 43, 1.85, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    paintTerracedPlateau(
      68,
      108,
      26,
      9,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 37,
      spawns,
      { cliffThickness: 2.1, chamfer: 0.12 },
      GS
    );
    paintFlatRect(46, 101, 90, 115, 1.85, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // East Canyon Citadel Plateau (tx=106..136, tz=44..100, h=2.05)
    paintTerracedPlateau(
      121,
      72,
      16,
      28,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      seed + 41,
      spawns,
      { cliffThickness: 2.2, chamfer: 0.1 },
      GS
    );
    paintFlatRect(108, 48, 134, 96, 2.05, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // Mid-canyon Cryo-Coolant Gorge floor (flat walkable canyon corridor)
    paintFlatRect(36, 56, 98, 88, 0.3, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // Ramps climbing onto North Ridge, South Ridge, and East Canyon Citadel
    paintRampWithCenterRoad(48, 56, 48, 41, 2.2, 1.1, 0.3, 1.85, biomes, heights, walkGrid, buildGrid, GS, presetRoads);
    paintRampWithCenterRoad(88, 56, 88, 41, 2.2, 1.1, 0.3, 1.85, biomes, heights, walkGrid, buildGrid, GS, presetRoads);
    paintRampWithCenterRoad(
      48,
      88,
      48,
      103,
      2.2,
      1.1,
      0.3,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );
    paintRampWithCenterRoad(
      88,
      88,
      88,
      103,
      2.2,
      1.1,
      0.3,
      1.85,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );

    // Two Citadel assault ramps (North-East & South-East) so multi-lane reachability holds
    paintRampWithCenterRoad(
      98,
      54,
      110,
      54,
      2.4,
      1.15,
      0.3,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );
    paintRampWithCenterRoad(
      98,
      90,
      110,
      90,
      2.4,
      1.15,
      0.3,
      2.05,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );

    // Central canyon highway + ridge crest roads + Citadel connector
    paintAsphaltPolyline(
      [
        [18, 72],
        [48, 72],
        [98, 72],
      ],
      1.25,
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
        [48, 56],
        [48, 88],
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
    paintAsphaltPolyline(
      [
        [88, 56],
        [88, 88],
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
    paintAsphaltPolyline(
      [
        [98, 54],
        [98, 90],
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
        [48, 36],
        [88, 36],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      1.85,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [48, 108],
        [88, 108],
      ],
      1.1,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      1.85,
      GS,
      false,
      presetRoads
    );
    paintAsphaltPolyline(
      [
        [110, 54],
        [124, 54],
        [124, 90],
        [110, 90],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      2.05,
      GS,
      false,
      presetRoads
    );

    // 3 Edge Portal spurs
    paintPortalSpur(2, 72, 18, 72, 0.3, ctx);
    paintPortalSpur(72, 2, 72, 28, 0.3, ctx);
    paintPortalSpur(72, 141, 72, 116, 0.3, ctx);

    seepNodes.push(
      { tx: 32, tz: 54, variant: 1 },
      { tx: 32, tz: 90, variant: 1 },
      { tx: 72, tz: 22, variant: 2 },
      { tx: 72, tz: 122, variant: 2 },
      { tx: 102, tz: 36, variant: 3 }
    );
    salvageNodes.push({ tx: 56, tz: 36 }, { tx: 56, tz: 108 }, { tx: 80, tz: 72 }, { tx: 96, tz: 32 });

    // 4 Cryo-Coolant Leaks in the mid-canyon corridor to snare patrolling armor & Siege Striders (-40% speed)
    expansionHints.explicitCryoLeaks = [
      [60, 72],
      [70, 64],
      [70, 80],
      [82, 72],
    ];
    expansionHints.explicitGarrisons = [
      [42, 64],
      [42, 80],
      [68, 34],
      [68, 110],
      [96, 62],
      [96, 82],
    ];
    expansionHints.explicitLandmarks = [
      [62, 22], // overwatch_spire
      [74, 54], // nano_gantry (mid-canyon)
      [74, 90], // skydrop_pad (mid-canyon)
      [62, 122], // geo_reactor
    ];
    expansionHints.explicitTransformers = [
      [54, 62],
      [54, 82],
      [92, 62],
      [92, 82],
    ];
    expansionHints.explicitStealthParks = [
      [38, 46],
      [38, 98],
      [94, 42],
      [94, 102],
    ];
    expansionHints.explicitGeoVents = [
      [24, 28],
      [24, 116],
      [130, 32],
    ];
    expansionHints.explicitVaults = [
      [30, 22],
      [30, 122],
      [104, 22],
      [104, 122],
    ];
    return true;
  }

  // =========================================================================
  // 3. GAUNTLET CAUSEWAY (acid_marsh coastal archipelago)
  // =========================================================================
  if (id === 'gauntlet_causeway') {
    ctx.theme = 'acid_marsh';
    ctx.gauntlet = true;
    ctx.baseHeight = 0.26;
    ctx.preserveRoadElevation = true;

    const spawns: SpawnPoint[] = [
      { tx: 24, tz: 116, height: 0.26 },
      { tx: 120, tz: 30, height: 1.65 },
    ];
    ctx.spawns = spawns;
    ctx.starterClusters = [
      { tx: 34, tz: 104 },
      { tx: 112, tz: 42 },
    ];

    // Base flooded coastal acid marsh sea
    for (let tz = 0; tz < GS; tz++) {
      for (let tx = 0; tx < GS; tx++) {
        const idx = tz * GS + tx;
        const n = fbm2D(tx * 0.05, tz * 0.05, seed);
        const isRim = tx <= 3 || tz <= 3 || tx >= GS - 4 || tz >= GS - 4;
        if (isRim) {
          biomes[idx] = BIOME.DIRT;
          heights[idx] = 0.24;
          moisture[idx] = 0.4;
        } else {
          biomes[idx] = n > 0.62 ? BIOME.SEEP : BIOME.WATER;
          heights[idx] = -0.82;
          moisture[idx] = 1.0;
          walkGrid[idx] = 0;
          buildGrid[idx] = 0;
        }
      }
    }

    // 5 Archipelago Islands: SW Beachhead, NW Relay Island, Central Vault Atoll, SE Relay Island, NE Catalyst Bastion
    const paintIsland = (x0: number, z0: number, x1: number, z1: number, h: number) => {
      // Soft marsh fringe
      for (let tz = Math.max(2, z0 - 2); tz <= Math.min(GS - 3, z1 + 2); tz++) {
        for (let tx = Math.max(2, x0 - 2); tx <= Math.min(GS - 3, x1 + 2); tx++) {
          const idx = tz * GS + tx;
          if (tx < x0 || tx > x1 || tz < z0 || tz > z1) {
            biomes[idx] = BIOME.MARSH;
            heights[idx] = -0.18;
            moisture[idx] = 0.85;
            walkGrid[idx] = 1;
            buildGrid[idx] = 0;
          }
        }
      }
      paintFlatRect(x0, z0, x1, z1, h, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    };

    paintIsland(10, 94, 46, 134, 0.26); // SW Beachhead
    paintIsland(10, 14, 46, 74, 0.26); // NW Relay Island
    paintIsland(62, 54, 92, 118, 0.26); // Central Sea Vault Atoll
    paintIsland(106, 86, 136, 132, 0.26); // SE Relay Island
    paintIsland(106, 14, 136, 66, 1.65); // NE Catalyst Bastion Island

    // Ensure Catalyst Island cliffs/ramps step cleanly at its bridgeheads
    paintFlatRect(102, 56, 110, 68, 0.26, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);
    paintFlatRect(114, 62, 126, 70, 0.26, BIOME.DIRT, biomes, heights, walkGrid, buildGrid, GS, true);

    // 6 Causeway Bridges connecting the archipelago + 2 shallow Skimmer/Infantry Fords
    // Bridge 1: SW -> NW (tx=28, tz=72..96)
    paintAsphaltPolyline(
      [
        [24, 116],
        [28, 96],
        [28, 72],
        [28, 44],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    // Bridge 2 (Starts BLOWN): SW -> Central (tx=44..64, tz=104)
    paintAsphaltPolyline(
      [
        [24, 116],
        [44, 104],
        [64, 104],
        [77, 104],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    // Bridge 3: NW -> Central (tx=44..64, tz=64)
    paintAsphaltPolyline(
      [
        [28, 64],
        [44, 64],
        [64, 64],
        [77, 64],
      ],
      1.2,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    // Central North-South spine
    paintAsphaltPolyline(
      [
        [77, 64],
        [77, 104],
      ],
      1.2,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    // Bridge 4: Central -> SE (tx=90..108, tz=104)
    paintAsphaltPolyline(
      [
        [77, 104],
        [90, 104],
        [108, 104],
        [120, 104],
      ],
      1.2,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    // Bridge 5 (Starts BLOWN): Central -> NE (tx=90..108, tz=62) -> Ramp onto Catalyst Island
    paintAsphaltPolyline(
      [
        [77, 62],
        [90, 62],
        [106, 62],
      ],
      1.25,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    paintRampWithCenterRoad(
      106,
      62,
      114,
      54,
      2.2,
      1.15,
      0.26,
      1.65,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );
    // Bridge 6: SE -> NE (tx=120, tz=64..88) -> Ramp onto Catalyst Island
    paintAsphaltPolyline(
      [
        [120, 104],
        [120, 88],
        [120, 66],
      ],
      1.2,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      0.26,
      GS,
      false,
      presetRoads
    );
    paintRampWithCenterRoad(
      120,
      66,
      120,
      56,
      2.2,
      1.15,
      0.26,
      1.65,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      GS,
      presetRoads
    );
    // NE Catalyst Island road loop
    paintAsphaltPolyline(
      [
        [114, 54],
        [120, 56],
        [120, 30],
      ],
      1.15,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      1.65,
      GS,
      false,
      presetRoads
    );

    // Shallow skimmer/infantry fords for extra flanking lanes
    paintFordCrossing(45, 84, 63, 84, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);
    paintFordCrossing(91, 84, 107, 84, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.2, GS);

    // 3 Edge Portal spurs
    paintPortalSpur(2, 116, 24, 116, 0.26, ctx);
    paintPortalSpur(28, 2, 28, 44, 0.26, ctx);
    paintPortalSpur(120, 141, 120, 104, 0.26, ctx);

    expansionHints.explicitBridges = [
      [28, 95, 28, 73, 1.6], // Bridge 0: SW -> NW
      [45, 104, 63, 104, 1.6], // Bridge 1 (BLOWN): SW -> Central
      [45, 64, 63, 64, 1.6], // Bridge 2: NW -> Central
      [91, 104, 107, 104, 1.6], // Bridge 3: Central -> SE
      [91, 62, 106, 62, 1.6], // Bridge 4 (BLOWN): Central -> NE
      [120, 87, 120, 65, 1.6], // Bridge 5: SE -> NE
    ];

    seepNodes.push(
      { tx: 18, tz: 100, variant: 1 },
      { tx: 18, tz: 34, variant: 2 },
      { tx: 76, tz: 84, variant: 2 },
      { tx: 128, tz: 118, variant: 3 }
    );
    salvageNodes.push(
      { tx: 28, tz: 34 }, // NW Flank Relay
      { tx: 120, tz: 118 }, // SE Flank Relay
      { tx: 77, tz: 88 }, // Central Island Relay
      { tx: 66, tz: 68 } // Mid-Sea North Causeway Relay
    );

    expansionHints.explicitVaults = [
      [70, 74], // Mid-sea Vault 1
      [84, 96], // Mid-sea Vault 2
      [34, 24], // NW Vault
      [128, 98], // SE Vault
    ];
    expansionHints.explicitLandmarks = [
      [32, 50], // overwatch_spire (NW)
      [114, 96], // nano_gantry (SE)
      [70, 108], // skydrop_pad (Central)
      [84, 62], // geo_reactor (Central North)
    ];
    expansionHints.explicitGarrisons = [
      [34, 52],
      [70, 62],
      [84, 72],
      [112, 98],
    ];
    expansionHints.explicitStealthParks = [
      [18, 22],
      [68, 92],
      [130, 108],
    ];
    expansionHints.explicitCryoLeaks = [
      [38, 42],
      [76, 72],
      [112, 114],
    ];
    expansionHints.explicitTransformers = [
      [36, 60],
      [84, 66],
      [126, 94],
    ];
    expansionHints.explicitGeoVents = [
      [14, 62],
      [86, 112],
      [130, 22],
    ];
    return true;
  }

  return false;
}

// ===========================================================================
// Post-Generation 192x192 Scripted Encounter Builder (`gauntletScript`)
// ===========================================================================

interface ScriptPlacementCtx {
  map: GameMapLike;
  occupied: Uint8Array;
  propBlocked: Uint8Array;
  bridgeTiles: Set<number>;
}

function buildScriptPlacementCtx(map: GameMapLike): ScriptPlacementCtx {
  const size = map.size || MAP_SIZE;
  const occupied = new Uint8Array(size * size);
  const propBlocked = new Uint8Array(size * size);
  const props: MapProp[] = map.props || [];
  const tileSize = map.tileSize || TILE_SIZE;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !isBlockingAuditPropType(p.type)) continue;
    const ptx = p.tx ?? Math.floor(p.x / tileSize);
    const ptz = p.tz ?? Math.floor(p.z / tileSize);
    for (const k of blockingFootprintTiles(p.type, ptx, ptz, size)) {
      propBlocked[k] = 1;
    }
  }
  const bridgeTiles = new Set<number>();
  for (const br of map.bridges || []) {
    for (const t of br.tiles || []) {
      bridgeTiles.add(t.tz * size + t.tx);
    }
  }
  return { map, occupied, propBlocked, bridgeTiles };
}

function sc192(genCoord: number): number {
  return clamp(Math.round(genCoord * (MAP_SIZE / LEGACY_GEN_SIZE)), 4, MAP_SIZE - 5);
}

function canPlaceScriptBuilding(
  ctx: ScriptPlacementCtx,
  tx: number,
  tz: number,
  w: number,
  h: number,
  strict: boolean
): boolean {
  const { map, occupied, propBlocked, bridgeTiles } = ctx;
  const size = map.size || MAP_SIZE;
  if (tx < 3 || tz < 3 || tx + w > size - 3 || tz + h > size - 3) return false;
  const salvageNodes = map.salvageNodes || [];
  const refH = map.heights[tz * size + tx];

  for (let dz = 0; dz < h; dz++) {
    for (let dx = 0; dx < w; dx++) {
      const cx = tx + dx;
      const cz = tz + dz;
      const idx = cz * size + cx;
      const b = map.biomes[idx];
      if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || map.walkGrid[idx] !== 1) return false;
      if (occupied[idx]) return false;
      if (bridgeTiles.has(idx)) return false;
      if (strict) {
        if (map.buildGrid[idx] !== 1) return false;
        if (b === BIOME.ASPHALT || b === BIOME.MARSH || b === BIOME.FORD || b === BIOME.RAMP) return false;
        if (propBlocked[idx]) return false;
        if (Math.abs(map.heights[idx] - refH) > 0.45) return false;
      }
      for (let s = 0; s < salvageNodes.length; s++) {
        if (Math.abs(cx - salvageNodes[s].tx) <= 1 && Math.abs(cz - salvageNodes[s].tz) <= 1) return false;
      }
    }
  }
  return true;
}

function placeScriptBuilding(
  ctx: ScriptPlacementCtx,
  targetTx: number,
  targetTz: number,
  type: string,
  maxR = 14
): { tx: number; tz: number; cx: number; cz: number; x: number; z: number } | null {
  const [w, h] = GAUNTLET_BUILDING_SIZE[type] || [2, 2];
  const size = ctx.map.size || MAP_SIZE;
  const cx0 = clamp(Math.round(targetTx), 3, size - w - 3);
  const cz0 = clamp(Math.round(targetTz), 3, size - h - 3);

  for (const strict of [true, false]) {
    for (let r = 0; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const tx = cx0 + dx;
          const tz = cz0 + dz;
          if (!canPlaceScriptBuilding(ctx, tx, tz, w, h, strict)) continue;
          for (let iz = 0; iz < h; iz++) {
            for (let ix = 0; ix < w; ix++) {
              ctx.occupied[(tz + iz) * size + (tx + ix)] = 1;
            }
          }
          const worldX = (tx + w * 0.5) * TILE_SIZE;
          const worldZ = (tz + h * 0.5) * TILE_SIZE;
          return {
            tx,
            tz,
            cx: tx + Math.floor(w * 0.5),
            cz: tz + Math.floor(h * 0.5),
            x: worldX,
            z: worldZ,
          };
        }
      }
    }
  }
  return null;
}

function findCleanWalkTile(
  ctx: ScriptPlacementCtx,
  targetTx: number,
  targetTz: number,
  maxR = 12
): { tx: number; tz: number; x: number; z: number } {
  const size = ctx.map.size || MAP_SIZE;
  const cx0 = clamp(Math.round(targetTx), 4, size - 5);
  const cz0 = clamp(Math.round(targetTz), 4, size - 5);
  for (const strict of [true, false]) {
    for (let r = 0; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const tx = cx0 + dx;
          const tz = cz0 + dz;
          if (tx < 3 || tz < 3 || tx >= size - 3 || tz >= size - 3) continue;
          const idx = tz * size + tx;
          if (ctx.map.walkGrid[idx] !== 1) continue;
          if (ctx.occupied[idx]) continue;
          if (strict && ctx.propBlocked[idx]) continue;
          const w = ctx.map.tileToWorld(tx, tz);
          return { tx, tz, x: w.x, z: w.z };
        }
      }
    }
  }
  const fallback = ctx.map.tileToWorld(cx0, cz0);
  return { tx: cx0, tz: cz0, x: fallback.x, z: fallback.z };
}

function nearestBridgeIdNear(map: GameMapLike, targetTx: number, targetTz: number): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const br of map.bridges || []) {
    const d = Math.hypot(br.tx - targetTx, br.tz - targetTz);
    if (d < bestDist) {
      bestDist = d;
      bestId = br.id;
    }
  }
  return bestId;
}

function buildBlackoutScript(map: GameMapLike): GauntletScript {
  const ctx = buildScriptPlacementCtx(map);
  const s1Center = findCleanWalkTile(ctx, sc192(44), sc192(102));
  const s2Center = findCleanWalkTile(ctx, sc192(66), sc192(74));
  const s3Center = findCleanWalkTile(ctx, sc192(106), sc192(68));
  const s4Center = findCleanWalkTile(ctx, sc192(122), sc192(22));

  const sectors: GauntletSectorDef[] = [
    {
      id: 'sec_biopark_outpost',
      label: 'Bio-Park Perimeter',
      tx: s1Center.tx,
      tz: s1Center.tz,
      radius: 34,
      leashRadius: 42,
      alarmDurationSec: 4.0,
    },
    {
      id: 'sec_substation_grid',
      label: 'Substation Grid',
      tx: s2Center.tx,
      tz: s2Center.tz,
      radius: 34,
      leashRadius: 42,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_canal_crossing',
      label: 'Canal Lock & Inner Grid',
      tx: s3Center.tx,
      tz: s3Center.tz,
      radius: 36,
      leashRadius: 44,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_megaplex_citadel',
      label: 'Megaplex Command Citadel',
      tx: s4Center.tx,
      tz: s4Center.tz,
      radius: 38,
      leashRadius: 46,
      alarmDurationSec: 5.0,
    },
  ];

  const enemyPlacements: GauntletEnemyPlacementDef[] = [];
  const patrolRoutes: GauntletPatrolRouteDef[] = [];

  // Sector 1: Outer Flak Bunkers (turret) placed within TRANSFORMER_EMP_RADIUS (9u = 4.5t) of Street Transformers
  const transformers = map.streetTransformers || [];
  const tf0 = transformers[0] || {
    id: 'transformer_0',
    tx: sc192(48),
    tz: sc192(102),
    x: sc192(48) * 2,
    z: sc192(102) * 2,
  };
  const tf1 = transformers[1] || {
    id: 'transformer_1',
    tx: sc192(56),
    tz: sc192(86),
    x: sc192(56) * 2,
    z: sc192(86) * 2,
  };
  const outerFlak1 = placeScriptBuilding(ctx, tf0.tx + 2, tf0.tz - 1, 'turret', 4);
  const outerFlak2 = placeScriptBuilding(ctx, tf1.tx - 3, tf1.tz + 1, 'turret', 4);
  if (outerFlak1) {
    enemyPlacements.push({
      id: 'bo_flak_1',
      sectorId: 'sec_biopark_outpost',
      kind: 'building',
      type: 'turret',
      tx: outerFlak1.tx,
      tz: outerFlak1.tz,
    });
  }
  if (outerFlak2) {
    enemyPlacements.push({
      id: 'bo_flak_2',
      sectorId: 'sec_biopark_outpost',
      kind: 'building',
      type: 'turret',
      tx: outerFlak2.tx,
      tz: outerFlak2.tz,
    });
  }

  // Sector 1 patrol loop around Bio-Park & Transformer
  const p1A = findCleanWalkTile(ctx, tf0.tx - 6, tf0.tz - 6);
  const p1B = findCleanWalkTile(ctx, tf0.tx + 6, tf0.tz - 6);
  const p1C = findCleanWalkTile(ctx, tf0.tx + 6, tf0.tz + 6);
  const p1D = findCleanWalkTile(ctx, tf0.tx - 6, tf0.tz + 6);
  patrolRoutes.push({
    id: 'route_biopark_sweep',
    sectorId: 'sec_biopark_outpost',
    leashRadius: 42,
    points: [
      { tx: p1A.tx, tz: p1A.tz },
      { tx: p1B.tx, tz: p1B.tz },
      { tx: p1C.tx, tz: p1C.tz },
      { tx: p1D.tx, tz: p1D.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_biopark_outpost',
      kind: 'unit',
      type: 'droid',
      tx: p1A.tx,
      tz: p1A.tz,
      role: 'patrol',
      patrolRouteId: 'route_biopark_sweep',
    },
    {
      sectorId: 'sec_biopark_outpost',
      kind: 'unit',
      type: 'scout',
      tx: p1C.tx,
      tz: p1C.tz,
      role: 'patrol',
      patrolRouteId: 'route_biopark_sweep',
    },
    {
      sectorId: 'sec_biopark_outpost',
      kind: 'unit',
      type: 'rocket',
      tx: tf1.tx,
      tz: tf1.tz + 4,
      role: 'reserve',
    }
  );

  // Sector 2: Power Substations linked via powerTag 'blackout_inner_grid' to Sector 3 Obelisks & Aegis Domes
  const subPwr1 = placeScriptBuilding(ctx, sc192(64), sc192(72), 'power');
  const subPwr2 = placeScriptBuilding(ctx, sc192(72), sc192(78), 'power');
  if (subPwr1) {
    enemyPlacements.push({
      id: 'bo_substation_1',
      sectorId: 'sec_substation_grid',
      kind: 'building',
      type: 'power',
      tx: subPwr1.tx,
      tz: subPwr1.tz,
      powerTag: 'blackout_inner_grid',
    });
  }
  if (subPwr2) {
    enemyPlacements.push({
      id: 'bo_substation_2',
      sectorId: 'sec_substation_grid',
      kind: 'building',
      type: 'power',
      tx: subPwr2.tx,
      tz: subPwr2.tz,
      powerTag: 'blackout_inner_grid',
    });
  }
  const subSleeper = placeScriptBuilding(ctx, sc192(68), sc192(68), 'sleeper');
  if (subSleeper) {
    enemyPlacements.push({
      sectorId: 'sec_substation_grid',
      kind: 'sleeper',
      type: 'sleeper',
      tx: subSleeper.tx,
      tz: subSleeper.tz,
    });
  }

  // Garrison units inside Sector 2 strongpoints
  const garrisons = map.garrisons || [];
  if (garrisons[0]) {
    enemyPlacements.push(
      {
        sectorId: 'sec_substation_grid',
        kind: 'garrison_unit',
        type: 'droid',
        tx: garrisons[0].tx,
        tz: garrisons[0].tz,
        garrisonId: garrisons[0].id,
      },
      {
        sectorId: 'sec_substation_grid',
        kind: 'garrison_unit',
        type: 'rocket',
        tx: garrisons[0].tx,
        tz: garrisons[0].tz,
        garrisonId: garrisons[0].id,
      }
    );
  }

  const p2A = findCleanWalkTile(ctx, sc192(60), sc192(70));
  const p2B = findCleanWalkTile(ctx, sc192(76), sc192(70));
  const p2C = findCleanWalkTile(ctx, sc192(76), sc192(82));
  const p2D = findCleanWalkTile(ctx, sc192(60), sc192(82));
  patrolRoutes.push({
    id: 'route_substation_guard',
    sectorId: 'sec_substation_grid',
    leashRadius: 42,
    points: [
      { tx: p2A.tx, tz: p2A.tz },
      { tx: p2B.tx, tz: p2B.tz },
      { tx: p2C.tx, tz: p2C.tz },
      { tx: p2D.tx, tz: p2D.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_substation_grid',
      kind: 'unit',
      type: 'tank',
      tx: p2A.tx,
      tz: p2A.tz,
      role: 'patrol',
      patrolRouteId: 'route_substation_guard',
    },
    {
      sectorId: 'sec_substation_grid',
      kind: 'unit',
      type: 'flamer',
      tx: p2C.tx,
      tz: p2C.tz,
      role: 'reserve',
    }
  );

  // Sector 3: Canal Lock — Inner Prism Obelisks & Aegis Domes powered by Sector 2's 'blackout_inner_grid'
  const innerOb1 = placeScriptBuilding(ctx, sc192(108), sc192(66), 'obelisk');
  const innerOb2 = placeScriptBuilding(ctx, sc192(90), sc192(40), 'obelisk');
  const innerDome1 = placeScriptBuilding(ctx, sc192(104), sc192(72), 'aegis_dome');
  const innerEmp = placeScriptBuilding(ctx, sc192(118), sc192(66), 'emptower');
  for (const [idTag, bType, pos] of [
    ['bo_inner_ob1', 'obelisk', innerOb1],
    ['bo_inner_ob2', 'obelisk', innerOb2],
    ['bo_inner_dome1', 'aegis_dome', innerDome1],
    ['bo_inner_emp1', 'emptower', innerEmp],
  ] as const) {
    if (pos) {
      enemyPlacements.push({
        id: idTag,
        sectorId: 'sec_canal_crossing',
        kind: 'building',
        type: bType,
        tx: pos.tx,
        tz: pos.tz,
        linkedPowerTag: 'blackout_inner_grid',
      });
    }
  }

  const p3A = findCleanWalkTile(ctx, sc192(98), sc192(64));
  const p3B = findCleanWalkTile(ctx, sc192(118), sc192(64));
  patrolRoutes.push({
    id: 'route_canal_lock',
    sectorId: 'sec_canal_crossing',
    leashRadius: 44,
    points: [
      { tx: p3A.tx, tz: p3A.tz },
      { tx: p3B.tx, tz: p3B.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_canal_crossing',
      kind: 'unit',
      type: 'tank',
      tx: p3A.tx,
      tz: p3A.tz,
      role: 'patrol',
      patrolRouteId: 'route_canal_lock',
    },
    {
      sectorId: 'sec_canal_crossing',
      kind: 'unit',
      type: 'purge',
      tx: p3B.tx,
      tz: p3B.tz,
      role: 'reserve',
    }
  );

  // Sector 4: Elevated Megaplex Command Citadel (yard + citadel defense grid + escorts)
  const citadelYard = placeScriptBuilding(ctx, sc192(120), sc192(20), 'yard');
  const citPwr = placeScriptBuilding(ctx, sc192(128), sc192(16), 'power');
  const citOb = placeScriptBuilding(ctx, sc192(114), sc192(26), 'obelisk');
  const citSam = placeScriptBuilding(ctx, sc192(126), sc192(28), 'sam');
  const citTurret = placeScriptBuilding(ctx, sc192(112), sc192(18), 'turret');
  if (citadelYard) {
    enemyPlacements.push({
      id: 'bo_megaplex_citadel',
      sectorId: 'sec_megaplex_citadel',
      kind: 'building',
      type: 'yard',
      tx: citadelYard.tx,
      tz: citadelYard.tz,
    });
  }
  if (citPwr) {
    enemyPlacements.push({
      sectorId: 'sec_megaplex_citadel',
      kind: 'building',
      type: 'power',
      tx: citPwr.tx,
      tz: citPwr.tz,
      powerTag: 'citadel_inner_grid',
    });
  }
  if (citOb) {
    enemyPlacements.push({
      sectorId: 'sec_megaplex_citadel',
      kind: 'building',
      type: 'obelisk',
      tx: citOb.tx,
      tz: citOb.tz,
      linkedPowerTag: 'citadel_inner_grid',
    });
  }
  if (citSam) {
    enemyPlacements.push({
      sectorId: 'sec_megaplex_citadel',
      kind: 'building',
      type: 'sam',
      tx: citSam.tx,
      tz: citSam.tz,
      linkedPowerTag: 'citadel_inner_grid',
    });
  }
  if (citTurret) {
    enemyPlacements.push({
      sectorId: 'sec_megaplex_citadel',
      kind: 'building',
      type: 'turret',
      tx: citTurret.tx,
      tz: citTurret.tz,
    });
  }
  const bossGuard = findCleanWalkTile(ctx, sc192(116), sc192(24));
  enemyPlacements.push(
    {
      sectorId: 'sec_megaplex_citadel',
      kind: 'unit',
      type: 'railgun',
      tx: bossGuard.tx,
      tz: bossGuard.tz,
      role: 'boss',
    },
    {
      sectorId: 'sec_megaplex_citadel',
      kind: 'unit',
      type: 'tank',
      tx: sc192(126),
      tz: sc192(22),
      role: 'reserve',
    }
  );

  // Blown Main South Canal Bridge (Sapper hacks to raise Holo-Bridge)
  const mainCanalBridgeId = nearestBridgeIdNear(map, sc192(114), sc192(54));
  const blownBridgeIds = mainCanalBridgeId ? [mainCanalBridgeId] : [];

  const cp1 = findCleanWalkTile(ctx, sc192(42), sc192(98));
  const cp2 = findCleanWalkTile(ctx, sc192(74), sc192(92));
  const cp3 = findCleanWalkTile(ctx, sc192(114), sc192(42));
  const checkpoints: Array<Partial<GauntletCheckpoint>> = [
    {
      id: 'cp_biopark_infil',
      label: 'Bio-Park Relay',
      tx: cp1.tx,
      tz: cp1.tz,
      radius: 10,
      sectorId: 'sec_biopark_outpost',
      reinforcementType: 'specops',
      grantNanoKit: true,
    },
    {
      id: 'cp_substation_breach',
      label: 'Substation Plaza',
      tx: cp2.tx,
      tz: cp2.tz,
      radius: 10,
      sectorId: 'sec_substation_grid',
      reinforcementType: 'combined_arms',
      grantNanoKit: true,
    },
    {
      id: 'cp_canal_bridgehead',
      label: 'Citadel Bridgehead',
      tx: cp3.tx,
      tz: cp3.tz,
      radius: 10,
      sectorId: 'sec_megaplex_citadel',
      reinforcementType: 'heavy_breacher',
      grantNanoKit: true,
    },
  ];

  const skydropLm = (map.techLandmarks || []).find((l) => l.type === 'skydrop_pad');
  const spireLm = (map.techLandmarks || []).find((l) => l.type === 'overwatch_spire');

  const objectives: Array<Partial<GauntletObjective>> = [
    {
      id: 'obj_blackout_substations',
      label: 'Black Out Sector Substations',
      desc: 'Destroy or Sapper-capture the Substation Grid power plants to disable inner Prism Obelisks & Aegis Domes.',
      priority: 'primary',
      kind: 'blackout',
      sectorId: 'sec_substation_grid',
      tx: s2Center.tx,
      tz: s2Center.tz,
      radius: 28,
      targetBuildingType: 'power',
    },
    {
      id: 'obj_decapitate_citadel',
      label: 'Decapitate Megaplex Command Citadel',
      desc: 'Cross the canal and destroy the Megaplex Command Citadel on the NE urban terrace.',
      priority: 'primary',
      kind: 'destroy',
      sectorId: 'sec_megaplex_citadel',
      tx: citadelYard ? citadelYard.cx : s4Center.tx,
      tz: citadelYard ? citadelYard.cz : s4Center.tz,
      radius: 26,
      targetBuildingType: 'yard',
    },
    {
      id: 'obj_overload_transformers',
      label: 'Detonate Outer Street Transformers',
      desc: 'Overload the outer Street Transformers to EMP-stun the Bio-Park Flak Bunkers.',
      priority: 'secondary',
      kind: 'blackout',
      sectorId: 'sec_biopark_outpost',
      tx: tf0.tx,
      tz: tf0.tz,
      radius: 32,
      targetTransformerIds: [tf0.id, tf1.id].filter(Boolean),
    },
  ];
  if (spireLm || skydropLm) {
    const lm = spireLm || skydropLm!;
    objectives.push({
      id: 'obj_claim_recon_landmark',
      label: `Capture ${lm.type === 'overwatch_spire' ? 'Overwatch Spire' : 'Skydrop Pad'}`,
      priority: 'secondary',
      kind: 'capture',
      tx: lm.tx,
      tz: lm.tz,
      radius: 12,
      targetLandmarkIds: [lm.id],
    });
  }

  const c1 = findCleanWalkTile(ctx, sc192(36), sc192(94));
  const c2 = findCleanWalkTile(ctx, sc192(82), sc192(84));
  const caches: GauntletCacheSpawnDef[] = [
    { kind: 'nano_kit', tx: c1.tx, tz: c1.tz, sectorId: 'sec_biopark_outpost' },
    { kind: 'combat_chip', tx: c2.tx, tz: c2.tz, sectorId: 'sec_substation_grid' },
  ];

  return {
    operationId: 'gauntlet_blackout',
    sectors,
    patrolRoutes,
    enemyPlacements,
    objectives,
    checkpoints,
    caches,
    blownBridgeIds,
    medalThresholds: {
      goldMaxTimeSec: 450,
      silverMaxTimeSec: 780,
      goldMinPreservationPct: 70,
      silverMinPreservationPct: 40,
      goldMinSecondaryPct: 100,
      silverMinSecondaryPct: 0,
    },
  };
}

function buildCryoPassScript(map: GameMapLike): GauntletScript {
  const ctx = buildScriptPlacementCtx(map);
  const s1Center = findCleanWalkTile(ctx, sc192(44), sc192(72));
  const s2Center = findCleanWalkTile(ctx, sc192(72), sc192(72));
  const s3Center = findCleanWalkTile(ctx, sc192(98), sc192(72));
  const s4Center = findCleanWalkTile(ctx, sc192(124), sc192(72));

  const sectors: GauntletSectorDef[] = [
    {
      id: 'sec_canyon_gate',
      label: 'Outpost Ridge Gate',
      tx: s1Center.tx,
      tz: s1Center.tz,
      radius: 34,
      leashRadius: 42,
      alarmDurationSec: 4.0,
    },
    {
      id: 'sec_cryo_gorge',
      label: 'Cryo-Coolant Gorge',
      tx: s2Center.tx,
      tz: s2Center.tz,
      radius: 36,
      leashRadius: 44,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_citadel_ramparts',
      label: 'Citadel Ramparts',
      tx: s3Center.tx,
      tz: s3Center.tz,
      radius: 32,
      leashRadius: 40,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_canyon_citadel',
      label: 'Canyon Citadel',
      tx: s4Center.tx,
      tz: s4Center.tz,
      radius: 36,
      leashRadius: 44,
      alarmDurationSec: 5.0,
    },
  ];

  const enemyPlacements: GauntletEnemyPlacementDef[] = [];
  const patrolRoutes: GauntletPatrolRouteDef[] = [];

  // Sector 1: Garrison Strongpoints + ridge defenders
  const garrisons = map.garrisons || [];
  for (let i = 0; i < Math.min(2, garrisons.length); i++) {
    const g = garrisons[i];
    enemyPlacements.push(
      {
        sectorId: 'sec_canyon_gate',
        kind: 'garrison_unit',
        type: 'droid',
        tx: g.tx,
        tz: g.tz,
        garrisonId: g.id,
      },
      {
        sectorId: 'sec_canyon_gate',
        kind: 'garrison_unit',
        type: 'rocket',
        tx: g.tx,
        tz: g.tz,
        garrisonId: g.id,
      }
    );
  }
  const s1Turret = placeScriptBuilding(ctx, sc192(46), sc192(70), 'turret');
  if (s1Turret) {
    enemyPlacements.push({
      sectorId: 'sec_canyon_gate',
      kind: 'building',
      type: 'turret',
      tx: s1Turret.tx,
      tz: s1Turret.tz,
    });
  }
  const p1A = findCleanWalkTile(ctx, sc192(40), sc192(64));
  const p1B = findCleanWalkTile(ctx, sc192(40), sc192(80));
  patrolRoutes.push({
    id: 'route_gate_screen',
    sectorId: 'sec_canyon_gate',
    leashRadius: 40,
    points: [
      { tx: p1A.tx, tz: p1A.tz },
      { tx: p1B.tx, tz: p1B.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_canyon_gate',
      kind: 'unit',
      type: 'scout',
      tx: p1A.tx,
      tz: p1A.tz,
      role: 'patrol',
      patrolRouteId: 'route_gate_screen',
    },
    {
      sectorId: 'sec_canyon_gate',
      kind: 'unit',
      type: 'tank',
      tx: sc192(46),
      tz: sc192(76),
      role: 'reserve',
    }
  );

  // Sector 2: Cryo-Coolant Gorge — Tanks & Siege Striders patrol directly across the Cryo Leaks (-40% speed)
  const cryoLeaks = map.cryoLeaks || [];
  const cPts =
    cryoLeaks.length >= 2
      ? cryoLeaks.slice(0, 4).map((cl) => findCleanWalkTile(ctx, cl.tx, cl.tz))
      : [findCleanWalkTile(ctx, sc192(62), sc192(72)), findCleanWalkTile(ctx, sc192(78), sc192(72))];
  patrolRoutes.push({
    id: 'route_cryo_armor_loop',
    sectorId: 'sec_cryo_gorge',
    leashRadius: 44,
    points: cPts.map((pt) => ({ tx: pt.tx, tz: pt.tz })),
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_cryo_gorge',
      kind: 'unit',
      type: 'siege',
      tx: cPts[0].tx,
      tz: cPts[0].tz,
      role: 'patrol',
      patrolRouteId: 'route_cryo_armor_loop',
    },
    {
      sectorId: 'sec_cryo_gorge',
      kind: 'unit',
      type: 'tank',
      tx: cPts[Math.min(1, cPts.length - 1)].tx,
      tz: cPts[Math.min(1, cPts.length - 1)].tz,
      role: 'patrol',
      patrolRouteId: 'route_cryo_armor_loop',
    },
    {
      sectorId: 'sec_cryo_gorge',
      kind: 'unit',
      type: 'flamer',
      tx: sc192(76),
      tz: sc192(66),
      role: 'reserve',
    }
  );

  // Sector 3: Citadel Ramparts — Power grid feeding rampart Obelisks & Aegis Dome
  const rampPwr = placeScriptBuilding(ctx, sc192(94), sc192(72), 'power');
  const rampOb1 = placeScriptBuilding(ctx, sc192(98), sc192(58), 'obelisk');
  const rampOb2 = placeScriptBuilding(ctx, sc192(98), sc192(86), 'obelisk');
  const rampDome = placeScriptBuilding(ctx, sc192(102), sc192(72), 'aegis_dome');
  if (rampPwr) {
    enemyPlacements.push({
      id: 'cp_rampart_power',
      sectorId: 'sec_citadel_ramparts',
      kind: 'building',
      type: 'power',
      tx: rampPwr.tx,
      tz: rampPwr.tz,
      powerTag: 'canyon_rampart_grid',
    });
  }
  for (const [bType, pos] of [
    ['obelisk', rampOb1],
    ['obelisk', rampOb2],
    ['aegis_dome', rampDome],
  ] as const) {
    if (pos) {
      enemyPlacements.push({
        sectorId: 'sec_citadel_ramparts',
        kind: 'building',
        type: bType,
        tx: pos.tx,
        tz: pos.tz,
        linkedPowerTag: 'canyon_rampart_grid',
      });
    }
  }
  const rampSleeper = placeScriptBuilding(ctx, sc192(92), sc192(76), 'sleeper');
  if (rampSleeper) {
    enemyPlacements.push({
      sectorId: 'sec_citadel_ramparts',
      kind: 'sleeper',
      type: 'sleeper',
      tx: rampSleeper.tx,
      tz: rampSleeper.tz,
    });
  }

  // Sector 4: Canyon Citadel + guarding Boss Leviathan
  const canyonYard = placeScriptBuilding(ctx, sc192(124), sc192(70), 'yard');
  const citTurret1 = placeScriptBuilding(ctx, sc192(116), sc192(60), 'turret');
  const citTurret2 = placeScriptBuilding(ctx, sc192(116), sc192(82), 'turret');
  const citSam = placeScriptBuilding(ctx, sc192(128), sc192(62), 'sam');
  if (canyonYard) {
    enemyPlacements.push({
      id: 'cp_canyon_citadel',
      sectorId: 'sec_canyon_citadel',
      kind: 'building',
      type: 'yard',
      tx: canyonYard.tx,
      tz: canyonYard.tz,
    });
  }
  if (citTurret1) {
    enemyPlacements.push({
      sectorId: 'sec_canyon_citadel',
      kind: 'building',
      type: 'turret',
      tx: citTurret1.tx,
      tz: citTurret1.tz,
    });
  }
  if (citTurret2) {
    enemyPlacements.push({
      sectorId: 'sec_canyon_citadel',
      kind: 'building',
      type: 'turret',
      tx: citTurret2.tx,
      tz: citTurret2.tz,
    });
  }
  if (citSam) {
    enemyPlacements.push({
      sectorId: 'sec_canyon_citadel',
      kind: 'building',
      type: 'sam',
      tx: citSam.tx,
      tz: citSam.tz,
    });
  }
  const leviathanSpot = findCleanWalkTile(ctx, sc192(116), sc192(72));
  enemyPlacements.push(
    {
      id: 'cp_boss_leviathan',
      sectorId: 'sec_canyon_citadel',
      kind: 'unit',
      type: 'leviathan',
      tx: leviathanSpot.tx,
      tz: leviathanSpot.tz,
      role: 'boss',
    },
    {
      sectorId: 'sec_canyon_citadel',
      kind: 'unit',
      type: 'tank',
      tx: sc192(122),
      tz: sc192(64),
      role: 'reserve',
    },
    {
      sectorId: 'sec_canyon_citadel',
      kind: 'unit',
      type: 'tank',
      tx: sc192(122),
      tz: sc192(80),
      role: 'reserve',
    }
  );

  const gantryLm = (map.techLandmarks || []).find((l) => l.type === 'nano_gantry');
  const skydropLm = (map.techLandmarks || []).find((l) => l.type === 'skydrop_pad');
  const midLandmarkIds = [gantryLm?.id, skydropLm?.id].filter((v): v is string => Boolean(v));

  const cp1 = findCleanWalkTile(ctx, sc192(48), sc192(42));
  const cp2 = findCleanWalkTile(ctx, gantryLm ? gantryLm.tx : sc192(74), gantryLm ? gantryLm.tz : sc192(54));
  const cp3 = findCleanWalkTile(ctx, sc192(98), sc192(54));
  const checkpoints: Array<Partial<GauntletCheckpoint>> = [
    {
      id: 'cp_high_ridge',
      label: 'North Ridge Overlook',
      tx: cp1.tx,
      tz: cp1.tz,
      radius: 10,
      sectorId: 'sec_canyon_gate',
      reinforcementType: 'combined_arms',
      grantNanoKit: true,
    },
    {
      id: 'cp_canyon_gantry',
      label: 'Mid-Canyon Depot',
      tx: cp2.tx,
      tz: cp2.tz,
      radius: 10,
      sectorId: 'sec_cryo_gorge',
      reinforcementType: 'heavy_breacher',
      grantNanoKit: true,
    },
    {
      id: 'cp_citadel_ascent',
      label: 'Citadel Ascent',
      tx: cp3.tx,
      tz: cp3.tz,
      radius: 10,
      sectorId: 'sec_citadel_ramparts',
      reinforcementType: 'combined_arms',
      grantNanoKit: true,
    },
  ];

  const objectives: Array<Partial<GauntletObjective>> = [
    {
      id: 'obj_claim_canyon_landmarks',
      label: 'Claim Mid-Canyon Nano-Gantry & Skydrop Pad',
      desc: 'Secure the mid-canyon Nano-Gantry and Skydrop Pad to sustain your strike force.',
      priority: 'primary',
      kind: 'capture',
      sectorId: 'sec_cryo_gorge',
      tx: s2Center.tx,
      tz: s2Center.tz,
      radius: 36,
      targetLandmarkIds: midLandmarkIds,
    },
    {
      id: 'obj_defeat_leviathan',
      label: 'Defeat Guarding Leviathan',
      desc: 'Destroy the boss Leviathan guarding the Canyon Citadel plateau.',
      priority: 'primary',
      kind: 'destroy',
      sectorId: 'sec_canyon_citadel',
      tx: leviathanSpot.tx,
      tz: leviathanSpot.tz,
      radius: 32,
      targetUnitTypes: ['leviathan'],
    },
    {
      id: 'obj_destroy_canyon_citadel',
      label: 'Destroy Canyon Citadel',
      desc: 'Demolish the fortified Canyon Citadel command hub.',
      priority: 'primary',
      kind: 'destroy',
      sectorId: 'sec_canyon_citadel',
      tx: canyonYard ? canyonYard.cx : s4Center.tx,
      tz: canyonYard ? canyonYard.cz : s4Center.tz,
      radius: 26,
      targetBuildingType: 'yard',
    },
    {
      id: 'obj_blackout_ramparts',
      label: 'Cut Citadel Rampart Power',
      desc: 'Destroy or capture the Citadel Ramparts substation to black out its Obelisks & Aegis Dome.',
      priority: 'secondary',
      kind: 'blackout',
      sectorId: 'sec_citadel_ramparts',
      tx: rampPwr ? rampPwr.cx : s3Center.tx,
      tz: rampPwr ? rampPwr.cz : s3Center.tz,
      radius: 22,
      targetBuildingType: 'power',
    },
  ];

  const c1 = findCleanWalkTile(ctx, sc192(68), sc192(38));
  const c2 = findCleanWalkTile(ctx, sc192(68), sc192(106));
  const caches: GauntletCacheSpawnDef[] = [
    { kind: 'nano_kit', tx: c1.tx, tz: c1.tz, sectorId: 'sec_cryo_gorge' },
    { kind: 'combat_chip', tx: c2.tx, tz: c2.tz, sectorId: 'sec_cryo_gorge' },
  ];

  return {
    operationId: 'gauntlet_cryo_pass',
    sectors,
    patrolRoutes,
    enemyPlacements,
    objectives,
    checkpoints,
    caches,
    medalThresholds: {
      goldMaxTimeSec: 450,
      silverMaxTimeSec: 780,
      goldMinPreservationPct: 70,
      silverMinPreservationPct: 40,
      goldMinSecondaryPct: 100,
      silverMinSecondaryPct: 0,
    },
  };
}

function buildCausewayScript(map: GameMapLike): GauntletScript {
  const ctx = buildScriptPlacementCtx(map);
  const s1Center = findCleanWalkTile(ctx, sc192(28), sc192(44));
  const s2Center = findCleanWalkTile(ctx, sc192(77), sc192(84));
  const s3Center = findCleanWalkTile(ctx, sc192(120), sc192(108));
  const s4Center = findCleanWalkTile(ctx, sc192(120), sc192(30));

  const sectors: GauntletSectorDef[] = [
    {
      id: 'sec_nw_relay_island',
      label: 'NW Relay Atoll',
      tx: s1Center.tx,
      tz: s1Center.tz,
      radius: 32,
      leashRadius: 40,
      alarmDurationSec: 4.0,
    },
    {
      id: 'sec_central_vault_atoll',
      label: 'Mid-Sea Vault Atoll',
      tx: s2Center.tx,
      tz: s2Center.tz,
      radius: 36,
      leashRadius: 44,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_se_relay_island',
      label: 'SE Relay Shoal',
      tx: s3Center.tx,
      tz: s3Center.tz,
      radius: 32,
      leashRadius: 40,
      alarmDurationSec: 4.5,
    },
    {
      id: 'sec_catalyst_bastion',
      label: 'Catalyst Cannon Bastion',
      tx: s4Center.tx,
      tz: s4Center.tz,
      radius: 38,
      leashRadius: 46,
      alarmDurationSec: 5.0,
    },
  ];

  const enemyPlacements: GauntletEnemyPlacementDef[] = [];
  const patrolRoutes: GauntletPatrolRouteDef[] = [];

  // NW Relay Island: Skimmer flanking target + Sleeper + Turret
  const nwTurret = placeScriptBuilding(ctx, sc192(32), sc192(38), 'turret');
  const nwSleeper = placeScriptBuilding(ctx, sc192(24), sc192(60), 'sleeper');
  if (nwTurret) {
    enemyPlacements.push({
      sectorId: 'sec_nw_relay_island',
      kind: 'building',
      type: 'turret',
      tx: nwTurret.tx,
      tz: nwTurret.tz,
    });
  }
  if (nwSleeper) {
    enemyPlacements.push({
      sectorId: 'sec_nw_relay_island',
      kind: 'sleeper',
      type: 'sleeper',
      tx: nwSleeper.tx,
      tz: nwSleeper.tz,
    });
  }
  const pNwA = findCleanWalkTile(ctx, sc192(22), sc192(34));
  const pNwB = findCleanWalkTile(ctx, sc192(36), sc192(34));
  patrolRoutes.push({
    id: 'route_nw_atoll',
    sectorId: 'sec_nw_relay_island',
    leashRadius: 38,
    points: [
      { tx: pNwA.tx, tz: pNwA.tz },
      { tx: pNwB.tx, tz: pNwB.tz },
    ],
  });
  enemyPlacements.push({
    sectorId: 'sec_nw_relay_island',
    kind: 'unit',
    type: 'skimmer',
    tx: pNwA.tx,
    tz: pNwA.tz,
    role: 'patrol',
    patrolRouteId: 'route_nw_atoll',
  });

  // Central Mid-Sea Vault Atoll: Power substation ('catalyst_bastion_grid'), Sleepers, Garrison, Patrol
  const midPwr = placeScriptBuilding(ctx, sc192(78), sc192(68), 'power');
  if (midPwr) {
    enemyPlacements.push({
      id: 'cw_midsea_power',
      sectorId: 'sec_central_vault_atoll',
      kind: 'building',
      type: 'power',
      tx: midPwr.tx,
      tz: midPwr.tz,
      powerTag: 'catalyst_bastion_grid',
    });
  }
  const midSleeper1 = placeScriptBuilding(ctx, sc192(68), sc192(100), 'sleeper');
  const midSleeper2 = placeScriptBuilding(ctx, sc192(84), sc192(64), 'sleeper');
  if (midSleeper1) {
    enemyPlacements.push({
      sectorId: 'sec_central_vault_atoll',
      kind: 'sleeper',
      type: 'sleeper',
      tx: midSleeper1.tx,
      tz: midSleeper1.tz,
    });
  }
  if (midSleeper2) {
    enemyPlacements.push({
      sectorId: 'sec_central_vault_atoll',
      kind: 'sleeper',
      type: 'sleeper',
      tx: midSleeper2.tx,
      tz: midSleeper2.tz,
    });
  }
  const garrisons = map.garrisons || [];
  if (garrisons[1]) {
    enemyPlacements.push({
      sectorId: 'sec_central_vault_atoll',
      kind: 'garrison_unit',
      type: 'rocket',
      tx: garrisons[1].tx,
      tz: garrisons[1].tz,
      garrisonId: garrisons[1].id,
    });
  }
  const pMidA = findCleanWalkTile(ctx, sc192(70), sc192(84));
  const pMidB = findCleanWalkTile(ctx, sc192(84), sc192(84));
  const pMidC = findCleanWalkTile(ctx, sc192(84), sc192(100));
  patrolRoutes.push({
    id: 'route_midsea_atoll',
    sectorId: 'sec_central_vault_atoll',
    leashRadius: 42,
    points: [
      { tx: pMidA.tx, tz: pMidA.tz },
      { tx: pMidB.tx, tz: pMidB.tz },
      { tx: pMidC.tx, tz: pMidC.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_central_vault_atoll',
      kind: 'unit',
      type: 'tank',
      tx: pMidA.tx,
      tz: pMidA.tz,
      role: 'patrol',
      patrolRouteId: 'route_midsea_atoll',
    },
    {
      sectorId: 'sec_central_vault_atoll',
      kind: 'unit',
      type: 'flamer',
      tx: pMidC.tx,
      tz: pMidC.tz,
      role: 'reserve',
    }
  );

  // SE Relay Shoal: Second power substation + Skimmer/Droid guards
  const sePwr = placeScriptBuilding(ctx, sc192(122), sc192(102), 'power');
  const seTurret = placeScriptBuilding(ctx, sc192(114), sc192(112), 'turret');
  if (sePwr) {
    enemyPlacements.push({
      id: 'cw_se_power',
      sectorId: 'sec_se_relay_island',
      kind: 'building',
      type: 'power',
      tx: sePwr.tx,
      tz: sePwr.tz,
      powerTag: 'catalyst_bastion_grid',
    });
  }
  if (seTurret) {
    enemyPlacements.push({
      sectorId: 'sec_se_relay_island',
      kind: 'building',
      type: 'turret',
      tx: seTurret.tx,
      tz: seTurret.tz,
    });
  }
  enemyPlacements.push({
    sectorId: 'sec_se_relay_island',
    kind: 'unit',
    type: 'skimmer',
    tx: sc192(124),
    tz: sc192(112),
    role: 'garrison',
  });

  // NE Catalyst Bastion Island: Fortified Catalyst Cannon Array (2x superweapon + obelisk + aegis_dome + sam + sleeper)
  const cat1 = placeScriptBuilding(ctx, sc192(116), sc192(24), 'superweapon');
  const cat2 = placeScriptBuilding(ctx, sc192(126), sc192(32), 'superweapon');
  const catOb1 = placeScriptBuilding(ctx, sc192(112), sc192(36), 'obelisk');
  const catOb2 = placeScriptBuilding(ctx, sc192(124), sc192(42), 'obelisk');
  const catDome = placeScriptBuilding(ctx, sc192(120), sc192(30), 'aegis_dome');
  const catSam = placeScriptBuilding(ctx, sc192(114), sc192(18), 'sam');
  const catSleeper = placeScriptBuilding(ctx, sc192(118), sc192(48), 'sleeper');
  for (const [idTag, bType, pos, linked] of [
    ['cw_catalyst_1', 'superweapon', cat1, false],
    ['cw_catalyst_2', 'superweapon', cat2, false],
    ['cw_cat_ob1', 'obelisk', catOb1, true],
    ['cw_cat_ob2', 'obelisk', catOb2, true],
    ['cw_cat_dome', 'aegis_dome', catDome, true],
    ['cw_cat_sam', 'sam', catSam, true],
  ] as const) {
    if (pos) {
      enemyPlacements.push({
        id: idTag,
        sectorId: 'sec_catalyst_bastion',
        kind: 'building',
        type: bType,
        tx: pos.tx,
        tz: pos.tz,
        ...(linked ? { linkedPowerTag: 'catalyst_bastion_grid' } : {}),
      });
    }
  }
  if (catSleeper) {
    enemyPlacements.push({
      sectorId: 'sec_catalyst_bastion',
      kind: 'sleeper',
      type: 'sleeper',
      tx: catSleeper.tx,
      tz: catSleeper.tz,
    });
  }

  const pNeA = findCleanWalkTile(ctx, sc192(112), sc192(42));
  const pNeB = findCleanWalkTile(ctx, sc192(128), sc192(42));
  patrolRoutes.push({
    id: 'route_catalyst_bastion',
    sectorId: 'sec_catalyst_bastion',
    leashRadius: 44,
    points: [
      { tx: pNeA.tx, tz: pNeA.tz },
      { tx: pNeB.tx, tz: pNeB.tz },
    ],
  });
  enemyPlacements.push(
    {
      sectorId: 'sec_catalyst_bastion',
      kind: 'unit',
      type: 'tank',
      tx: pNeA.tx,
      tz: pNeA.tz,
      role: 'patrol',
      patrolRouteId: 'route_catalyst_bastion',
    },
    {
      sectorId: 'sec_catalyst_bastion',
      kind: 'unit',
      type: 'railgun',
      tx: sc192(124),
      tz: sc192(24),
      role: 'boss',
    }
  );

  // Two blown Holo-Bridges (SW->Central and Central->NE) for Sappers to repair
  const blownSwCentral = nearestBridgeIdNear(map, sc192(54), sc192(104));
  const blownCentralNe = nearestBridgeIdNear(map, sc192(98), sc192(62));
  const blownBridgeIds = [blownSwCentral, blownCentralNe].filter((v): v is string => Boolean(v));

  const cp1 = findCleanWalkTile(ctx, sc192(28), sc192(66));
  const cp2 = findCleanWalkTile(ctx, sc192(76), sc192(94));
  const cp3 = findCleanWalkTile(ctx, sc192(120), sc192(92));
  const checkpoints: Array<Partial<GauntletCheckpoint>> = [
    {
      id: 'cp_nw_causeway',
      label: 'NW Causeway Landing',
      tx: cp1.tx,
      tz: cp1.tz,
      radius: 10,
      sectorId: 'sec_nw_relay_island',
      reinforcementType: 'specops',
      grantNanoKit: true,
    },
    {
      id: 'cp_central_atoll',
      label: 'Mid-Sea Vault Atoll',
      tx: cp2.tx,
      tz: cp2.tz,
      radius: 10,
      sectorId: 'sec_central_vault_atoll',
      reinforcementType: 'combined_arms',
      grantNanoKit: true,
    },
    {
      id: 'cp_se_shoal',
      label: 'SE Staging Shoal',
      tx: cp3.tx,
      tz: cp3.tz,
      radius: 10,
      sectorId: 'sec_se_relay_island',
      reinforcementType: 'heavy_breacher',
      grantNanoKit: true,
    },
  ];

  // Primary: demolish Catalyst Cannon array (`superweapon`) + capture island Salvage Relays
  const skydropLm = (map.techLandmarks || []).find((l) => l.type === 'skydrop_pad');
  const objectives: Array<Partial<GauntletObjective>> = [
    {
      id: 'obj_demolish_catalyst_array',
      label: 'Demolish Catalyst Cannon Array',
      desc: 'Destroy both fortified Catalyst Cannons on the NE Bastion Island.',
      priority: 'primary',
      kind: 'destroy',
      sectorId: 'sec_catalyst_bastion',
      tx: s4Center.tx,
      tz: s4Center.tz,
      radius: 34,
      targetBuildingType: 'superweapon',
    },
    {
      id: 'obj_flank_island_relays',
      label: 'Secure Island Salvage Relays',
      desc: 'Capture at least 2 island Salvage Relays with Skimmers or ground squads.',
      priority: 'primary',
      kind: 'capture',
      requireAll: false,
      targetCount: 2,
      targetSalvageIds: (map.salvageNodes || []).map((_, idx) => idx + 1),
    },
    {
      id: 'obj_blackout_catalyst_grid',
      label: 'Black Out Bastion Defense Grid',
      desc: 'Neutralize the Mid-Sea and SE substations powering the Catalyst Bastion Obelisks & Aegis Dome.',
      priority: 'secondary',
      kind: 'blackout',
      tx: sc192(98),
      tz: sc192(86),
      radius: 90,
      targetBuildingType: 'power',
    },
  ];
  if (skydropLm) {
    objectives.push({
      id: 'obj_claim_causeway_skydrop',
      label: 'Claim Mid-Sea Skydrop Pad',
      priority: 'secondary',
      kind: 'capture',
      tx: skydropLm.tx,
      tz: skydropLm.tz,
      radius: 12,
      targetLandmarkIds: [skydropLm.id],
    });
  }

  // Mid-sea Vault caches (`nano_kit`, `combat_chip`, `droid_squad`)
  const cNano = findCleanWalkTile(ctx, sc192(68), sc192(76));
  const cChip = findCleanWalkTile(ctx, sc192(84), sc192(92));
  const cDroid = findCleanWalkTile(ctx, sc192(34), sc192(28));
  const caches: GauntletCacheSpawnDef[] = [
    { kind: 'nano_kit', tx: cNano.tx, tz: cNano.tz, sectorId: 'sec_central_vault_atoll' },
    { kind: 'combat_chip', tx: cChip.tx, tz: cChip.tz, sectorId: 'sec_central_vault_atoll' },
    { kind: 'droid_squad', tx: cDroid.tx, tz: cDroid.tz, sectorId: 'sec_nw_relay_island' },
  ];

  return {
    operationId: 'gauntlet_causeway',
    sectors,
    patrolRoutes,
    enemyPlacements,
    objectives,
    checkpoints,
    caches,
    blownBridgeIds,
    medalThresholds: {
      goldMaxTimeSec: 480,
      silverMaxTimeSec: 840,
      goldMinPreservationPct: 70,
      silverMinPreservationPct: 40,
      goldMinSecondaryPct: 100,
      silverMinSecondaryPct: 0,
    },
  };
}

export function attachGauntletScript(map: GameMapLike): void {
  if (map.id === 'gauntlet_blackout') {
    map.gauntletScript = buildBlackoutScript(map);
  } else if (map.id === 'gauntlet_cryo_pass') {
    map.gauntletScript = buildCryoPassScript(map);
  } else if (map.id === 'gauntlet_causeway') {
    map.gauntletScript = buildCausewayScript(map);
  }
}
