import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, AI_DIFFICULTIES } from '../src/game/config.js';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { DOCTRINES } from '../src/game/strategySystem.js';
import { Simulation } from '../src/game/simulation.js';
import { AIPerception, UNIT_MEMORY_DECAY_SEC } from '../src/game/ai/perception.js';
import { AIInfluenceMap, GRID_SIZE } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain, AI_PERSONALITIES, selectPersonality } from '../src/game/ai/utilityBrain.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { runTournament, countWall2x2Blobs } from '../tools/ai-tournament.mjs';
import { assertAllFinite, placeNearSpawn } from './helpers.js';

// 11. AI & Economy Skirmish Stress Test (Zero NaNs)
// Runs on the played rustbasin map: no explicit seed, so resolveMapSeed gives the preset seed (1337)
// that players get. The seed used to be 2026, which is also the map seed, so the test depended on a
// map nobody plays and moved with every generator change. On the played map the AI's sixth unit
// arrives at tick 3,138; the deadline below leaves a ~20% margin and is asserted directly, and the run
// continues to SKIRMISH_TICKS so attack waves have time to launch. (Before the world-graph road work
// it arrived at 2,478, but only because vault guardians killed the AI's droid and scout and the AI
// rebuilt them; the vault now scatters to another tile, no unit is lost, and the economy is ahead.)
const SKIRMISH_TICKS = 4200;
const SIXTH_UNIT_DEADLINE_TICK = 3800;

test('AI skirmish on the played rustbasin map: sixth AI unit by tick 3800, economy, waves, and zero NaNs', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'brutal',
    enableAI: true,
  });
  assert.equal(sim.seed, resolveMapSeed('rustbasin'), 'test must run on the played map seed');

  const neWorld = sim.map.tileToWorld(sim.map.spawns[1].tx, sim.map.spawns[1].tz);
  placeNearSpawn(sim, 0, 'power', { free: false, instant: false }, -6, -1);

  let sixthUnitTick = null;
  for (let t = 0; t < SKIRMISH_TICKS; t++) {
    sim.step(SIM_DT);
    if (sixthUnitTick === null && sim.stats[1].unitsBuilt >= 6) sixthUnitTick = t;
    if (t === 800) {
      const earlyRushers = sim.units.filter(
        (u) => u.team === 1 && u.type !== 'harvester' && Math.hypot(u.x - neWorld.x, u.z - neWorld.z) > 28
      );
      assert.equal(earlyRushers.length, 0, 'AI must respect opening grace period before rushing');
    }
    if (sim.gameOver) break;
  }
  assert.ok(
    sixthUnitTick !== null && sixthUnitTick <= SIXTH_UNIT_DEADLINE_TICK,
    `AI sixth unit must arrive by tick ${SIXTH_UNIT_DEADLINE_TICK} (got ${sixthUnitTick})`
  );
  for (const u of sim.units) {
    assertAllFinite([u.x, u.y, u.z, u.yaw, u.turretYaw, u.hp, u.roll, u.scoopPhase], `unit(${u.id})`);
  }
  for (const b of sim.buildings) {
    assertAllFinite([b.x, b.y, b.z, b.hp, b.turretYaw, b.charge], `building(${b.id})`);
  }
  for (const p of sim.projectiles) {
    assertAllFinite([p.x, p.y, p.z, p.progress], 'projectile');
  }
  assertAllFinite(sim.crystalSim.roots, 'crystalSim.roots');
  assertAllFinite(sim.crystalSim.instanceData, 'crystalSim.instanceData');

  assert.ok(sim.stats[1].buildingsBuilt >= 4, `AI should build structures (got ${sim.stats[1].buildingsBuilt})`);
  assert.ok(sim.stats[1].unitsBuilt >= 6, `AI should produce units (got ${sim.stats[1].unitsBuilt})`);
  assert.ok(sim.stats[1].harvested > 30, `AI should harvest crystals (got ${sim.stats[1].harvested})`);
  assert.ok(sim.stats[0].harvested > 30, `Player harvester should harvest crystals (got ${sim.stats[0].harvested})`);

  const aiActiveCombat = sim.units.filter((u) => u.team === 1 && u.type !== 'harvester');
  const movedOut =
    aiActiveCombat.some((u) => Math.hypot(u.x - neWorld.x, u.z - neWorld.z) > 22) ||
    sim.stats[1].kills > 0 ||
    sim.stats[1].unitsLost > 0;
  assert.ok(movedOut, 'AI should launch attack waves / engage across map');
});

