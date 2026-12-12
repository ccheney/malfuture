import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/mapGen.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import {
  handleDisasterAdaptations,
  handleDoomsdayIncomingStrikes,
  handleGarrisonEjectAndFilter,
  handleInteractiveMapPlays,
  handleOrbitalCrashEvacuation,
  isGarrisonEligibleInfantry,
  pickOffensiveDropTarget,
  type MapTacticsPerceptionLike,
  type MapTacticsSimLike,
} from '../src/game/ai/mapTactics.js';
import {
  getDoomsdayNonShieldAdjustments,
  getSiegeProtocolDirective,
  pickNomadicBuildingToSellForCap,
  runTacticalGauntletAllyStep,
  shouldNomadicRelocateProactively,
  type ModeAdapterSimLike,
} from '../src/game/ai/modeAdapters.js';
import type { AIBuildingState, AIUnitState, KnownEnemyBuilding, KnownEnemyUnit } from '../src/game/ai/perception.js';

function makeUnit(overrides: Partial<AIUnitState> & { id: number; type: string }): AIUnitState {
  return {
    team: 1,
    x: 40,
    z: 40,
    hp: 100,
    maxHp: 100,
    state: 'IDLE',
    ...overrides,
  };
}

function makeBuilding(overrides: Partial<AIBuildingState> & { id: number; type: string }): AIBuildingState {
  return {
    team: 1,
    x: 30,
    z: 30,
    tx: 15,
    tz: 15,
    w: 2,
    h: 2,
    hp: 500,
    maxHp: 500,
    buildProgress: 1.0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. AIInfluenceMap — High Ground & FoW-gated Vitrix Turf
// ---------------------------------------------------------------------------

test('flank geometry follows the yard, target and world scale while harvester bonuses stay live', () => {
  const map = new AIInfluenceMap(360);
  const yard = makeBuilding({ id: 1, type: 'yard' });
  const target = { x: 290, z: 290, tx: 145, tz: 145, likelihood: 1, explored: true, confirmed: true, kind: 'base' };
  const harvester: KnownEnemyUnit = {
    id: 2,
    type: 'harvester',
    team: 2,
    x: 185,
    z: 65,
    flying: false,
    movementClass: 'ground',
    lastSeen: 0,
    threatValue: 0,
    hpEst: 100,
    maxHp: 100,
    isHarvester: true,
  };
  const score = (grid: AIInfluenceMap) => {
    grid._walkable.fill(1);
    grid.flankCorridor.fill(0);
    grid._populateFlankLayer(null, 1, { inferredEnemyBases: [target] }, [yard], [harvester]);
    return grid.flankCorridor;
  };
  const check = () => assert.deepEqual(score(map), score(new AIInfluenceMap(map.worldSize)));
  check();
  const idx = 6 * map.gridSize + 14; // Centre (145, 65) is exactly 40 from the harvester.
  const withBonus = map.flankCorridor[idx];
  harvester.x += 0.01;
  check();
  assert.ok(map.flankCorridor[idx] < withBonus);
  target.z = 160;
  check();
  yard.x = 180;
  check();
  map.worldSize = 192;
  check();
});

test('AIInfluenceMap caches static highGround layer and respects explored FoW in findHighGroundNear & findBestVitrixTurfSpot', () => {
  const worldSize = MAP_SIZE * TILE_SIZE;
  const ridgeX = 64;
  const ridgeZ = 64;
  const farRidgeX = 180;
  const farRidgeZ = 180;

  const biomes = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(BIOME.DIRT);
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  const crystalAmount = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const crystalVariant = new Uint8Array(MAP_SIZE * MAP_SIZE);

  // Place explored Vitrix near (50, 50) and unexplored Vitrix at (200, 200)
  const expTx = Math.floor(50 / TILE_SIZE);
  const expTz = Math.floor(50 / TILE_SIZE);
  crystalAmount[expTz * MAP_SIZE + expTx] = 100;
  crystalVariant[expTz * MAP_SIZE + expTx] = 1;

  const unexpTx = Math.floor(200 / TILE_SIZE);
  const unexpTz = Math.floor(200 / TILE_SIZE);
  crystalAmount[unexpTz * MAP_SIZE + unexpTx] = 100;
  crystalVariant[unexpTz * MAP_SIZE + unexpTx] = 3;

  const mockMap = {
    size: MAP_SIZE,
    biomes,
    walkGrid,
    getHeightAtWorld(wx: number, wz: number): number {
      if (Math.hypot(wx - ridgeX, wz - ridgeZ) <= 9) return 2.4;
      if (Math.hypot(wx - farRidgeX, wz - farRidgeZ) <= 9) return 3.2;
      return 0.0;
    },
  };

  const exploredFog = {
    isWorldExplored: (wx: number, wz: number) => wx < 120 && wz < 120,
    isExplored: (tx: number, tz: number) => tx * TILE_SIZE < 120 && tz * TILE_SIZE < 120,
  };

  const imap = new AIInfluenceMap(worldSize);
  const sim = {
    time: 10,
    map: mockMap,
    crystalSim: { amount: crystalAmount, variant: crystalVariant },
  } as unknown as Parameters<AIInfluenceMap['update']>[0];

  imap.update(sim, 1, { fog: exploredFog, myUnits: [], myBuildings: [] }, true);

  // Ridge cell scores > 0, flat lowland scores 0
  assert.ok(imap.sample('highGround', ridgeX, ridgeZ) >= 1.0, 'expected ridge to have positive highGround score');
  assert.equal(imap.sample('highGround', 20, 20), 0, 'expected flat lowland to have 0 highGround score');

  // findHighGroundNear finds the explored ridge
  const hgSpot = imap.findHighGroundNear(56, 56, 0, 30, 8.0);
  assert.ok(hgSpot !== null, 'expected explored high ground near (56, 56)');
  assert.ok(Math.hypot(hgSpot.wx - ridgeX, hgSpot.wz - ridgeZ) <= 12, 'expected high ground spot on ridge');

  // Unexplored high ground is strictly filtered out by FoW
  const unexpHg = imap.findHighGroundNear(farRidgeX, farRidgeZ, 0, 20, 8.0);
  assert.equal(unexpHg, null, 'unexplored high ground must not be leaked by findHighGroundNear');

  // Vitrix turf helper finds explored Vitrix and strictly ignores unexplored Vitrix
  const turfSpot = imap.findBestVitrixTurfSpot(52, 52, 24, 8.0);
  assert.ok(turfSpot !== null, 'expected explored Vitrix turf spot');
  assert.ok(turfSpot.vitrixDensity > 0);
  assert.ok(Math.hypot(turfSpot.wx - 50, turfSpot.wz - 50) <= 10);

  const unexpTurf = imap.findBestVitrixTurfSpot(200, 200, 20, 8.0);
  assert.equal(unexpTurf, null, 'unexplored Vitrix turf must never be leaked');
});

// ---------------------------------------------------------------------------
// 2. Orbital Crash Evacuation (wx/wz NaN fix)
// ---------------------------------------------------------------------------

test('handleOrbitalCrashEvacuation reads wx/wz and evacuates units outside radius + 6 during warning & impact', () => {
  const moves: Array<{ ids: number[]; x: number; z: number }> = [];
  const sim: MapTacticsSimLike = {
    map: { size: MAP_SIZE },
    disasters: {
      activeDisaster: {
        type: 'orbital_crash',
        phase: 'warning',
        wx: 100,
        wz: 100,
        radius: 16,
      },
    },
    issueMove: (ids, x, z) => {
      moves.push({ ids, x, z });
    },
  };

  const units: AIUnitState[] = [
    makeUnit({ id: 1, type: 'tank', x: 104, z: 100 }), // inside radius + 6 (22)
    makeUnit({ id: 2, type: 'droid', x: 100, z: 100 }), // directly on ground zero (d === 0)
    makeUnit({ id: 3, type: 'tank', x: 150, z: 150 }), // safely outside
  ];

  const res = handleOrbitalCrashEvacuation(sim, units);
  assert.equal(res.evacuatedCount, 2);
  assert.deepEqual(res.evacuatedIds, [1, 2]);
  assert.equal(moves.length, 2);
  for (const m of moves) {
    assert.ok(Number.isFinite(m.x) && Number.isFinite(m.z), 'escape coordinates must be finite');
    const distFromBlast = Math.hypot(m.x - 100, m.z - 100);
    assert.ok(distFromBlast > 22, `expected unit moved beyond radius+6 (22), got ${distFromBlast}`);
  }

  // Also works during 'impact' phase
  moves.length = 0;
  sim.disasters!.activeDisaster!.phase = 'impact';
  const impactRes = handleOrbitalCrashEvacuation(sim, [units[0]]);
  assert.equal(impactRes.evacuatedCount, 1);
  assert.equal(moves.length, 1);
});

// ---------------------------------------------------------------------------
// 3. Doomsday Incoming Threat Strikes (Lockdown + Unit Scatter)
// ---------------------------------------------------------------------------

test('handleDoomsdayIncomingStrikes triggers Lockdown on targeted Yard/Tech and scatters nearby units', () => {
  const commands: Array<{ team: number; cmd: string; payload: Record<string, unknown> }> = [];
  const moves: Array<{ ids: number[]; x: number; z: number }> = [];

  const sim: MapTacticsSimLike = {
    map: { size: MAP_SIZE },
    executeNetCommand: (team, cmd, payload = {}) => {
      commands.push({ team, cmd, payload });
      return true;
    },
    issueMove: (ids, x, z) => {
      moves.push({ ids, x, z });
    },
  };

  const myBuildings: AIBuildingState[] = [
    makeBuilding({ id: 10, type: 'yard', x: 80, z: 80, w: 4, h: 4 }),
    makeBuilding({ id: 11, type: 'power', x: 83, z: 81, w: 2, h: 2 }),
    makeBuilding({ id: 12, type: 'refinery', x: 180, z: 180, w: 3, h: 3 }), // far from strike
  ];
  const myUnits: AIUnitState[] = [
    makeUnit({ id: 101, type: 'tank', x: 82, z: 80 }),
    makeUnit({ id: 102, type: 'harvester', x: 78, z: 82 }),
    makeUnit({ id: 103, type: 'droid', x: 140, z: 140 }), // safe
  ];

  const res = handleDoomsdayIncomingStrikes(sim, 1, myBuildings, myUnits, [
    { id: 7, team: 0, x: 81, z: 80, delayRemaining: 2.2 },
  ]);

  assert.equal(commands[0]?.cmd, 'triggerLockdown');
  assert.equal(commands[0]?.payload.buildingId, 10, 'Yard should be locked down first');
  assert.ok(res.lockedDownBuildingIds.includes(10));
  assert.ok(!res.lockedDownBuildingIds.includes(12), 'distant refinery should not be locked down');

  assert.deepEqual(res.scatteredUnitIds, [101, 102]);
  assert.equal(moves.length, 2);
  for (const m of moves) {
    assert.ok(Math.hypot(m.x - 81, m.z - 80) >= 12, 'scattered units must leave blast zone');
  }
});

// ---------------------------------------------------------------------------
// 4. Ion Storm & Acid Seep Surge Adaptations
// ---------------------------------------------------------------------------

test('handleDisasterAdaptations suppresses air dives in Ion Storm, evacuates non-Chitin in Acid Surge, and boosts Chitin', () => {
  const moves: Array<{ ids: number[]; x: number; z: number }> = [];
  const biomes = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(BIOME.DIRT);
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  // Mark (60, 60) as SEEP and (76, 60) as elevated high ground
  const seepTx = Math.floor(60 / TILE_SIZE);
  const seepTz = Math.floor(60 / TILE_SIZE);
  biomes[seepTz * MAP_SIZE + seepTx] = BIOME.SEEP;

  const sim: MapTacticsSimLike = {
    time: 120,
    map: {
      size: MAP_SIZE,
      biomes,
      walkGrid,
      getHeightAtWorld: (wx, wz) => (Math.hypot(wx - 76, wz - 60) <= 8 ? 2.6 : -0.5),
    },
    disasters: { ionStormActive: true, acidSurgeActive: false },
    issueMove: (ids, x, z) => moves.push({ ids, x, z }),
  };

  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(sim as unknown as Parameters<AIInfluenceMap['update']>[0], 1, { myBuildings: [], myUnits: [] }, true);

  const snap: MapTacticsPerceptionLike = {
    ionStormActive: true,
    acidSurgeActive: false,
    myBuildings: [makeBuilding({ id: 1, type: 'yard', x: 30, z: 30 })],
  };

  const units: AIUnitState[] = [
    makeUnit({ id: 201, type: 'gunship', x: 110, z: 110, flying: true }), // deep dive
    makeUnit({ id: 202, type: 'tank', x: 60, z: 60, state: 'IDLE' }), // on seep tile
  ];

  // Ion Storm recalls distant gunship & sets suppressAirDive
  const ionRes = handleDisasterAdaptations(sim, 1, 'ironbloom', units, snap, imap);
  assert.equal(ionRes.suppressAirDive, true);
  assert.deepEqual(ionRes.recalledAirIds, [201]);

  // Acid Surge moves non-Chitin tank off seep onto nearby high ground
  moves.length = 0;
  const acidSnap: MapTacticsPerceptionLike = {
    ...snap,
    ionStormActive: false,
    acidSurgeActive: true,
  };
  const acidRes = handleDisasterAdaptations(sim, 1, 'ironbloom', units, acidSnap, imap);
  assert.equal(acidRes.chitinSurgeBoost, false);
  assert.deepEqual(acidRes.evacuatedAcidUnitIds, [202]);
  assert.equal(moves.length, 1);
  assert.ok(Math.hypot(moves[0].x - 76, moves[0].z - 60) <= 12, 'expected evacuation to nearby high ground');

  // Acid Surge for Chitin returns chitinSurgeBoost=true and does NOT evacuate
  moves.length = 0;
  const chitinRes = handleDisasterAdaptations(sim, 1, 'chitin', units, acidSnap, imap);
  assert.equal(chitinRes.chitinSurgeBoost, true);
  assert.equal(chitinRes.evacuatedAcidUnitIds.length, 0);
  assert.equal(moves.length, 0);
});

// ---------------------------------------------------------------------------
// 5. Garrison Eligibility Filter & Ungarrison Ejection
// ---------------------------------------------------------------------------

test('isGarrisonEligibleInfantry rejects purge and handleGarrisonEjectAndFilter ungarrisons on low HP, flamer threat, and crisis', () => {
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 1, type: 'droid' })), true);
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 2, type: 'rocket' })), true);
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 3, type: 'purge' })), false);
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 4, type: 'engineer' })), false);
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 5, type: 'tank' })), false);
  assert.equal(isGarrisonEligibleInfantry(makeUnit({ id: 6, type: 'droid', hasRelicId: 2 })), false);

  const ejectedCalls: Array<{ cmd: string; payload: Record<string, unknown> }> = [];
  const sim: MapTacticsSimLike = {
    time: 200,
    executeNetCommand: (_team, cmd, payload = {}) => {
      ejectedCalls.push({ cmd, payload });
      return true;
    },
  };

  const enemyMap = new Map<number, KnownEnemyUnit>([
    [
      90,
      {
        id: 90,
        type: 'flamer',
        team: 0,
        x: 92,
        z: 90,
        flying: false,
        movementClass: 'ground',
        lastSeen: 200,
        threatValue: 2.8,
        hpEst: 200,
        maxHp: 200,
        isHarvester: false,
      },
    ],
  ]);

  const snap: MapTacticsPerceptionLike = {
    time: 200,
    myBuildings: [makeBuilding({ id: 1, type: 'yard', x: 30, z: 30 })],
    knownEnemyUnits: enemyMap,
    knownGarrisons: [
      {
        id: 'g_lowhp',
        type: 'bunker',
        x: 45,
        z: 45,
        owner: 1,
        occupantCount: 2,
        maxOccupants: 4,
        hp: 90,
        maxHp: 400,
        destroyed: false,
        lastSeen: 200,
      },
      {
        id: 'g_flamer',
        type: 'bunker',
        x: 86,
        z: 90,
        owner: 1,
        occupantCount: 2,
        maxOccupants: 4,
        hp: 400,
        maxHp: 400,
        destroyed: false,
        lastSeen: 200,
      },
      {
        id: 'g_crisis',
        type: 'fortified_ruin',
        x: 130,
        z: 130,
        owner: 1,
        occupantCount: 3,
        maxOccupants: 4,
        hp: 400,
        maxHp: 400,
        destroyed: false,
        lastSeen: 200,
      },
    ],
  };

  const res = handleGarrisonEjectAndFilter(
    sim,
    1,
    [makeUnit({ id: 1, type: 'droid' }), makeUnit({ id: 2, type: 'purge' })],
    snap,
    'mobilize'
  );

  assert.equal(res.eligibleInfantry.length, 1);
  assert.equal(res.eligibleInfantry[0].type, 'droid');
  assert.deepEqual(res.ejectedGarrisonIds, ['g_lowhp', 'g_flamer', 'g_crisis']);
  assert.equal(ejectedCalls.length, 3);
  assert.equal(ejectedCalls[0].cmd, 'ungarrison');
  assert.equal(ejectedCalls[0].payload.strongpointId, 'g_lowhp');
  assert.equal(ejectedCalls[0].payload.garrisonId, 'g_lowhp');
});

