import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import {
  canCastFactionEmp,
  pickFactionCatalystTarget,
  pickFactionEmpTarget,
  pickFactionReconTarget,
  type FactionVisibleEnemy,
} from '../src/game/ai/factionPowers.js';
import {
  computeFrontFacingStep,
  computeHoverStrafePoint,
  createFactionTacticsState,
  executeFactionTactics,
  findChitinVitrixStagingSpot,
  isGlassboneWaterFlankEligible,
  packRustbornFacilitiesForMigration,
  type FactionTacticsSimLike,
} from '../src/game/ai/factionTactics.js';
import type {
  AIBuildingState,
  AIPerceptionSnapshot,
  AITeamState,
  AIUnitState,
  KnownEnemyBuilding,
} from '../src/game/ai/perception.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  getDirectionalArmorMultiplier,
  stepOpticalCloak,
  stepRustbornFacilityPacking,
  type FactionMechanicsSimLike,
  type FactionUnitLike,
} from '../src/game/sim/factionMechanics.js';
import { Simulation } from '../src/game/simulation.js';
import type { FactionId } from '../src/game/types.js';
import { placeNearSpawn } from './helpers.js';

function makeUnit(
  id: number,
  type: string,
  team: number,
  x: number,
  z: number,
  extra: Partial<AIUnitState> = {}
): AIUnitState {
  return {
    id,
    type,
    team,
    x,
    z,
    hp: extra.maxHp ?? 600,
    maxHp: extra.maxHp ?? 600,
    state: 'IDLE',
    ...extra,
  };
}

function makeBld(
  id: number,
  type: string,
  team: number,
  x: number,
  z: number,
  extra: Partial<AIBuildingState> = {}
): AIBuildingState {
  return {
    id,
    type,
    team,
    x,
    z,
    tx: Math.floor(x / TILE_SIZE),
    tz: Math.floor(z / TILE_SIZE),
    w: 2,
    h: 2,
    hp: extra.maxHp ?? 1200,
    maxHp: extra.maxHp ?? 1200,
    buildProgress: 1.0,
    poweredOff: false,
    ...extra,
  };
}

function makeKnownBld(
  id: number,
  type: string,
  team: number,
  x: number,
  z: number,
  extra: Partial<KnownEnemyBuilding> = {}
): KnownEnemyBuilding {
  return {
    id,
    type,
    team,
    x,
    z,
    tx: Math.floor(x / TILE_SIZE),
    tz: Math.floor(z / TILE_SIZE),
    w: 2,
    h: 2,
    lastSeen: 10,
    isDefense: false,
    isProduction: type === 'factory' || type === 'droidbay' || type === 'helipad',
    isYard: type === 'yard',
    hpEst: extra.maxHp ?? 1200,
    maxHp: extra.maxHp ?? 1200,
    ...extra,
  };
}

function makeVis(
  id: number,
  type: string,
  x: number,
  z: number,
  extra: Partial<FactionVisibleEnemy> = {}
): FactionVisibleEnemy {
  return { id, type, x, z, hp: 500, maxHp: 500, ...extra };
}

interface RecordedSim {
  sim: FactionTacticsSimLike;
  cmds: Array<{ team: number; cmd: string; payload: Record<string, unknown> }>;
  moves: Array<{ unitIds: number[]; x: number; z: number; attackMove?: boolean }>;
  attacks: Array<{ unitIds: number[]; targetId: number | string }>;
}

function makeMockSim(extra: Partial<FactionTacticsSimLike> = {}): RecordedSim {
  const cmds: RecordedSim['cmds'] = [];
  const moves: RecordedSim['moves'] = [];
  const attacks: RecordedSim['attacks'] = [];
  const sim: FactionTacticsSimLike = {
    time: 100,
    executeNetCommand(team, cmd, payload = {}) {
      cmds.push({ team, cmd, payload });
      return true;
    },
    issueMove(unitIds, x, z, opts) {
      moves.push({ unitIds, x, z, attackMove: opts?.attackMove });
    },
    issueAttack(unitIds, targetId) {
      attacks.push({ unitIds, targetId });
    },
    ...extra,
  };
  return { sim, cmds, moves, attacks };
}

function makeRealSim(factions: [FactionId, FactionId]): Simulation {
  return new Simulation({
    mapId: 'rustbasin',
    seed: 101,
    playerFaction: factions[0],
    aiFaction: factions[1],
    enableAI: false,
  });
}