// 29 (Test #31). 6-Player FFA & 3v3 Alliances (Shared Fog, Ally Non-Targeting, Multi-AI, Alliance Victory)
test('6-player multi-team & 3v3 alliances: 6 spawns, 5 AI controllers, shared ally fog, non-targeting, and alliance victory', () => {
  const map = generateMap('six_sector_ring');
  const slots = [
    { slotIndex: 0, isHuman: true, faction: 'chitin', difficulty: 'normal', allianceTeam: 1, colorIndex: 2 },
    { slotIndex: 1, isHuman: false, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
    { slotIndex: 2, isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 1, colorIndex: 1 },
    { slotIndex: 3, isHuman: false, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 2, colorIndex: 3 },
    { slotIndex: 4, isHuman: false, faction: 'glassbone', difficulty: 'normal', allianceTeam: 2, colorIndex: 4 },
    { slotIndex: 5, isHuman: false, faction: 'chitin', difficulty: 'hard', allianceTeam: 2, colorIndex: 5 },
  ];
  const sim = new Simulation(map, { slots, startingCredits: 3000, enableAI: true });

  assert.equal(sim.teams.length, 6, '6-player match must initialize 6 teams');
  assert.equal(sim.aiControllers.length, 5, '6-player match with 1 human must create 5 AI controllers');
  assert.equal(sim.isAllyTeam(0, 1), true);
  assert.equal(sim.isEnemyTeam(0, 1), false);
  assert.equal(sim.isAllyTeam(0, 2), true);
  assert.equal(sim.isEnemyTeam(0, 3), true);
  assert.equal(sim.isEnemyTeam(3, 5), false);

  // Every team has starting yard & refinery
  for (let t = 0; t < 6; t++) {
    assert.ok(
      sim.buildings.some((b) => b.team === t && b.type === 'yard'),
      `Team ${t} must have Construction Yard`
    );
    assert.ok(
      sim.buildings.some((b) => b.team === t && b.type === 'refinery'),
      `Team ${t} must have Refinery`
    );
  }

  // Allied team 1 shares Fog of War vision with human team 0 (updated on tick 1)
  sim.step(SIM_DT);
  const allyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.equal(sim.fog.isWorldVisible(allyYard.x, allyYard.z), true, 'Ally buildings must reveal Team 0 Fog of War');

  // Allied units do not attack each other
  const u0 = sim.spawnUnit(0, 'tank', 140, 140);
  const u1 = sim.spawnUnit(1, 'tank', 144, 140);
  const u0Hp = u0.hp;
  const u1Hp = u1.hp;
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.equal(u0.hp, u0Hp, 'Allied tank must not damage Team 0');
  assert.equal(u1.hp, u1Hp, 'Team 0 tank must not damage allied Team 1');

  // All 5 AI controllers step cleanly with zero NaNs
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  for (const u of sim.units) {
    assertAllFinite([u.x, u.y, u.z, u.hp], `6P unit(${u.id})`);
  }

  // Alliance victory: defeating all enemies (teams 3, 4, 5) ends game with winner === 0 while allies live
  for (const b of sim.buildings) {
    if (sim.isEnemyTeam(0, b.team)) b.hp = 0;
  }
  for (const u of sim.units) {
    if (sim.isEnemyTeam(0, u.team)) u.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true, 'Defeating all enemy alliance teams must trigger gameOver');
  assert.equal(sim.winner, 0, 'Human alliance must win when all enemy teams are defeated');
});

// 41 (Test #43). Fair Zero-Cheat Fog-of-War AI
test('Fair zero-cheat Fog-of-War AI: 1.0x income/build rates on all fair difficulties, zero stipends, and strictly scout-gated intel', () => {
  for (const [diff, cfg] of Object.entries(AI_DIFFICULTIES)) {
    if (cfg.unfair) continue;
    assert.equal(cfg.incomeMult, 1.0, `Difficulty ${diff} must have zero income cheat (1.0)`);
    assert.equal(cfg.buildRateMult, 1.0, `Difficulty ${diff} must have zero build-speed cheat (1.0)`);
  }

  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'brutal', enableAI: true });
  const aiCtrl = sim.aiControllers.find((c) => c.team === 1);
  assert.ok(aiCtrl, 'Team 1 AI controller must exist');
  assert.equal(aiCtrl.incomeMult, 1.0);
  assert.equal(aiCtrl.buildRateMult, 1.0);
  assert.equal(aiCtrl.knownEnemyBuildings.size, 0, 'AI starts with zero fog-of-war knowledge of enemy buildings');
  assert.equal(aiCtrl.knownEnemyUnits.size, 0, 'AI starts with zero fog-of-war knowledge of enemy units');

  // Step 5 seconds and confirm team 1 received zero cheat credit stipends
  const startCredits = sim.teams[1].credits;
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.ok(sim.teams[1].credits <= startCredits, 'Fair AI receives zero free credit stipends');
  assert.equal(
    aiCtrl.knownEnemyBuildings.size,
    0,
    'Without scouting player base, AI still has zero enemy building intel'
  );

  // Move a team 1 scout into player spawn sight -> intel updates legitimately through Fog of War
  const swWorld = sim.map.tileToWorld(sim.map.spawns[0].tx, sim.map.spawns[0].tz);
  sim.spawnUnit(1, 'scout', swWorld.x + 4, swWorld.z);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(aiCtrl.knownEnemyBuildings.size >= 1, 'Scout entering enemy sight discovers enemy buildings via team fog');
});