// ---------------------------------------------------------------------------
// 6. Interactive Map Plays (Transformer, Maglev, Decoy, GeoVent, Stealth Sweep) & Offensive Drop
// ---------------------------------------------------------------------------

test('handleInteractiveMapPlays triggers Street Transformer ambush, Maglev derail, Decoy flee, GeoVent dodge & stealth sweep', () => {
  const propAttacks: Array<{ ids: number[]; propId: number | string }> = [];
  const entityAttacks: Array<{ ids: number[]; targetId: number | string }> = [];
  const moves: Array<{ ids: number[]; x: number; z: number }> = [];

  const sim: MapTacticsSimLike = {
    time: 180,
    map: { size: MAP_SIZE },
    worldMechanics: {
      maglev: {
        active: true,
        train: { x: 150, z: 150, hp: 650, state: 'running' },
      },
    },
    issueAttackProp: (ids, propId) => {
      propAttacks.push({ ids, propId });
      return true;
    },
    executeNetCommand: (_team, cmd, payload = {}) => {
      if (cmd === 'attackTarget') {
        entityAttacks.push({ ids: payload.unitIds as number[], targetId: payload.targetId as string });
        return true;
      }
      return false;
    },
    issueMove: (ids, x, z) => moves.push({ ids, x, z }),
  };

  const enemies = new Map<number, KnownEnemyUnit>([
    [
      501,
      {
        id: 501,
        type: 'tank',
        team: 0,
        x: 62,
        z: 60,
        flying: false,
        movementClass: 'ground',
        lastSeen: 180,
        threatValue: 3.4,
        hpEst: 300,
        maxHp: 300,
        isHarvester: false,
      },
    ],
    [
      502,
      {
        id: 502,
        type: 'tank',
        team: 0,
        x: 58,
        z: 62,
        flying: false,
        movementClass: 'ground',
        lastSeen: 180,
        threatValue: 3.4,
        hpEst: 300,
        maxHp: 300,
        isHarvester: false,
      },
    ],
  ]);

  const snap: MapTacticsPerceptionLike = {
    time: 180,
    fog: { isWorldVisible: () => true, isWorldExplored: () => true },
    knownEnemyUnits: enemies,
    knownEnemyBuildings: new Map(),
    knownTransformers: [{ id: 77, x: 60, z: 60, hp: 250, maxHp: 250, destroyed: false, empRadius: 9.0, lastSeen: 180 }],
    knownWaystations: [
      { id: 'ws1', x: 140, z: 150, owner: 0, captureTeam: -1, captureProgress: 0, passCooldown: 0, lastSeen: 180 },
    ],
    knownCaches: [
      {
        id: 88,
        kind: 'voltaic_decoy',
        x: 100,
        z: 40,
        isDropPod: false,
        armed: true,
        collected: false,
        unlocked: true,
        lastSeen: 180,
      },
    ],
    knownGeoVents: [
      {
        id: 'gv1',
        x: 40,
        z: 110,
        tx: 20,
        tz: 55,
        radius: 5.0,
        suppressed: false,
        tappedByTeam: -1,
        eruptionTimer: 2.5,
        lastSeen: 180,
      },
    ],
    recentDamageEvents: [{ x: 120, z: 90, severity: 3.0, time: 179.5, entityId: 9 }],
  };

  const myUnits: AIUnitState[] = [
    // Near transformer (within 22u)
    makeUnit({ id: 1, type: 'tank', x: 75, z: 60 }),
    makeUnit({ id: 2, type: 'rocket', x: 76, z: 62 }),
    // Near Maglev train (3 units within 18u)
    makeUnit({ id: 3, type: 'tank', x: 155, z: 152 }),
    makeUnit({ id: 4, type: 'tank', x: 156, z: 148 }),
    makeUnit({ id: 5, type: 'droid', x: 148, z: 156 }),
    // Near armed voltaic decoy (within 8.5u)
    makeUnit({ id: 6, type: 'droid', x: 103, z: 40 }),
    // Idle near erupting GeoVent (within 6.0u)
    makeUnit({ id: 7, type: 'tank', x: 42, z: 110, state: 'IDLE' }),
  ];

  const res = handleInteractiveMapPlays(sim, 1, myUnits, snap, { x: 25, z: 25 }, (t) => t === 0);

  assert.deepEqual(res.transformerAmbushIds, [77]);
  assert.equal(propAttacks.length, 1);
  assert.deepEqual(propAttacks[0], { ids: [1, 2], propId: 77 });

  assert.deepEqual(res.maglevAttackUnitIds, [3, 4, 5]);
  assert.equal(entityAttacks[0]?.targetId, 'maglev:train');

  assert.deepEqual(res.decoyFleeUnitIds, [6]);
  assert.deepEqual(res.geoVentDodgeUnitIds, [7]);
  assert.equal(moves.length, 2);

  assert.deepEqual(res.stealthSweepTarget, { x: 120, z: 90, reason: 'unseen_damage' });
});