function runSimTactics(
  sim: Simulation,
  team: number,
  home: { x: number; z: number },
  opts: {
    myUnits?: AIUnitState[];
    visibleUnits?: FactionVisibleEnemy[];
    perceptionSnap?: Partial<AIPerceptionSnapshot>;
    state?: ReturnType<typeof createFactionTacticsState>;
  } = {}
) {
  return executeFactionTactics({
    sim: sim as unknown as FactionTacticsSimLike,
    team,
    teamState: sim.teams[team] as unknown as AITeamState,
    myBuildings: sim.buildings.filter((b) => b.team === team) as unknown as AIBuildingState[],
    myUnits: opts.myUnits ?? (sim.units.filter((u) => u.team === team) as unknown as AIUnitState[]),
    visibleUnits: opts.visibleUnits ?? [],
    visibleBuildings: [],
    fog: null,
    perceptionSnap: opts.perceptionSnap,
    home,
    state: opts.state,
  });
}

// ============================================================================
// 1. Aurelia: Radar-Only Global EMP, Regulatory Freeze, Pinpoint Lances, Hover Micro
// ============================================================================

test('Aurelia radar-only EMP works without emptower and executes in Simulation live FoW', () => {
  const onlyRadar = (t: string) => t === 'radar';
  const onlyEmpTower = (t: string) => t === 'emptower';
  const readyState: AITeamState = {
    faction: 'aurelia',
    lowPower: false,
    powerCooldowns: { recon_sweep: 0, emp_shockwave: 0, catalyst_strike: 0 },
  };

  assert.equal(canCastFactionEmp('aurelia', onlyRadar, readyState), true, 'Aurelia casts EMP with radar alone');
  assert.equal(
    canCastFactionEmp('ironbloom', onlyRadar, readyState),
    false,
    'Ironbloom cannot cast EMP with only radar'
  );
  assert.equal(canCastFactionEmp('ironbloom', onlyEmpTower, readyState), true, 'Ironbloom casts EMP with emptower');
  assert.equal(
    canCastFactionEmp('aurelia', onlyRadar, { ...readyState, lowPower: true }),
    false,
    'EMP blocked during lowPower'
  );
  assert.equal(
    canCastFactionEmp('aurelia', onlyRadar, {
      ...readyState,
      powerCooldowns: { recon_sweep: 0, emp_shockwave: 15, catalyst_strike: 0 },
    }),
    false,
    'EMP blocked on cooldown'
  );

  // Target selection prioritizes aegis_dome / superweapon / high-value clumps in live FoW
  const empPick = pickFactionEmpTarget({
    factionId: 'aurelia',
    team: 0,
    myUnits: [],
    visibleUnits: [makeVis(10, 'droid', 40, 40)],
    visibleBuildings: [makeVis(20, 'aegis_dome', 90, 90, { shieldHp: 2400 }), makeVis(21, 'superweapon', 94, 90)],
    fog: { isWorldVisible: (x, z) => x > 20 && z > 20 },
  });
  assert.ok(empPick, 'Aurelia picks EMP target');
  assert.equal(empPick.reason, 'aurelia_ion_lockout');
  assert.ok(Math.hypot(empPick.x - 90, empPick.z - 90) <= 5, 'targets aegis_dome + superweapon cluster');

  // Verify live Simulation.castPower succeeds for Aurelia with radar and NO emptower
  const sim = makeRealSim(['aurelia', 'ironbloom']);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, 4, -3);
  const radar = placeNearSpawn(sim, 0, 'radar', { free: true, instant: true }, 4, 2);
  assert.ok(radar, 'placed Aurelia radar');
  sim.recalculateEconomy();
  sim.teams[0].powerCooldowns.emp_shockwave = 0;

  const spotter = sim.spawnUnit(0, 'scout', 80, 80)!;
  const enemy = sim.spawnUnit(1, 'tank', 84, 80)!;
  assert.ok(spotter && enemy);
  sim.updateTeamFog(0);

  const castOk = sim.castPower(0, 'emp_shockwave', enemy.x, enemy.z);
  assert.equal(castOk, true, 'Simulation allows Aurelia radar-only EMP in live FoW');
  assert.ok((enemy.empTimer ?? 0) > 0, 'Enemy unit is EMP-stunned');
});