// 51. Full AI RTS Behavior: Brutal & Easy Base Expansion, Walls/Defenses, Research, Relay Capture & Zero Trickle Attacks
test('AI builds full base with walls/defenses/research, captures Salvage Relays, and avoids tiny trickle waves', () => {
  // Check Brutal AI over 12 minutes (14,400 ticks) on quadrant_megaplex
  const simBrutal = new Simulation({ mapId: 'quadrant_megaplex', difficulty: 'brutal', enableAI: true, seed: 741287 });
  const sp0B = simBrutal.map.tileToWorld(simBrutal.map.spawns[0].tx, simBrutal.map.spawns[0].tz);
  const tinyWavesBrutal = [];
  const origMoveB = simBrutal.issueMove.bind(simBrutal);
  simBrutal.issueMove = (ids, x, z, opts) => {
    if (opts?.attackMove && ids.length >= 1 && ids.length <= 3) {
      const first = simBrutal.units.find((u) => u.id === ids[0]);
      if (first?.team === 1 && Math.hypot(x - sp0B.x, z - sp0B.z) < 28) {
        tinyWavesBrutal.push({ time: simBrutal.time, count: ids.length });
      }
    }
    return origMoveB(ids, x, z, opts);
  };
  let maxBrutalRelays = 0;
  for (let t = 0; t < 14400; t++) {
    simBrutal.step(SIM_DT);
    if (t % 200 === 0 || t === 14399) {
      const ownedNow = simBrutal.salvageNodes.filter((n) => n.owner === 1).length;
      if (ownedNow > maxBrutalRelays) maxBrutalRelays = ownedNow;
    }
  }

  const brutalBlds = simBrutal.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const brutalWallBlds = brutalBlds.filter((b) => BUILDINGS[b.type]?.isWall);
  const brutalWalls = brutalWallBlds.length;
  const brutalDefs = brutalBlds.filter((b) => BUILDINGS[b.type]?.weapon).length;
  assert.ok(
    brutalBlds.length >= 14,
    `Brutal AI should expand a fortified base (>=14 structures, got ${brutalBlds.length})`
  );
  assert.ok(brutalWalls >= 4, `Brutal AI should fortify with perimeter walls (got ${brutalWalls})`);
  assert.ok(brutalDefs >= 2, `Brutal AI should build turrets/defenses (got ${brutalDefs})`);
  assert.ok(
    simBrutal.teams[1].research.size >= 1,
    `Brutal AI must research upgrades (got ${simBrutal.teams[1].research.size})`
  );
  assert.ok(maxBrutalRelays >= 1, `Brutal AI must capture Salvage Relays (peak got ${maxBrutalRelays})`);
  assert.equal(
    tinyWavesBrutal.length,
    0,
    `Brutal AI must not send tiny 1-3 unit trickle attacks (${JSON.stringify(tinyWavesBrutal)})`
  );

  // Verify AI builds crisp 1-tile-thick perimeter walls (zero 2x2 wall blocks or waffle grids)
  const bYard = brutalBlds.find((b) => b.type === 'yard') || brutalBlds[0];
  const wallSetB = new Set(brutalWallBlds.map((w) => w.tz * MAP_SIZE + w.tx));
  let wall2x2Count = 0;
  let distSum = 0;
  for (const w of brutalWallBlds) {
    distSum += Math.hypot(w.tx - bYard.tx, w.tz - bYard.tz);
    if (
      wallSetB.has(w.tz * MAP_SIZE + w.tx + 1) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx + 1)
    ) {
      wall2x2Count++;
    }
  }
  const avgWallDist = brutalWallBlds.length > 0 ? distSum / brutalWallBlds.length : 0;
  assert.equal(wall2x2Count, 0, `AI must never build 2x2 wall blobs or waffle grids (found ${wall2x2Count})`);
  assert.ok(avgWallDist >= 8, `AI walls must sit on the base perimeter (avgDist=${avgWallDist.toFixed(1)})`);

  // Check Easy AI over 8 minutes (9,600 ticks) on quadrant_megaplex
  const simEasy = new Simulation({ mapId: 'quadrant_megaplex', difficulty: 'easy', enableAI: true, seed: 741287 });
  const sp0E = simEasy.map.tileToWorld(simEasy.map.spawns[0].tx, simEasy.map.spawns[0].tz);
  const tinyWavesEasy = [];
  const origMoveE = simEasy.issueMove.bind(simEasy);
  simEasy.issueMove = (ids, x, z, opts) => {
    if (opts?.attackMove && ids.length >= 1 && ids.length <= 3) {
      const first = simEasy.units.find((u) => u.id === ids[0]);
      if (first?.team === 1 && Math.hypot(x - sp0E.x, z - sp0E.z) < 28) {
        tinyWavesEasy.push({ time: simEasy.time, count: ids.length });
      }
    }
    return origMoveE(ids, x, z, opts);
  };
  for (let t = 0; t < 9600; t++) simEasy.step(SIM_DT);

  const easyBlds = simEasy.buildings.filter((b) => b.team === 1 && b.hp > 0);
  assert.ok(
    easyBlds.length >= 6,
    `Easy AI should build out its base instead of stalling at 3-4 buildings (got ${easyBlds.length})`
  );
  assert.equal(
    tinyWavesEasy.length,
    0,
    `Easy AI must not send annoying 1-3 unit trickle attacks (${JSON.stringify(tinyWavesEasy)})`
  );
});