test('pickOffensiveDropTarget prioritizes base defense, then crisis breach, contested relic, and enemy backline', () => {
  const home = { x: 20, z: 20 };
  const isEnemy = (t: number) => t === 0;

  // 1. Base threat takes priority
  const defDrop = pickOffensiveDropTarget({}, null, home, { x: 26, z: 24 }, isEnemy);
  assert.equal(defDrop.reason, 'base_defense');

  // 2. Active crisis breach
  const crisisDrop = pickOffensiveDropTarget(
    {},
    { stage: 'desperation', targetPos: { x: 180, z: 180 } },
    home,
    null,
    isEnemy
  );
  assert.equal(crisisDrop.reason, 'crisis_breach');
  assert.equal(crisisDrop.x, 180);

  // 3. Contested Singularity Core
  const relicDrop = pickOffensiveDropTarget(
    {
      exposedRelics: [
        {
          id: 1,
          x: 110,
          z: 110,
          carrierId: null,
          carrierTeam: -1,
          socketBuildingId: null,
          socketTeam: -1,
          exposed: true,
          visible: true,
          cooldown: 0,
          lastSeen: 10,
        },
      ],
    },
    null,
    home,
    null,
    isEnemy
  );
  assert.equal(relicDrop.reason, 'contested_relic');
  assert.equal(relicDrop.x, 110);

  // 4. Enemy backline refinery
  const backlineBlds = new Map<number, KnownEnemyBuilding>([
    [
      50,
      {
        id: 50,
        type: 'refinery',
        team: 0,
        x: 195,
        z: 190,
        tx: 97,
        tz: 95,
        w: 3,
        h: 3,
        lastSeen: 50,
        isDefense: false,
        isProduction: false,
        isYard: false,
        hpEst: 800,
        maxHp: 800,
      },
    ],
  ]);
  const backDrop = pickOffensiveDropTarget({ knownEnemyBuildings: backlineBlds }, null, home, null, isEnemy);
  assert.equal(backDrop.reason, 'enemy_backline');
  assert.equal(backDrop.x, 195);
});