test('Aurelia Regulatory Freeze targets enemy production cluster, Pinpoint Lances hit field leviathans, and hover strafes', () => {
  const recon = pickFactionReconTarget({
    factionId: 'aurelia',
    team: 0,
    myUnits: [],
    myBuildings: [],
    visibleUnits: [],
    visibleBuildings: [],
    knownEnemyBuildings: [
      makeKnownBld(1, 'power', 1, 30, 30),
      makeKnownBld(2, 'factory', 1, 110, 110),
      makeKnownBld(3, 'droidbay', 1, 114, 112),
      makeKnownBld(4, 'yard', 1, 112, 116),
    ],
    home: { x: 20, z: 20 },
  });
  assert.ok(recon);
  assert.equal(recon.reason, 'aurelia_regulatory_freeze');
  assert.ok(Math.hypot(recon.x - 112, recon.z - 112) <= 6, 'targets dense enemy production cluster');

  // Pinpoint Lances (18u scan, 1.5x vs shields) score high-value field army over low-value lone silo
  const cat = pickFactionCatalystTarget({
    factionId: 'aurelia',
    team: 0,
    knownEnemyBuildings: [makeKnownBld(1, 'silo', 1, 50, 50)],
    visibleUnits: [
      makeVis(10, 'leviathan', 100, 100, { team: 1, hp: 3000, maxHp: 3000, shieldHp: 800 }),
      makeVis(11, 'railgun', 108, 100, { team: 1, hp: 900, maxHp: 900, shieldHp: 300 }),
      makeVis(12, 'siege', 100, 108, { team: 1, hp: 620, maxHp: 620 }),
    ],
    home: { x: 20, z: 20 },
  });
  assert.ok(cat);
  assert.equal(cat.kind, 'orbital_lances');
  assert.ok(Math.hypot(cat.x - 102, cat.z - 102) <= 10, 'Aurelia lances aim at field leviathan/railgun/siege clump');

  // Hover circle-strafe keeps tank orbiting near optimal range while firing on the move
  const hoverTank = makeUnit(1, 'tank', 0, 50, 50, { shieldHp: 400, maxShieldHp: 400, speed: 5.5 });
  const strafePt = computeHoverStrafePoint(hoverTank, { x: 60, z: 50 }, { direction: 1 });
  assert.ok(Math.abs(strafePt.z - 50) > 2.5, 'circle-strafe introduces lateral tangential movement');

  const rec = makeMockSim();
  const res = executeFactionTactics({
    sim: rec.sim,
    team: 0,
    teamState: { faction: 'aurelia' },
    myBuildings: [],
    myUnits: [hoverTank],
    visibleUnits: [makeVis(9, 'tank', 59, 50, { speed: 4.0 })],
    visibleBuildings: [],
    fog: null,
    home: { x: 20, z: 20 },
  });
  assert.ok(res.actionsIssued.some((a) => a.startsWith('aurelia:hover_strafe:1')));
  assert.equal(rec.moves.length, 1);
});

// ============================================================================
// 2. Glassbone: Orbital Mirror, Vector Laser Line Scoring, Optical Veil Staging
// ============================================================================

test('Glassbone Orbital Mirror casts on own engaged army and falls back to fog recon when idle', () => {
  const engagedArmy = [
    makeUnit(1, 'tank', 0, 62, 60, { attackTargetId: 90 }),
    makeUnit(2, 'railgun', 0, 64, 62, { attackTargetId: 90 }),
    makeUnit(3, 'skimmer', 0, 60, 63, { attackTargetId: 91 }),
  ];
  const combatRecon = pickFactionReconTarget({
    factionId: 'glassbone',
    team: 0,
    myUnits: engagedArmy,
    myBuildings: [],
    visibleUnits: [makeVis(90, 'tank', 76, 62), makeVis(91, 'droid', 78, 63)],
    visibleBuildings: [],
    home: { x: 20, z: 20 },
    fallbackReconFn: () => ({ x: 140, z: 140 }),
  });
  assert.ok(combatRecon);
  assert.equal(combatRecon.reason, 'glassbone_orbital_mirror');
  assert.ok(
    Math.hypot(combatRecon.x - 62, combatRecon.z - 62) < 6,
    'Orbital Mirror centers over Glassbone own engaged army, not empty fog or enemies'
  );

  // Idle Glassbone falls back to fog recon
  const idleRecon = pickFactionReconTarget({
    factionId: 'glassbone',
    team: 0,
    myUnits: [makeUnit(1, 'tank', 0, 25, 25)],
    myBuildings: [],
    visibleUnits: [],
    visibleBuildings: [],
    home: { x: 20, z: 20 },
    fallbackReconFn: () => ({ x: 130, z: 130 }),
  });
  assert.ok(idleRecon);
  assert.equal(idleRecon.reason, 'fog_recon_fallback');
  assert.equal(idleRecon.x, 130);
});

test('Glassbone Vector Laser scores total enemy value along 11-tile radial beam from home', () => {
  // Home at (20, 80). Along +X corridor at z=80: 3 buildings lined up radially (x=80, 88, 96 -> span 16u < 22u).
  // Off-axis lone building at (80, 120): single tech building worth 38 vs lined-up cluster worth 30+26+26=82!
  const plan = pickFactionCatalystTarget({
    factionId: 'glassbone',
    team: 0,
    home: { x: 20, z: 80 },
    knownEnemyBuildings: [
      makeKnownBld(1, 'factory', 1, 80, 80),
      makeKnownBld(2, 'yard', 1, 88, 80),
      makeKnownBld(3, 'factory', 1, 96, 80),
      makeKnownBld(4, 'tech', 1, 80, 125),
    ],
  });
  assert.ok(plan);
  assert.equal(plan.kind, 'vector_beam');
  assert.ok(Math.abs(plan.z - 80) <= 1.5, 'Vector Laser chooses the radial 3-building beam corridor');
  assert.ok(plan.targetTypes.length >= 3, 'beam hits all 3 aligned buildings');

  // Glassbone EMP also evaluates friendly strike group taking fire for instant cloak
  const cloakEmp = pickFactionEmpTarget({
    factionId: 'glassbone',
    team: 0,
    myUnits: [
      makeUnit(1, 'tank', 0, 70, 70, { hp: 350, maxHp: 1050, stealthed: false }),
      makeUnit(2, 'tank', 0, 72, 71, { hp: 400, maxHp: 1050, stealthed: false }),
      makeUnit(3, 'droid', 0, 71, 69, { hp: 120, maxHp: 300, stealthed: false }),
    ],
    visibleUnits: [makeVis(50, 'droid', 120, 120), makeVis(51, 'tank', 76, 70)],
    visibleBuildings: [],
  });
  assert.ok(cloakEmp);
  assert.equal(cloakEmp.reason, 'glassbone_instant_cloak');
  assert.ok(Math.hypot(cloakEmp.x - 71, cloakEmp.z - 70) <= 3);
});