// 79. Wave 3 Layer 1: AIPerception (Strict FoW, Stealth Parks, Vault Guards, Exposed Relics, Memory Decay)
test('Wave 3 Layer 1 AIPerception: strict FoW, Stealth Bio-Park concealment, Vault guards, exposed relics & 16s memory decay', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);

  // Strict FoW at match start: zero un-scouted enemy buildings, units, or sleepers
  const snap0 = perc.update(1.0);
  assert.equal(snap0.knownEnemyBuildings.size, 0, 'Un-scouted enemy buildings must not appear in perception');
  assert.equal(snap0.knownEnemyUnits.size, 0, 'Un-scouted enemy units must not appear in perception');

  // Un-triggered enemy Sleeper stays invisible even when directly scouted (placed near SW, away from NE base)
  const sw = sim.map.spawns[0];
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const sleeper = sim.placeBuilding(0, 'sleeper', sw.tx + 6, sw.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(sleeper, 'Sleeper should place');
  const sleeperRec = sim.sleepers.registerSleeper(sleeper);
  assert.ok(sleeperRec);
  sim.sleepers.update(46.0);
  assert.equal(sleeperRec.stealthed, true, 'Sleeper arms into stealth after grace timer');
  const scout = sim.spawnUnit(1, 'scout', sleeper.x + 12, sleeper.z);
  const snapSleeper = perc.update(1.0);
  assert.equal(
    snapSleeper.knownEnemyBuildings.has(sleeper.id),
    false,
    'Disguised un-sprung Sleeper must stay concealed in perception'
  );

  // Stealth Bio-Park conceals distant enemy unit until revealed within proximity
  const park = sim.map.stealthParks?.[0];
  if (park) {
    const hiddenEnemy = sim.spawnUnit(0, 'droid', park.x, park.z);
    sim.setUnitStance([hiddenEnemy.id], 'hold');
    hiddenEnemy.x = park.x;
    hiddenEnemy.z = park.z;
    // Place AI scout 15u away (within sight 11*2=22u, outside stealth detector radius)
    scout.x = park.x + 15;
    scout.z = park.z;
    sim.setUnitStance([scout.id], 'hold');
    sim.hazards?.update?.(SIM_DT);
    assert.equal(
      sim.hazards.isUnitConcealed(hiddenEnemy, 1),
      true,
      'Enemy inside Stealth Bio-Park is concealed from Team 1'
    );
    const snapStealth = perc.update(1.0);
    assert.equal(
      snapStealth.knownEnemyUnits.has(hiddenEnemy.id),
      false,
      'Enemy inside Stealth Bio-Park must remain concealed outside reveal radius'
    );
    hiddenEnemy.hp = 0;
  }

  // Neutral Vault guard discovery via FoW
  const vault = sim.guardedVaults?.[0] || sim.map.guardedVaults?.[0];
  if (vault) {
    const guard =
      sim.units.find((u) => u.hp > 0 && u.isNeutralGuard && Math.hypot(u.x - vault.x, u.z - vault.z) < 12) ||
      sim.units.find((u) => u.hp > 0 && u.team === -1);
    if (guard) {
      scout.x = guard.x + 2;
      scout.z = guard.z;
      const snapGuard = perc.update(1.0);
      assert.ok(snapGuard.knownNeutralGuards.size >= 1, 'Scouting neutral Vault guard populates knownNeutralGuards');
    }
  }

  // Exposed Relic global intel (when carried by a unit, exposedRelics surfaces it globally)
  const relic = sim.relics?.[0];
  if (relic) {
    const carrier = sim.spawnUnit(0, 'scout', sw.tx * TILE_SIZE, sw.tz * TILE_SIZE);
    relic.carrierId = carrier.id;
    relic.x = carrier.x;
    relic.z = carrier.z;
    const snapRelic = perc.update(1.0);
    assert.ok(snapRelic.exposedRelics.length >= 1, 'Carried Relic must surface in global exposedRelics intel');
  }

  // 16s unit memory decay vs persistent buildings pruned when tile seen empty
  const enemyPwr = sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const enemyTank = sim.spawnUnit(0, 'tank', enemyPwr.x + 4, enemyPwr.z);
  scout.x = enemyPwr.x + 2;
  scout.z = enemyPwr.z;
  const snapSeen = perc.update(1.0);
  assert.ok(snapSeen.knownEnemyBuildings.has(enemyPwr.id), 'Scouted enemy building enters knownEnemyBuildings');
  assert.ok(snapSeen.knownEnemyUnits.has(enemyTank.id), 'Scouted enemy unit enters knownEnemyUnits');

  // Move scout far away back to NE and advance sim.time past UNIT_MEMORY_DECAY_SEC (16s)
  scout.x = neW.x;
  scout.z = neW.z;
  sim.time += UNIT_MEMORY_DECAY_SEC + 2.0;
  const snapDecayed = perc.update(1.0);
  assert.equal(
    snapDecayed.knownEnemyUnits.has(enemyTank.id),
    false,
    'Enemy unit memory must decay after 16s out of vision'
  );
  assert.equal(
    snapDecayed.knownEnemyBuildings.has(enemyPwr.id),
    true,
    'Enemy building memory must persist out of vision'
  );

  // Destroy building while un-observed, then re-scout tile -> building memory pruned when tile seen empty
  enemyPwr.hp = 0;
  sim._cleanupDead();
  scout.x = enemyPwr.x + 2;
  scout.z = enemyPwr.z;
  const snapPruned = perc.update(1.0);
  assert.equal(
    snapPruned.knownEnemyBuildings.has(enemyPwr.id),
    false,
    'Destroyed building memory must be pruned once tile is seen empty'
  );
});