// ---------------------------------------------------------------------------
// 7. Siege Protocol Co-op AI Defender Adapter
// ---------------------------------------------------------------------------

test('Siege Protocol keeps the perimeter near the yard when a distant relay also permits construction', () => {
  const yard = makeBuilding({ id: 1, type: 'yard', tx: 78, tz: 94, x: 160, z: 192, w: 4, h: 4 });
  const solver = new AIEconomicSolver(
    {
      gameMode: 'siege_protocol',
      teams: [{}, { faction: 'ironbloom' }],
      waveSurvival: {
        getSnapshot: () => ({ wave: 1, phase: 'telegraph', activePortals: [{ id: 'west', x: 8, z: 192 }] }),
      },
      getInfluenceSources: () => [
        { tx: 80, tz: 96, radiusTiles: 22 },
        { tx: 103, tz: 69, radiusTiles: 8, kind: 'salvage' },
      ],
      canPlaceBuilding: () => true,
    },
    1
  );
  const spot = solver.findBuildSpot('turret', [yard], { myBuildings: [yard] });
  assert.ok(spot);
  const x = (spot.tx + 1) * TILE_SIZE,
    z = (spot.tz + 1) * TILE_SIZE;
  assert.ok(x < yard.x && Math.hypot(x - yard.x, z - yard.z) <= 16);
});