test('Ironbloom deploys at upgraded range and packs up when its spotter loses contact', () => {
  const { sim } = makeMockSim();
  const siege = makeUnit(2, 'siege', 0, 42, 40);
  const target = makeVis(12, 'tank', 74, 40);
  const research = new Set<string>();
  const run = (visibleUnits: FactionVisibleEnemy[]) =>
    executeFactionTactics({
      sim,
      team: 0,
      teamState: { faction: 'ironbloom', research },
      myBuildings: [],
      myUnits: [siege],
      visibleUnits,
      visibleBuildings: [],
      fog: null,
      home: { x: 40, z: 40 },
    }).actionsIssued;
  assert.deepEqual(run([target]), []);
  research.add('upg_sat_optics');
  assert.ok(run([target]).includes('ironbloom:anchor:2'));
  siege.anchored = true;
  assert.deepEqual(run([target]), []);
  assert.ok(run([]).includes('ironbloom:unanchor:2'));
});

test('a quiet Glassbone pylon releases its ambush droid without taking over a guard post', () => {
  const { sim, cmds } = makeMockSim({ time: 10 });
  const state = createFactionTacticsState();
  const droid = makeUnit(1, 'droid', 0, 40, 40, { stance: 'aggressive' });
  const guard = makeUnit(2, 'droid', 0, 42, 40, { stance: 'hold' });
  const run = (visibleUnits: FactionVisibleEnemy[]) =>
    executeFactionTactics({
      sim,
      state,
      team: 0,
      teamState: { faction: 'glassbone' },
      myBuildings: [makeBld(3, 'relay_pylon', 0, 40, 40)],
      myUnits: [droid, guard],
      visibleUnits,
      visibleBuildings: [],
      home: { x: 40, z: 40 },
      fog: null,
    });
  run([]);
  assert.equal(cmds.length, 0);
  run([makeVis(4, 'tank', 54, 40)]);
  droid.stance = 'hold';
  droid.stealthed = true;
  run([]);
  assert.deepEqual(
    cmds.map(({ payload }) => [payload.unitIds, payload.stance]),
    [
      [[1], 'hold'],
      [[1], 'aggressive'],
    ]
  );
});

test('Glassbone Optical Veil stages cloak units on hold then releases aggressive ambush burst + hover droid water flank', () => {
  assert.equal(isGlassboneWaterFlankEligible({ type: 'droid' }, 'glassbone'), true);
  assert.equal(isGlassboneWaterFlankEligible({ type: 'tank' }, 'ironbloom'), false);

  const rec = makeMockSim({ time: 50 });
  const st = createFactionTacticsState();
  const pylon = makeBld(100, 'relay_pylon', 0, 70, 70);
  const wraith = makeUnit(1, 'tank', 0, 74, 70, { stance: 'aggressive', stealthed: false });

  // Step 1: inside 10-tile Optical Veil uncloaked -> sets hold stance to cloak
  const r1 = executeFactionTactics({
    sim: rec.sim,
    team: 0,
    teamState: { faction: 'glassbone' },
    myBuildings: [pylon],
    myUnits: [wraith],
    visibleUnits: [makeVis(50, 'tank', 88, 70)],
    visibleBuildings: [],
    fog: null,
    home: { x: 20, z: 20 },
    state: st,
  });
  assert.ok(r1.actionsIssued.includes('glassbone:veil_hold:1'));
  assert.deepEqual(rec.cmds[0], { team: 0, cmd: 'setStance', payload: { unitIds: [1], stance: 'hold' } });

  // Step 2: advance optical cloak until stealthed, then release aggressive ambush attack
  wraith.stance = 'hold';
  const wraithFac = wraith as unknown as FactionUnitLike;
  const cloakSim: FactionMechanicsSimLike = {
    teams: [{ id: 0, faction: 'glassbone', credits: 0 }],
    units: [wraithFac],
    buildings: [pylon],
  };
  stepOpticalCloak(cloakSim, wraithFac, FACTION_MECHANICS_CONSTANTS.glassbone.cloakDelaySec);
  assert.equal(wraith.stealthed, true, 'wraith cloaked inside Optical Veil');

  rec.sim.time = 54;
  const r2 = executeFactionTactics({
    sim: rec.sim,
    team: 0,
    teamState: { faction: 'glassbone' },
    myBuildings: [pylon],
    myUnits: [wraith],
    visibleUnits: [makeVis(50, 'tank', 86, 70)],
    visibleBuildings: [],
    fog: null,
    home: { x: 20, z: 20 },
    state: st,
  });
  assert.ok(r2.actionsIssued.includes('glassbone:ambush_release:1'));
  assert.ok(rec.cmds.some((c) => c.cmd === 'setStance' && c.payload.stance === 'aggressive'));
  assert.equal(rec.attacks[0]?.targetId, 50);
});