// 80. Wave 3 Layer 2: AIInfluenceMap (36x36 Grids, Zero NaNs, Safest/Attack/Expansion Queries)
test('Wave 3 Layer 2 AIInfluenceMap: 36x36 Float32Array grids, 0 NaNs, and safest/attack/expansion spatial queries', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const sw = sim.map.spawns[0];
  const swW = sim.map.tileToWorld(sw.tx, sw.tz);

  // Spawn a visible threat near NE to populate threat/vulnerability/control/flank layers
  sim.spawnUnit(0, 'tank', neW.x - 10, neW.z + 10);
  const snap = perc.update(1.0);

  assert.equal(GRID_SIZE, 36);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(sim, 1, snap, true);

  const gridNames = ['threat', 'control', 'vulnerability', 'resource', 'flankCorridor'];
  for (const name of gridNames) {
    const arr = imap[name];
    assert.ok(arr instanceof Float32Array, `AIInfluenceMap.${name} must be Float32Array`);
    assert.equal(arr.length, 36 * 36, `AIInfluenceMap.${name} must have 1296 cells`);
    assertAllFinite(arr, `AIInfluenceMap.${name}`);
  }

  const safe = imap.findSafestTile(neW.x, neW.z, 2, 36);
  assert.ok(
    safe && Number.isFinite(safe.x) && Number.isFinite(safe.z),
    'findSafestTile must return finite coordinates'
  );

  const entry = imap.findBestAttackEntry(swW.x, swW.z, true);
  assert.ok(
    entry && Number.isFinite(entry.x) && Number.isFinite(entry.z),
    'findBestAttackEntry must return finite flank/attack entry'
  );

  const exp = imap.findBestExpansionSpot(neW.x, neW.z);
  assert.ok(
    exp && Number.isFinite(exp.x) && Number.isFinite(exp.z),
    'findBestExpansionSpot must return finite expansion spot'
  );
});