test('getSiegeProtocolDirective fortifies toward active portals, counters wave previews, and prioritizes Holdout Stage-3 Wonder', () => {
  const makeSiegeSim = (threatClass: string, variant: 'holdout_15' | 'endless'): ModeAdapterSimLike => ({
    gameMode: 'siege_protocol',
    map: { size: MAP_SIZE },
    siegeConfig: { variant, difficulty: 'hard', defeatRule: 'essential' },
    teams: [
      { id: 0, isHuman: true, isWaveDirector: false },
      { id: 1, isHuman: false, isWaveDirector: false },
      { id: 2, isHuman: false, isWaveDirector: true },
    ],
    waveSurvival: {
      getSnapshot: () => ({
        wave: 7,
        targetWaves: variant === 'holdout_15' ? 15 : null,
        phase: 'telegraph',
        phaseTimeLeft: 10,
        phaseDuration: 12,
        timeToNextWave: 10,
        remainingHostiles: 0,
        totalWaveHostiles: 0,
        threatClass: threatClass as 'air_emp' | 'siege' | 'armor',
        waveFaction: 'aurelia',
        isBossWave: false,
        activePortals: [{ id: 'p_north', name: 'North Breach', tx: 55, tz: 10, x: 110, z: 20 }],
        compositionPreview:
          threatClass === 'electronic_air'
            ? [
                { unitType: 'gunship', count: 4 },
                { unitType: 'empwalker', count: 2 },
              ]
            : threatClass === 'heavy_siege'
              ? [
                  { unitType: 'siege', count: 3 },
                  { unitType: 'railgun', count: 2 },
                ]
              : [{ unitType: 'tank', count: 4 }],
        activeEvent: null,
        score: 0,
        ledger: {
          totalScore: 0,
          wavesCleared: 6,
          kills: 40,
          bossesDestroyed: 0,
          earlyClearBonus: 0,
          wreckageReclaimed: 0,
          survivalTimeSec: 300,
          perTeam: {},
        },
      }),
    },
  });

  const snap = { myBuildings: [makeBuilding({ id: 1, type: 'yard', x: 110, z: 110 })] };

  // Electronic/Air wave in Holdout 15
  const airDir = getSiegeProtocolDirective(makeSiegeSim('electronic_air', 'holdout_15'), 1, snap);
  assert.equal(airDir.active, true);
  assert.equal(airDir.suppressEnemySpawnScouting, true);
  assert.equal(airDir.suppressOffensiveWaves, true);
  assert.equal(airDir.prioritizeWonder, true);
  assert.equal(airDir.wonderTargetStage, 3);
  assert.equal(airDir.defenseAnchors.length, 1);
  assert.ok(
    airDir.defenseAnchors[0].z < 110 && airDir.defenseAnchors[0].z > 20,
    'anchor should sit between Yard and north portal'
  );
  assert.ok((airDir.counterBuildingWeights.sam ?? 0) > 1.5, 'electronic_air should boost SAM');
  assert.ok((airDir.counterBuildingWeights.emptower ?? 0) > 1.5, 'electronic_air should boost EMP tower');
  assert.ok((airDir.counterUnitWeights.rocket ?? 0) > 1.5, 'electronic_air should boost rocket');

  // Heavy siege wave in Endless (no Holdout Wonder priority)
  const siegeDir = getSiegeProtocolDirective(makeSiegeSim('heavy_siege', 'endless'), 1, snap);
  assert.equal(siegeDir.prioritizeWonder, false);
  assert.ok((siegeDir.counterUnitWeights.railgun ?? 0) > 1.5);
  assert.ok((siegeDir.counterUnitWeights.gunship ?? 0) > 1.5);

  // Armor breach boosts tank, turret, repairbay
  const armorDir = getSiegeProtocolDirective(makeSiegeSim('armor_breach', 'endless'), 1, snap);
  assert.ok((armorDir.counterUnitWeights.tank ?? 0) > 1.5);
  assert.ok((armorDir.counterBuildingWeights.turret ?? 0) > 1.5);
  assert.ok((armorDir.counterBuildingWeights.repairbay ?? 0) > 1.5);

  // Wave director itself gets active=false
  const directorDir = getSiegeProtocolDirective(makeSiegeSim('electronic_air', 'holdout_15'), 2, snap);
  assert.equal(directorDir.active, false);
});