// ============================================================================
// 3. Chitin: droid -> purge Morph, Bio-Static EMP Heal, Prey Scent, Vitrix Turf
// ============================================================================

test('Chitin morphs droid -> purge against garrisons/infantry, heals brawls with Bio-Static EMP, and stages on Vitrix', () => {
  // Real Simulation droid -> purge cocoon morph
  const sim = makeRealSim(['chitin', 'ironbloom']);
  const home = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  placeNearSpawn(sim, 0, 'droidbay', { free: true, instant: true }, 4, 0);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 4, 4);
  sim.teams[0].credits = 2000;
  sim.teams[0].alloy = 800;
  const d1 = sim.spawnUnit(0, 'droid', home.x + 6, home.z + 6)!;
  const d2 = sim.spawnUnit(0, 'droid', home.x + 8, home.z + 6)!;

  const morphRes = runSimTactics(
    sim,
    0,
    { x: home.x, z: home.z },
    {
      myUnits: [d1, d2] as unknown as AIUnitState[],
      visibleUnits: [makeVis(91, 'droid', 90, 90), makeVis(92, 'rocket', 92, 90), makeVis(93, 'droid', 91, 92)],
      perceptionSnap: {
        underAttack: false,
        knownGarrisons: [
          {
            id: 1,
            type: 'bunker',
            x: 88,
            z: 88,
            owner: 1,
            occupantCount: 3,
            maxOccupants: 4,
            hp: 800,
            maxHp: 800,
            destroyed: false,
            lastSeen: 10,
          },
        ],
      },
    }
  );
  assert.ok(morphRes.actionsIssued.some((a) => a.startsWith('chitin:morph_purge:')));
  assert.ok(
    (d1.morphing && d1.morphTargetType === 'purge') || (d2.morphing && d2.morphTargetType === 'purge'),
    'Chitin droid began cocoon morph into purge'
  );

  // Bio-Static EMP scores combined damaged-ally heal + enemy corrosion in close-range brawl
  const empPick = pickFactionEmpTarget({
    factionId: 'chitin',
    team: 0,
    myUnits: [
      makeUnit(1, 'droid', 0, 60, 60, { hp: 100, maxHp: 300 }),
      makeUnit(2, 'tank', 0, 62, 60, { hp: 400, maxHp: 1200 }),
      makeUnit(3, 'droid', 0, 61, 62, { hp: 90, maxHp: 300 }),
    ],
    visibleUnits: [
      makeVis(20, 'tank', 64, 61),
      makeVis(21, 'droid', 63, 62),
      makeVis(30, 'tank', 120, 120),
      makeVis(31, 'tank', 122, 120),
    ],
    visibleBuildings: [],
  });
  assert.ok(empPick);
  assert.equal(empPick.reason, 'chitin_biostatic_pulse');
  assert.ok(
    Math.hypot(empPick.x - 62, empPick.z - 61) <= 5,
    'Bio-Static EMP casts into brawl over damaged Chitin swarm'
  );

  // Prey Scent Recon intercepts exposed enemy relic carrier
  const recon = pickFactionReconTarget({
    factionId: 'chitin',
    team: 0,
    myUnits: [makeUnit(1, 'tank', 0, 50, 50)],
    myBuildings: [],
    visibleUnits: [],
    visibleBuildings: [],
    perceptionSnap: {
      exposedRelics: [
        {
          id: 1,
          x: 95,
          z: 75,
          carrierId: 77,
          carrierTeam: 1,
          socketBuildingId: null,
          socketTeam: -1,
          exposed: true,
          visible: true,
          cooldown: 0,
          lastSeen: 10,
        },
      ],
    },
    home: { x: 20, z: 20 },
  });
  assert.ok(recon);
  assert.equal(recon.reason, 'chitin_prey_scent_carrier');
  assert.equal(recon.x, 95);

  // Vitrix turf staging locates walkable root tiles
  const mapSize = 80;
  const roots = new Float32Array(mapSize * mapSize);
  roots[24 * mapSize + 24] = 0.85;
  const spot = findChitinVitrixStagingSpot(
    { map: { size: mapSize }, crystalSim: { roots } },
    { x: 40, z: 40 },
    { searchRadius: 20 }
  );
  assert.ok(spot && spot.rootDensity >= 0.85, 'finds nearby Vitrix root tile');
});