// 81. Wave 3 Layer 3: AIUtilityBrain (Personalities, Deterministic Selection, Wave Size & Strategic Decisions)
test('Wave 3 Layer 3 AIUtilityBrain: 5 personalities, deterministic selectPersonality, non-trickle wave size & strategic decisions', () => {
  const expectedKeys = ['turtle', 'harass', 'boom', 'relic_hunter', 'siege'];
  for (const key of expectedKeys) {
    assert.ok(AI_PERSONALITIES[key], `AI_PERSONALITIES must define '${key}'`);
  }

  const pA = selectPersonality(1, 'ironbloom', 'hard', 4242);
  const pB = selectPersonality(1, 'ironbloom', 'hard', 4242);
  assert.equal(pA, pB, 'selectPersonality must be deterministic for identical inputs');
  assert.ok(expectedKeys.includes(pA), `selectPersonality returned valid personality (${pA})`);

  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  const ne = sim.map.spawns[1];
  sim.teams[1].credits = 6000;
  sim.teams[1].alloy = 2500;
  sim.placeBuilding(1, 'power', ne.tx + 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'tech', ne.tx - 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  const snap = perc.update(1.0);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(sim, 1, snap, true);

  const brain = new AIUtilityBrain(1, 'glassbone', AI_DIFFICULTIES.brutal, 4242);
  const goal = brain.evaluate(sim, snap, imap, 1.5);
  assert.ok(goal && goal.topGoal && goal.scores, 'evaluate must return goal state and utility scores');
  assert.ok(goal.targetWaveSize >= 5, `Non-trickle targetWaveSize must be >= 5 (got ${goal.targetWaveSize})`);

  // executeStrategicDecisions selects canonical Doctrine, Directive, Black Market / Bounty cleanly
  sim.time = 150;
  brain.executeStrategicDecisions(sim, snap, goal);
  const chosenDoctrine = sim.strategy?.doctrines?.[1];
  assert.ok(
    chosenDoctrine && DOCTRINES[chosenDoctrine],
    `AIUtilityBrain must pick a canonical Doctrine when Tech Lab is online (got ${chosenDoctrine})`
  );
});

// 82. Wave 3 Layer 4: AIEconomicSolver (Rate Solver, Geo-Tap, Power Adjacency, Wall Bastion, Crisp 1-Tile Walls & Counter Matrix)
test('Wave 3 Layer 4 AIEconomicSolver: rate solver, geotap on geoVent, power adjacency, 1-tile walls (0 2x2 blobs) & counter matrix', () => {
  const sim = new Simulation({
    mapId: 'neon_undercity',
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
    enableAI: false,
  });
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const snap = perc.update(1.0);

  // Rate solver returns finite income & drain metrics
  const myBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const myUnits = sim.units.filter((u) => u.team === 1 && u.hp > 0);
  const rates = solver.computeEconomyRates(sim.teams[1], myBldgs, myUnits);
  assert.ok(
    rates && Number.isFinite(rates.vtxPerMin) && Number.isFinite(rates.alloyPerMin),
    'computeEconomyRates returns finite rates'
  );

  // Geo-Tap placement snaps directly onto a known geoVent
  const ne = sim.map.spawns[1];
  if (sim.map.geoVents?.length > 0) {
    const vent = sim.map.geoVents[0];
    // Place an outpost building near vent so it is inside influence & visible
    const nearTx = Math.max(4, Math.min(MAP_SIZE - 6, vent.tx + 3));
    const nearTz = Math.max(4, Math.min(MAP_SIZE - 6, vent.tz));
    sim.placeBuilding(1, 'power', nearTx, nearTz, { free: true, instant: true, ignoreInfluence: true });
    const snapVent = perc.update(1.0);
    const updatedBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
    const geoSpot = solver.findBuildSpot('geotap', updatedBldgs, snapVent, null);
    if (geoSpot) {
      const dist = Math.hypot(geoSpot.tx - vent.tx, geoSpot.tz - vent.tz);
      assert.ok(dist <= 2.5, `geotap build spot should sit on geoVent (dist=${dist.toFixed(1)})`);
    }
  }

  // Power adjacency & crisp 1-tile perimeter walls (0 2x2 blobs)
  assert.equal(typeof solver._countPowerAdjacencyNeighbors, 'function');
  assert.equal(typeof solver._countAdjacentWalls, 'function');
  for (let i = 0; i < 6; i++) {
    const tx = ne.tx - 5 + i;
    const tz = ne.tz - 5;
    sim.placeBuilding(1, 'wall', tx, tz, { free: true, instant: true, ignoreInfluence: true });
  }
  const wallBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const wallSet = solver._buildWallSet(wallBldgs);
  assert.equal(
    solver.wouldCreateWall2x2(wallSet, ne.tx - 4, ne.tz - 4),
    false,
    'Single adjacent wall below line does not form 2x2 yet'
  );
  sim.placeBuilding(1, 'wall', ne.tx - 4, ne.tz - 4, { free: true, instant: true, ignoreInfluence: true });
  const wallSet2 = solver._buildWallSet(sim.buildings.filter((b) => b.team === 1 && b.hp > 0));
  assert.equal(
    solver.wouldCreateWall2x2(wallSet2, ne.tx - 5, ne.tz - 4),
    true,
    'wouldCreateWall2x2 must detect and reject 2x2 wall blobs'
  );
  assert.equal(countWall2x2Blobs(sim, 1), 0, 'Crisp 1-tile wall line must have 0 2x2 blobs');

  // Counter-unit matrix responds to observed enemy air / swarm / heavy armor threats
  sim.teams[1].credits = 6000;
  sim.teams[1].alloy = 2500;
  sim.placeBuilding(1, 'power', ne.tx + 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'droidbay', ne.tx + 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'factory', ne.tx - 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'radar', ne.tx - 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'tech', ne.tx + 2, ne.tz - 4, { free: true, instant: true, ignoreInfluence: true });
  const bldgsFull = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  // Provide sufficient harvesters so vehicle counter-unit matrix selects combat counters instead of topping up harvesters
  const unitsWithHarvs = [
    ...myUnits,
    { id: 9901, type: 'harvester', team: 1, hp: 500 },
    { id: 9902, type: 'harvester', team: 1, hp: 500 },
    { id: 9903, type: 'harvester', team: 1, hp: 500 },
    { id: 9904, type: 'harvester', team: 1, hp: 500 },
  ];

  const airSnap = { ...snap, observedThreats: { air: 6, swarm: 0, heavy: 0, infantry: 0, walls: 0 } };
  const antiAirPick = solver.chooseNextUnit('droid', sim.teams[1], bldgsFull, unitsWithHarvs, airSnap, null);
  assert.equal(
    antiAirPick,
    'rocket',
    `Observed enemy air threat should trigger anti-air rocket counter (got ${antiAirPick})`
  );

  const swarmSnap = { ...snap, observedThreats: { air: 0, swarm: 8, heavy: 0, infantry: 0, walls: 0 } };
  const antiSwarmPicks = new Set();
  for (let i = 0; i < 12; i++) {
    const pick = solver.chooseNextUnit('vehicle', sim.teams[1], bldgsFull, unitsWithHarvs, swarmSnap, null);
    if (pick) antiSwarmPicks.add(pick);
  }
  assert.ok(
    antiSwarmPicks.has('empwalker') || antiSwarmPicks.has('flamer'),
    `Observed enemy swarm threat should include empwalker/flamer counter (got ${[...antiSwarmPicks].join(',')})`
  );

  const armorSnap = { ...snap, observedThreats: { air: 0, swarm: 0, heavy: 10, infantry: 0, walls: 0 } };
  const antiArmorPicks = new Set();
  for (let i = 0; i < 16; i++) {
    const pick = solver.chooseNextUnit('vehicle', sim.teams[1], bldgsFull, unitsWithHarvs, armorSnap, null);
    if (pick) antiArmorPicks.add(pick);
  }
  assert.ok(
    antiArmorPicks.has('railgun') || antiArmorPicks.has('tank'),
    `Observed enemy heavy armor should include railgun/tank counter (got ${[...antiArmorPicks].join(',')})`
  );
});

// 83. Wave 3 Layer 5: AISquadCommander (Zero-Trickle Waves, Capped Scouts, Retreat Micro, Relay Capture & Vault Guard Avoidance)
test('Wave 3 Layer 5 AISquadCommander: zero-trickle waves, capped scouts, <32%->70% repair retreat, relay capture & vault avoidance', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const cmd = new AISquadCommander(sim, 1, AI_DIFFICULTIES.brutal);

  // Record issueMove calls to verify zero 1-3 unit attackMove trickles and scout { attackMove: false } cap <= 2
  const moveLog = [];
  const origIssueMove = sim.issueMove.bind(sim);
  sim.issueMove = (ids, wx, wz, opts = {}) => {
    moveLog.push({ ids: [...ids], wx, wz, attackMove: Boolean(opts?.attackMove) });
    return origIssueMove(ids, wx, wz, opts);
  };

  // Spawn 3 scouts (should cap scout assignments <= 2, with attackMove: false)
  sim.spawnUnit(1, 'scout', neW.x - 3, neW.z + 2);
  sim.spawnUnit(1, 'scout', neW.x - 4, neW.z + 2);
  sim.spawnUnit(1, 'scout', neW.x - 5, neW.z + 2);
  sim.time = 100;
  let snap = perc.update(1.0);
  imap.update(sim, 1, snap, true);
  cmd.update(1.0, snap, imap, { topGoal: 'launchAttack', shouldAttackWave: false, targetWaveSize: 6 });

  assert.ok(cmd.scoutingUnitIds.size <= 2, `Active scouts must be capped <= 2 (got ${cmd.scoutingUnitIds.size})`);
  const trickleCalls = moveLog.filter((m) => m.attackMove && m.ids.length >= 1 && m.ids.length <= 3);
  assert.equal(trickleCalls.length, 0, 'Must never issue 1-3 unit attackMove trickle waves');

  // Hard/Brutal <32% -> >70% repair retreat micro
  const depot = sim.placeBuilding(1, 'repairbay', ne.tx + 4, ne.tz + 2, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(depot, 'Repair Depot should place for retreat micro');
  const hurtTank = sim.spawnUnit(1, 'tank', neW.x - 16, neW.z + 16);
  hurtTank.hp = Math.floor(hurtTank.maxHp * 0.25); // < 32%
  snap = perc.update(1.0);
  cmd.update(1.0, snap, imap, { topGoal: 'expandEconomy', shouldAttackWave: false, targetWaveSize: 6 });
  assert.ok(
    cmd.retreatingUnitIds.has(hurtTank.id),
    'Unit below 32% HP on Brutal must enter retreatingUnitIds toward Repair Depot'
  );

  hurtTank.hp = Math.ceil(hurtTank.maxHp * 0.78); // > 70%
  snap = perc.update(1.0);
  cmd.update(1.0, snap, imap, { topGoal: 'expandEconomy', shouldAttackWave: false, targetWaveSize: 6 });
  assert.equal(cmd.retreatingUnitIds.has(hurtTank.id), false, 'Unit healed above 70% HP must leave retreatingUnitIds');

  // Salvage Relay capture assignment
  const relay = sim.salvageNodes?.[0];
  if (relay) {
    const capScout = sim.spawnUnit(1, 'droid', relay.x + 3, relay.z);
    snap = perc.update(1.0);
    imap.update(sim, 1, snap, true);
    cmd.update(1.0, snap, imap, { topGoal: 'captureObjectives', shouldAttackWave: false, targetWaveSize: 6 });
    assert.ok(
      cmd.relayCaptureAssignments.size >= 1 || capScout.path?.length > 0 || capScout.moveTarget,
      'AISquadCommander assigns unit to capture neutral Salvage Relay'
    );
  }

  // Vault guard avoidance: 1 lone unit must NOT attack a guarded vault (requires >= 3 combat units)
  const vault = sim.guardedVaults?.[0];
  if (vault && !vault.captured) {
    assert.equal(cmd.vaultRaidAssignments.size, 0, 'Guarded Vault must not be raided by < 3 units');
  }
});

// 84. Wave 3 Unfair Mode Isolation (1.0x Fair Ladder vs Opt-In 1.4x Unfair) & AI Tournament Smoke
test('Wave 3 unfair difficulty isolation (fair 1.0x vs opt-in 1.4x Insane) & ai-tournament.mjs 1-match smoke', async () => {
  // Verify fair ladder is strictly 1.0x income & 1.0x build speed with unfair falsy
  for (const diff of ['easy', 'normal', 'hard', 'brutal']) {
    const cfg = AI_DIFFICULTIES[diff];
    assert.ok(cfg, `AI_DIFFICULTIES.${diff} must exist`);
    assert.equal(cfg.incomeMult, 1.0, `${diff} incomeMult must be strictly 1.0`);
    assert.equal(cfg.buildRateMult, 1.0, `${diff} buildRateMult must be strictly 1.0`);
    assert.ok(!cfg.unfair, `${diff} must not be marked unfair`);
  }

  // Verify opt-in unfair mode exposes exact 1.4x bonuses & label
  const unfair = AI_DIFFICULTIES.unfair;
  assert.ok(unfair, 'AI_DIFFICULTIES.unfair must exist');
  assert.equal(unfair.incomeMult, 1.4);
  assert.equal(unfair.buildRateMult, 1.4);
  assert.equal(unfair.unfair, true);
  assert.ok(
    unfair.label.includes('Insane') && /1\.4[x×]/.test(unfair.label),
    `Expected labeled Insane (Unfair 1.4x), got '${unfair.label}'`
  );

  // Verify unfair speeds AI production/income while fair brutal does NOT get hidden bonuses
  const simFair = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'brutal',
    seed: 777,
    enableAI: true,
  });
  const simUnfair = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'unfair',
    seed: 777,
    enableAI: true,
  });
  assert.equal(simFair.aiControllers[0].incomeMult, 1.0, 'Brutal AI controller incomeMult must be 1.0');
  assert.equal(simFair.aiControllers[0].buildRateMult, 1.0, 'Brutal AI controller buildRateMult must be 1.0');
  assert.equal(simUnfair.aiControllers[0].incomeMult, 1.4, 'Unfair AI controller incomeMult must be 1.4');
  assert.equal(simUnfair.aiControllers[0].buildRateMult, 1.4, 'Unfair AI controller buildRateMult must be 1.4');

  // Build speed & income comparison: place identical power plants on brutal vs unfair
  const neF = simFair.map.spawns[1];
  const neU = simUnfair.map.spawns[1];
  const pF = simFair.placeBuilding(1, 'power', neF.tx + 4, neF.tz - 1, { free: true, ignoreInfluence: true });
  const pU = simUnfair.placeBuilding(1, 'power', neU.tx + 4, neU.tz - 1, { free: true, ignoreInfluence: true });
  assert.ok(pF && pU);
  for (let i = 0; i < 40; i++) {
    simFair.step(SIM_DT);
    simUnfair.step(SIM_DT);
  }
  assert.ok(
    Math.abs(simUnfair.teams[1].alloyIncome - simFair.teams[1].alloyIncome * 1.4) < 0.05,
    `Unfair AI alloyIncome (${simUnfair.teams[1].alloyIncome}) must be 1.4x fair Brutal (${simFair.teams[1].alloyIncome})`
  );
  assert.ok(
    pU.buildProgress > pF.buildProgress + 0.05,
    `Unfair AI buildProgress (${pU.buildProgress.toFixed(2)}) must outpace fair Brutal (${pF.buildProgress.toFixed(2)})`
  );

  // Run 1-match 1200-tick AI tournament smoke test
  const tourney = await runTournament({ matches: 1, ticks: 1200, silent: true });
  assert.equal(tourney.passed, true, `runTournament smoke failed: ${(tourney.failures || []).join('; ')}`);
  assert.equal(tourney.failures.length, 0);
});