// ---------------------------------------------------------------------------
// 8. Tactical Gauntlet Co-op AI Ally Adapter
// ---------------------------------------------------------------------------

test('runTacticalGauntletAllyStep groups combat squad on primary objective, routes Sapper to blackout/skydrop, and pulls wounded to Nano-Kit', () => {
  const moves: Array<{ ids: number[]; x: number; z: number; attackMove?: boolean }> = [];
  const engActions: Array<{ ids: number[]; bId: number }> = [];
  const netCmds: Array<{ cmd: string; payload: Record<string, unknown> }> = [];

  const sim: ModeAdapterSimLike = {
    gameMode: 'tactical_gauntlet',
    map: { size: MAP_SIZE },
    tacticalGauntlet: {
      active: true,
      getSnapshot: () => ({
        active: true,
        objectives: [
          {
            id: 'obj_blackout',
            label: 'Cut Power',
            priority: 'primary',
            kind: 'blackout',
            completed: false,
            x: 95,
            z: 95,
          },
          { id: 'obj_reach', label: 'Extract', priority: 'primary', kind: 'reach', completed: false, x: 180, z: 180 },
        ],
        checkpoints: [
          { id: 'cp_nano', x: 40, z: 40, radius: 6, reached: false, reachedAtSec: null, grantNanoKit: true },
        ],
      }),
    },
    issueMove: (ids, x, z, opts) => moves.push({ ids, x, z, attackMove: opts?.attackMove }),
    issueEngineerAction: (ids, bId) => engActions.push({ ids, bId }),
    executeNetCommand: (_team, cmd, payload = {}) => {
      netCmds.push({ cmd, payload });
      return true;
    },
  };

  const myUnits: AIUnitState[] = [
    makeUnit({ id: 1, type: 'tank', x: 70, z: 70, hp: 300, maxHp: 300 }),
    makeUnit({ id: 2, type: 'droid', x: 72, z: 71, hp: 100, maxHp: 100 }),
    makeUnit({ id: 3, type: 'tank', x: 68, z: 72, hp: 90, maxHp: 300 }), // < 45% HP -> Nano-Kit retreat
    makeUnit({ id: 4, type: 'engineer', x: 71, z: 69, hp: 80, maxHp: 80, isEngineer: true }),
  ];

  const snap = {
    knownLandmarks: [{ id: 'pad_1', type: 'skydrop_pad', x: 80, z: 75, owner: -1, lastSeen: 10 }],
    knownEnemyBuildings: new Map<number, KnownEnemyBuilding>([
      [
        301,
        {
          id: 301,
          type: 'power',
          team: 2,
          x: 95,
          z: 95,
          tx: 47,
          tz: 47,
          w: 2,
          h: 2,
          lastSeen: 10,
          isDefense: false,
          isProduction: false,
          isYard: false,
          hpEst: 400,
          maxHp: 400,
        },
      ],
    ]),
  };

  const res = runTacticalGauntletAllyStep(sim, 1, myUnits, snap);
  assert.equal(res.active, true);
  assert.equal(res.objectiveId, 'obj_blackout');
  assert.deepEqual(res.woundedRetreatIds, [3], 'wounded tank should retreat to Nano-Kit checkpoint');
  assert.equal(res.sapperOrders[0]?.action, 'skydrop_pad', 'Sapper should prioritize nearby uncaptured skydrop_pad');
  assert.equal(netCmds[0]?.cmd, 'captureLandmark');
  assert.deepEqual(res.groupedUnitIds, [1, 2], 'healthy combat units stay grouped together');

  // Once skydrop_pad is already owned, Sapper routes to power-link blackout node
  const res2 = runTacticalGauntletAllyStep(sim, 1, myUnits, {
    ...snap,
    knownLandmarks: [{ id: 'pad_1', type: 'skydrop_pad', x: 80, z: 75, owner: 1, lastSeen: 10 }],
  });
  assert.equal(res2.sapperOrders[0]?.action, 'blackout');
  assert.equal(engActions[0]?.bId, 301);
});