// ============================================================================
// 4. Ironbloom: Cybertruck Weld Aura Escort, Thermal Mark Recon, Front Armor
// ============================================================================

test('Ironbloom pairs Cybertruck Weld Aura escorts, fires Thermal Mark when >=4 allies engaged, and avoids rear armor', () => {
  // Thermal Mark Recon: requires >= 4 engaged allies
  const allies = [
    makeUnit(1, 'tank', 0, 60, 60, { attackTargetId: 50 }),
    makeUnit(2, 'tank', 0, 62, 60, { attackTargetId: 50 }),
    makeUnit(3, 'flamer', 0, 61, 62, { attackTargetId: 51 }),
    makeUnit(4, 'railgun', 0, 58, 61, { attackTargetId: 50 }),
  ];
  const thermal = pickFactionReconTarget({
    factionId: 'ironbloom',
    team: 0,
    myUnits: allies,
    myBuildings: [],
    visibleUnits: [makeVis(50, 'tank', 70, 61), makeVis(51, 'railgun', 72, 62)],
    visibleBuildings: [],
    home: { x: 20, z: 20 },
    fallbackReconFn: () => ({ x: 140, z: 140 }),
  });
  assert.ok(thermal);
  assert.equal(thermal.reason, 'ironbloom_thermal_mark');
  assert.ok(Math.hypot(thermal.x - 71, thermal.z - 61) <= 3);

  // Cybertruck (scout) Weld Aura escort routes to damaged heavy armor + Siege anchors at 18u
  const rec = makeMockSim();
  const damagedTank = makeUnit(1, 'tank', 0, 60, 60, { hp: 700, maxHp: 1450 });
  const cybertruck = makeUnit(2, 'scout', 0, 46, 56, { state: 'IDLE' });
  const siege = makeUnit(3, 'siege', 0, 52, 60, { anchored: false });
  const res = executeFactionTactics({
    sim: rec.sim,
    team: 0,
    teamState: { faction: 'ironbloom' },
    myBuildings: [],
    myUnits: [damagedTank, cybertruck, siege],
    visibleUnits: [makeVis(80, 'tank', 70, 60)],
    visibleBuildings: [],
    fog: null,
    home: { x: 20, z: 20 },
  });
  assert.ok(res.actionsIssued.includes('ironbloom:weld_escort:2->1'), 'Cybertruck assigned as Weld Aura escort');
  assert.ok(res.actionsIssued.includes('ironbloom:anchor:3'), 'Ironbloom Siege toggles anchor in 13..25.5u band');
  const escortMove = rec.moves.find((m) => m.unitIds[0] === 2);
  assert.ok(escortMove && Math.hypot(escortMove.x - damagedTank.x, escortMove.z - damagedTank.z) <= 3.5);

  // Directional armor helper guarantees heavy hulls never expose rear 90 deg arc (1.15x damage)
  const hull = { id: 1, type: 'tank', x: 50, z: 50, faction: 'ironbloom' as const };
  const threat = { x: 60, z: 50 };
  const step = computeFrontFacingStep(hull, threat, { mode: 'retreat', stepDist: 4.0 });
  assert.equal(step.avoidsRearArc, true);
  const moveYaw = Math.atan2(step.x - hull.x, step.z - hull.z);
  const dmgMult = getDirectionalArmorMultiplier({ ...hull, yaw: moveYaw }, threat, 'ironbloom');
  assert.ok(
    dmgMult < FACTION_MECHANICS_CONSTANTS.ironbloom.rearArmorMult,
    'oblique step-back avoids 1.15x rear penalty'
  );

  const advStep = computeFrontFacingStep(hull, threat, { mode: 'advance', stepDist: 4.0 });
  const advYaw = Math.atan2(advStep.x - hull.x, advStep.z - hull.z);
  assert.equal(
    getDirectionalArmorMultiplier({ ...hull, yaw: advYaw }, threat, 'ironbloom'),
    FACTION_MECHANICS_CONSTANTS.ironbloom.frontArmorMult,
    'angled advance keeps 0.75x front armor'
  );
});

// ============================================================================
// 5. Rustborn: Aggressive Mobile Convoy, Bounty Mark, Magnetic Vortex, Scrap Fortress
// ============================================================================

test('Rustborn aggressive 2nd-factory packFacility -> move -> deployTrailer round-trip in Simulation', () => {
  const sim = makeRealSim(['rustborn', 'aurelia']);
  const home = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const fac1 = placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, 4, 0);
  const fac2 = placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, 4, 4);
  assert.ok(fac1 && fac2);

  const st = createFactionTacticsState();
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const snap = {
    underAttack: false,
    knownEnemyBuildings: new Map([[enemyYard.id, makeKnownBld(enemyYard.id, 'yard', 1, enemyYard.x, enemyYard.z)]]),
  };

  // Phase 1: >= 2 completed factories near home -> packs spare factory
  const homePt = { x: home.x, z: home.z };
  const r1 = runSimTactics(sim, 0, homePt, { perceptionSnap: snap, state: st });
  assert.ok(
    r1.actionsIssued.some((a) => a.startsWith('rustborn:forward_pack:')),
    'packs 2nd factory aggressively'
  );

  // Advance packing duration until trailer spawns
  const spawned = stepRustbornFacilityPacking(sim as unknown as FactionMechanicsSimLike, 4.0);
  assert.equal(spawned.length, 1, 'packed trailer spawned');
  const trailer = spawned[0];
  assert.equal(trailer.packedBuildingType, 'factory');

  // Phase 2: trailer moves toward safe forward staging spot
  const r2 = runSimTactics(sim, 0, homePt, { perceptionSnap: snap, state: st });
  assert.ok(r2.actionsIssued.includes(`rustborn:move_trailer:${trailer.id}`), 'packed trailer ordered forward');
  assert.ok(trailer.moveGoal, 'trailer received forward moveGoal');

  // Phase 3: arrive at forward staging spot -> deployTrailer converts back into forward factory
  trailer.x = trailer.moveGoal!.x;
  trailer.z = trailer.moveGoal!.z;
  const r3 = runSimTactics(sim, 0, homePt, { perceptionSnap: snap, state: st });
  assert.ok(r3.actionsIssued.includes(`rustborn:deploy_trailer:${trailer.id}`), 'trailer deployed forward');
  const factoriesNow = sim.buildings.filter((b) => b.team === 0 && b.type === 'factory');
  assert.equal(factoriesNow.length, 2, '2nd factory deployed at forward location');
  assert.ok(
    factoriesNow.some((f) => Math.hypot(f.x - home.x, f.z - home.z) >= 18),
    'forward factory sits ahead of home base'
  );
});

test('Rustborn Bounty Mark Recon, Magnetic Vortex EMP, Scrap Fortress towrig park, and Nomadic pack', () => {
  // Bounty Mark casts on imminent harvester raid / skirmish kills
  const recon = pickFactionReconTarget({
    factionId: 'rustborn',
    team: 0,
    myUnits: [makeUnit(1, 'scout', 0, 82, 80), makeUnit(2, 'flamer', 0, 84, 80)],
    myBuildings: [],
    visibleUnits: [
      makeVis(40, 'harvester', 88, 80, { hp: 500, maxHp: 1650 }),
      makeVis(41, 'droid', 89, 82, { hp: 100, maxHp: 300 }),
    ],
    visibleBuildings: [],
    home: { x: 20, z: 20 },
  });
  assert.ok(recon);
  assert.equal(recon.reason, 'rustborn_bounty_mark');
  assert.ok(Math.hypot(recon.x - 88, recon.z - 80) <= 3);

  // Magnetic Vortex prioritizes shielded Aurelia formation near Rustborn AoE (flamer/siege)
  const emp = pickFactionEmpTarget({
    factionId: 'rustborn',
    team: 0,
    myUnits: [makeUnit(1, 'flamer', 0, 86, 80), makeUnit(2, 'siege', 0, 82, 80)],
    visibleUnits: [
      makeVis(10, 'droid', 40, 40),
      makeVis(11, 'droid', 42, 40),
      makeVis(20, 'tank', 92, 80, { faction: 'aurelia', shieldHp: 450 }),
      makeVis(21, 'skimmer', 94, 81, { faction: 'aurelia', shieldHp: 300 }),
    ],
    visibleBuildings: [makeVis(22, 'aegis_dome', 93, 82, { faction: 'aurelia', shieldHp: 2000 })],
  });
  assert.ok(emp);
  assert.equal(emp.reason, 'rustborn_magnetic_vortex');
  assert.ok(Math.hypot(emp.x - 93, emp.z - 81) <= 4);

  // Scrap Fortress doctrine parks idle towrig within 8 tiles of factory when no extractor nearby
  const rec = makeMockSim();
  const fac = makeBld(10, 'factory', 0, 40, 40);
  const rig = makeUnit(20, 'towrig', 0, 75, 75, { state: 'IDLE' });
  const r = executeFactionTactics({
    sim: rec.sim,
    team: 0,
    teamState: { faction: 'rustborn' },
    myBuildings: [fac],
    myUnits: [rig],
    visibleUnits: [],
    visibleBuildings: [],
    fog: null,
    home: { x: 35, z: 35 },
    hasScrapFortressDoctrine: true,
  });
  assert.ok(r.actionsIssued.includes('rustborn:scrap_fortress_park:20->10'));
  assert.ok(Math.hypot(rec.moves[0].x - fac.x, rec.moves[0].z - fac.z) <= 8 * TILE_SIZE);

  // Nomadic migration helper packs factory & droidbay instead of selling
  const packed = packRustbornFacilitiesForMigration(rec.sim, 0, [
    makeBld(1, 'factory', 0, 40, 40),
    makeBld(2, 'droidbay', 0, 44, 40),
    makeBld(3, 'power', 0, 48, 40),
  ]);
  assert.deepEqual(packed, [1, 2]);
});