// ---------------------------------------------------------------------------
// 9. Nomadic MCV Helpers & Doomsday Non-Shield Counter-Plan
// ---------------------------------------------------------------------------

test('shouldNomadicRelocateProactively triggers at 70s stagnant camp and at < 35% reserves with explored Oasis', () => {
  // Stagnant camp >= 70s triggers ahead of 90s Creeping Cataclysm
  const campAdvice = shouldNomadicRelocateProactively(
    {
      active: true,
      localReserves: {
        homeX: 40,
        homeZ: 40,
        vitrixRemaining: 800,
        vitrixBaseline: 1000,
        vitrixPct: 0.8,
        scrapRemaining: 500,
        scrapBaseline: 500,
        scrapPct: 1,
        combinedPct: 0.85,
        depleted: false,
      },
      knownOasisPings: [],
    },
    72
  );
  assert.equal(campAdvice.shouldRelocate, true);
  assert.equal(campAdvice.reason, 'stagnant_camp_cataclysm');

  // Below 70s with healthy reserves -> stay put
  const stayAdvice = shouldNomadicRelocateProactively(
    {
      active: true,
      localReserves: {
        homeX: 40,
        homeZ: 40,
        vitrixRemaining: 700,
        vitrixBaseline: 1000,
        vitrixPct: 0.7,
        scrapRemaining: 400,
        scrapBaseline: 500,
        scrapPct: 0.8,
        combinedPct: 0.73,
        depleted: false,
      },
      knownOasisPings: [],
    },
    45
  );
  assert.equal(stayAdvice.shouldRelocate, false);

  // < 35% reserves + explored Starfire Oasis -> relocate to Oasis
  const oasisAdvice = shouldNomadicRelocateProactively(
    {
      active: true,
      localReserves: {
        homeX: 40,
        homeZ: 40,
        vitrixRemaining: 200,
        vitrixBaseline: 1000,
        vitrixPct: 0.2,
        scrapRemaining: 100,
        scrapBaseline: 500,
        scrapPct: 0.2,
        combinedPct: 0.2,
        depleted: false,
      },
      knownOasisPings: [
        { id: 'o1', x: 140, z: 120, kind: 'oasis', label: 'Starfire Oasis', time: 50, explored: true, exploredAt: 55 },
      ],
    },
    30
  );
  assert.equal(oasisAdvice.shouldRelocate, true);
  assert.equal(oasisAdvice.reason, 'low_reserves_oasis');
  assert.deepEqual(oasisAdvice.oasisTarget, { x: 140, z: 120 });
});

test('pickNomadicBuildingToSellForCap sells silo/alloysilo/surplus turret to unblock tech/helipad/radar without selling yard', () => {
  const blds: AIBuildingState[] = [
    makeBuilding({ id: 1, type: 'yard' }),
    makeBuilding({ id: 2, type: 'power' }),
    makeBuilding({ id: 3, type: 'refinery' }),
    makeBuilding({ id: 4, type: 'factory' }),
    makeBuilding({ id: 5, type: 'turret' }),
    makeBuilding({ id: 6, type: 'turret' }),
    makeBuilding({ id: 7, type: 'alloysilo' }),
    makeBuilding({ id: 8, type: 'silo' }),
  ];

  // Prefers silo first
  const sell1 = pickNomadicBuildingToSellForCap(blds, 'tech', 8);
  assert.equal(sell1?.id, 8);

  // Without silo, prefers alloysilo
  const sell2 = pickNomadicBuildingToSellForCap(
    blds.filter((b) => b.id !== 8),
    'helipad',
    7
  );
  assert.equal(sell2?.id, 7);

  // Without silos, sells surplus turret
  const sell3 = pickNomadicBuildingToSellForCap(
    blds.filter((b) => b.id !== 8 && b.id !== 7),
    'radar',
    6
  );
  assert.equal(sell3?.type, 'turret');

  // Never sells Yard even if only Yard + core buildings remain
  const coreOnly = blds.slice(0, 4);
  assert.equal(pickNomadicBuildingToSellForCap(coreOnly, 'tech', 4), null);
});

test('getDoomsdayNonShieldAdjustments enables spread/aggression/power-snipe for non-shield factions only', () => {
  for (const fac of ['ironbloom', 'chitin', 'rustborn']) {
    const adj = getDoomsdayNonShieldAdjustments(fac, true);
    assert.deepEqual(adj, {
      isNonShieldFaction: true,
      minStructureSpread: 12,
      earlyAggressionMult: 1.35,
      preferPowerSnipe: true,
    });
  }
  for (const fac of ['aurelia', 'glassbone']) {
    const adj = getDoomsdayNonShieldAdjustments(fac, true);
    assert.equal(adj.isNonShieldFaction, false);
    assert.equal(adj.minStructureSpread, 0);
    assert.equal(adj.earlyAggressionMult, 1.0);
    assert.equal(adj.preferPowerSnipe, false);
  }
  assert.equal(getDoomsdayNonShieldAdjustments('ironbloom', false).isNonShieldFaction, false);
});