// ============================================================================
// 6. Unified Catalyst Strike: Skirmish Aegis Avoidance & Exposed Core Vault (+120)
// ============================================================================

test('Unified Catalyst Strike avoids full-HP Aegis Domes in Skirmish and prioritizes exposed core-holding vaults', () => {
  // Single cannon (Skirmish, no doomsdayIntel): skips full-HP dome cluster and hits exposed power/factory
  const avoidPlan = pickFactionCatalystTarget({
    factionId: 'ironbloom',
    team: 0,
    readyCannons: 1,
    home: { x: 20, z: 20 },
    knownEnemyBuildings: [
      makeKnownBld(1, 'aegis_dome', 1, 100, 100, { shieldHpEst: 3200, maxShieldHp: 3200 }),
      makeKnownBld(2, 'superweapon', 1, 102, 100),
      makeKnownBld(3, 'power', 1, 60, 60),
    ],
  });
  assert.ok(avoidPlan, 'finds unshielded target when dome cannot be broken by 1 cannon');
  assert.equal(avoidPlan.shielded, false);
  assert.ok(Math.hypot(avoidPlan.x - 60, avoidPlan.z - 60) <= 2, 'targets exposed power instead of full-HP Aegis Dome');

  // Core-holding yard under FoW (known only via exposedRelics) gets +120 priority score
  const corePlan = pickFactionCatalystTarget({
    factionId: 'rustborn',
    team: 0,
    readyCannons: 1,
    home: { x: 20, z: 20 },
    knownEnemyBuildings: [makeKnownBld(1, 'factory', 1, 60, 60)],
    perceptionSnap: {
      exposedRelics: [
        {
          id: 1,
          x: WORLD_SIZE - 25,
          z: WORLD_SIZE - 25,
          carrierId: null,
          carrierTeam: -1,
          socketBuildingId: 999,
          socketTeam: 1,
          exposed: true,
          visible: false,
          cooldown: 0,
          lastSeen: 100,
        },
      ],
    },
  });
  assert.ok(corePlan);
  assert.equal(corePlan.kind, 'core_vault');
  assert.ok(Math.hypot(corePlan.x - (WORLD_SIZE - 25), corePlan.z - (WORLD_SIZE - 25)) <= 1);
  assert.ok(corePlan.score >= 120, 'core-holding vault receives +120 priority boost');

  // Chitin Spore Terraform targets infantry/defense choke over lone non-fortification yard
  const spore = pickFactionCatalystTarget({
    factionId: 'chitin',
    team: 0,
    home: { x: 20, z: 20 },
    knownEnemyBuildings: [makeKnownBld(1, 'yard', 1, 120, 120), makeKnownBld(2, 'turret', 1, 75, 75)],
    visibleUnits: [makeVis(10, 'droid', 74, 76), makeVis(11, 'rocket', 76, 74), makeVis(12, 'droid', 75, 77)],
  });
  assert.ok(spore && spore.kind === 'spore_terraform');
  assert.ok(Math.hypot(spore.x - 75, spore.z - 75) <= 4);

  // Ironbloom Magnetic Slow prioritizes fleeing relic carrier / kiting skimmers
  const slowEmp = pickFactionEmpTarget({
    factionId: 'ironbloom',
    team: 0,
    myUnits: [],
    visibleUnits: [makeVis(1, 'droid', 40, 40), makeVis(2, 'skimmer', 90, 90, { hasRelicId: 5 })],
    visibleBuildings: [],
  });
  assert.ok(slowEmp && slowEmp.reason === 'ironbloom_magnetic_slow' && slowEmp.x === 90);

  // Rustborn emergency evacuation packs threatened factory below 30% HP
  const evac = makeMockSim();
  const dyingFac = makeBld(44, 'factory', 0, 55, 55, { hp: 200, maxHp: 1200 });
  const evacRes = executeFactionTactics({
    sim: evac.sim,
    team: 0,
    teamState: { faction: 'rustborn' },
    myBuildings: [dyingFac],
    myUnits: [],
    visibleUnits: [makeVis(70, 'tank', 63, 55)],
    visibleBuildings: [],
    fog: null,
    home: { x: 20, z: 20 },
  });
  assert.ok(evacRes.actionsIssued.includes('rustborn:evac_pack:44'));
});
