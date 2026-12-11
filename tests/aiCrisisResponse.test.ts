import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  AIPerception,
  type AIFogLike,
  type AIPerceptionSnapshot,
  type AISimulationLike,
} from '../src/game/ai/perception.js';
import {
  computeCrisisWavePolicy,
  evaluateCrisisState,
  findCoreHeistTarget,
  getCrisisTargetPriorityBonus,
} from '../src/game/ai/crisisResponse.js';

function createFogStub(
  visibleFn: (wx: number, wz: number) => boolean,
  exploredFn?: (wx: number, wz: number) => boolean
): AIFogLike {
  return {
    isWorldVisible: visibleFn,
    isWorldExplored: exploredFn || visibleFn,
  };
}

function makeBaseSim(overrides: Partial<AISimulationLike> = {}): AISimulationLike {
  return {
    time: 100,
    gameMode: 'skirmish',
    teams: [{ allianceTeam: 0 }, { allianceTeam: 1 }],
    buildings: [{ id: 1, type: 'yard', team: 1, x: 40, z: 40, tx: 10, tz: 10, w: 3, h: 3, hp: 1500, maxHp: 1500 }],
    units: [],
    isEnemyTeam: (a, b) => a !== b,
    isAllyTeam: (a, b) => a === b,
    mutators: { relicVictory: true, sacredVictory: true, wonders: true },
    ...overrides,
  };
}

function makeBaseSnap(overrides: Partial<AIPerceptionSnapshot> = {}): Partial<AIPerceptionSnapshot> {
  return {
    time: 100,
    team: 1,
    myBuildings: [{ id: 1, type: 'yard', team: 1, x: 40, z: 40, tx: 10, tz: 10, w: 3, h: 3, hp: 1500, maxHp: 1500 }],
    myUnits: [],
    knownEnemyBuildings: new Map(),
    knownEnemyUnits: new Map(),
    knownRelics: [],
    exposedRelics: [],
    visibleRelics: [],
    knownSacredSites: [],
    inferredEnemyBases: [],
    inferredEnemySpawns: [
      {
        x: 220,
        z: 220,
        tx: 55,
        tz: 55,
        spawnIndex: 0,
        likelihood: 0.9,
        explored: false,
        confirmed: false,
        kind: 'spawn',
      },
    ],
    wonderPingTarget: null,
    ionStormActive: false,
    acidSurgeActive: false,
    ...overrides,
  };
}

function makeSocketedRelic(id: number, socketBuildingId: number, x: number, z: number, visible = true) {
  return {
    id,
    x,
    z,
    carrierId: null,
    carrierTeam: -1,
    socketBuildingId,
    socketTeam: 0,
    exposed: true,
    visible,
    cooldown: 0,
    lastSeen: 100,
  };
}

test('Crisis 3-stage escalation: pre-countdown alert, >180s alert, 60-180s mobilize, <=60s desperation', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;

  // 1. Pre-countdown alert: enemy holds 2/3 Singularity Cores
  const sim2Cores = makeBaseSim({
    relics: {
      relics: [
        { id: 1, x: 200, z: 200, exposed: true, socketBuildingId: 50, socketTeam: 0 },
        { id: 2, x: 200, z: 200, exposed: true, socketBuildingId: 50, socketTeam: 0 },
        { id: 3, x: 120, z: 120, exposed: true, socketBuildingId: null, socketTeam: -1 },
      ],
      ascendance: { active: false, team: -1, timeLeft: 300, duration: 300, totalCores: 3 },
      getHudSummary: () => ({ teamCounts: { 0: 2, 1: 0 } }),
    },
  });
  const snap2Cores = makeBaseSnap({
    knownRelics: [
      {
        id: 1,
        x: 200,
        z: 200,
        carrierId: null,
        carrierTeam: -1,
        socketBuildingId: 50,
        socketTeam: 0,
        exposed: true,
        visible: false,
        cooldown: 0,
        lastSeen: 100,
      },
      {
        id: 2,
        x: 200,
        z: 200,
        carrierId: null,
        carrierTeam: -1,
        socketBuildingId: 50,
        socketTeam: 0,
        exposed: true,
        visible: false,
        cooldown: 0,
        lastSeen: 100,
      },
    ],
  });
  const preAlert = evaluateCrisisState(sim2Cores, 1, snap2Cores, isEnemy, 'hard');
  assert.equal(preAlert.stage, 'alert');
  assert.equal(preAlert.kind, 'relic');
  assert.equal(preAlert.enemyTeam, 0);
  assert.equal(preAlert.enemyCoreCount, 2);
  assert.equal(preAlert.targetBuildingId, 50);
  assert.deepEqual(preAlert.targetPos, { x: 200, z: 200 });
  assert.equal(preAlert.suppressRetreatMicro, false);
  assert.equal(preAlert.forceMilitarySpend, false);
  assert.equal(preAlert.maxDefenseFraction, 1.0);

  // 2. Active countdown > 180s -> alert
  const sim240 = makeBaseSim({
    relics: {
      ascendance: { active: true, team: 0, timeLeft: 240, duration: 300, totalCores: 3 },
      getHudSummary: () => ({ teamCounts: { 0: 3, 1: 0 } }),
    },
  });
  const c240 = evaluateCrisisState(sim240, 1, snap2Cores, isEnemy, 'hard');
  assert.equal(c240.stage, 'alert');
  assert.equal(c240.timeLeft, 240);
  assert.equal(c240.enemyCoreCount, 3);
  assert.equal(c240.forceMilitarySpend, false);
  assert.equal(c240.maxDefenseFraction, 1.0);

  // 3. Active countdown 120s (between 90s and 180s) -> mobilize, suppressRetreatMicro=false
  const sim120 = makeBaseSim({
    relics: { ascendance: { active: true, team: 0, timeLeft: 120, duration: 300, totalCores: 3 } },
  });
  const c120 = evaluateCrisisState(sim120, 1, snap2Cores, isEnemy, 'hard');
  assert.equal(c120.stage, 'mobilize');
  assert.equal(c120.suppressRetreatMicro, false);
  assert.equal(c120.forceMilitarySpend, true);
  assert.equal(c120.maxDefenseFraction, 0.3);

  // 4. Active countdown 80s (in mobilize < 90s) -> mobilize, suppressRetreatMicro=true
  const sim80 = makeBaseSim({
    relics: { ascendance: { active: true, team: 0, timeLeft: 80, duration: 300, totalCores: 3 } },
  });
  const c80 = evaluateCrisisState(sim80, 1, snap2Cores, isEnemy, 'hard');
  assert.equal(c80.stage, 'mobilize');
  assert.equal(c80.suppressRetreatMicro, true);
  assert.equal(c80.forceMilitarySpend, true);
  assert.equal(c80.maxDefenseFraction, 0.3);

  // 5. Active countdown <= 60s -> desperation
  const sim45 = makeBaseSim({
    relics: { ascendance: { active: true, team: 0, timeLeft: 45, duration: 300, totalCores: 3 } },
  });
  const c45 = evaluateCrisisState(sim45, 1, snap2Cores, isEnemy, 'hard');
  assert.equal(c45.stage, 'desperation');
  assert.equal(c45.suppressRetreatMicro, true);
  assert.equal(c45.forceMilitarySpend, true);
  assert.equal(c45.maxDefenseFraction, 0.0);
});

test('Crisis pre-countdown alerts for Stage-2 Wonder, 2/3 Sacred Sites, and Monolith Siege attacker clock', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;

  // Stage-2 Wonder scouted in knownEnemyBuildings
  const wonderMap = new Map([
    [
      77,
      {
        id: 77,
        type: 'wonder',
        team: 0,
        x: 190,
        z: 185,
        tx: 47,
        tz: 46,
        w: 4,
        h: 4,
        lastSeen: 99,
        isDefense: false,
        isProduction: false,
        isYard: false,
        hpEst: 2500,
        maxHp: 2500,
        wonderStage: 2,
      },
    ],
  ]);
  const cWonderPre = evaluateCrisisState(
    makeBaseSim(),
    1,
    makeBaseSnap({ knownEnemyBuildings: wonderMap }),
    isEnemy,
    'brutal'
  );
  assert.equal(cWonderPre.stage, 'alert');
  assert.equal(cWonderPre.kind, 'wonder');
  assert.equal(cWonderPre.targetBuildingId, 77);
  assert.deepEqual(cWonderPre.targetPos, { x: 190, z: 185 });

  // 2/3 known Sacred Sites owned by enemy
  const cSacredPre = evaluateCrisisState(
    makeBaseSim(),
    1,
    makeBaseSnap({
      knownSacredSites: [
        { id: 's1', tx: 25, tz: 25, x: 100, z: 100, owner: 0, captureTeam: -1, captureProgress: 0, lastSeen: 95 },
        { id: 's2', tx: 40, tz: 40, x: 160, z: 160, owner: 0, captureTeam: -1, captureProgress: 0, lastSeen: 95 },
      ],
    }),
    isEnemy,
    'normal'
  );
  assert.equal(cSacredPre.stage, 'alert');
  assert.equal(cSacredPre.kind, 'sacred');
  assert.deepEqual(cSacredPre.targetPos, { x: 100, z: 100 }); // closer to home (40,40)

  // Monolith Siege attacker clock <= 150s triggers mobilize, <= 60s triggers desperation; defender stays none
  const siegeSim = makeBaseSim({
    gameMode: 'monolith_siege',
    teams: [
      { allianceTeam: 0, siegeRole: 'defender' },
      { allianceTeam: 1, siegeRole: 'attacker' },
    ],
    monolithSiege: { active: true, clockRemainingSec: 120, siegeDurationSec: 1200 },
  });
  const cAttacker = evaluateCrisisState(siegeSim, 1, makeBaseSnap(), isEnemy, 'hard');
  assert.equal(cAttacker.stage, 'mobilize');
  assert.equal(cAttacker.kind, 'siege_clock');
  assert.equal(cAttacker.timeLeft, 120);

  const cDefender = evaluateCrisisState(siegeSim, 0, makeBaseSnap(), (t) => t === 1, 'hard');
  assert.equal(cDefender.stage, 'none');
});

test('Simultaneous countdowns pick shortest timeLeft regardless of kind', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;
  const sim = makeBaseSim({
    strategy: { wonderVictory: { active: true, team: 0, buildingId: 88, timeLeft: 145, duration: 240 } },
    worldMechanics: { sacredVictory: { active: true, team: 0, timeLeft: 110, duration: 240 } },
    relics: { ascendance: { active: true, team: 0, timeLeft: 48, duration: 300, totalCores: 3 } },
  });
  const snap = makeBaseSnap({
    wonderPingTarget: { x: 210, z: 210, team: 0, time: 95 },
    knownSacredSites: [
      { id: 's1', tx: 30, tz: 30, x: 120, z: 120, owner: 0, captureTeam: -1, captureProgress: 0, lastSeen: 95 },
    ],
    knownRelics: [
      {
        id: 1,
        x: 180,
        z: 170,
        carrierId: null,
        carrierTeam: -1,
        socketBuildingId: 61,
        socketTeam: 0,
        exposed: true,
        visible: false,
        cooldown: 0,
        lastSeen: 95,
      },
    ],
  });

  const c1 = evaluateCrisisState(sim, 1, snap, isEnemy, 'brutal');
  assert.equal(c1.kind, 'relic');
  assert.equal(c1.stage, 'desperation');
  assert.equal(c1.timeLeft, 48);
  assert.equal(c1.targetBuildingId, 61);

  // Now make Sacred shortest (85s) vs Wonder (145s) vs Relic (210s)
  sim.relics!.ascendance!.timeLeft = 210;
  sim.worldMechanics!.sacredVictory!.timeLeft = 85;
  const c2 = evaluateCrisisState(sim, 1, snap, isEnemy, 'brutal');
  assert.equal(c2.kind, 'sacred');
  assert.equal(c2.stage, 'mobilize');
  assert.equal(c2.timeLeft, 85);
  assert.deepEqual(c2.targetPos, { x: 120, z: 120 });

  // Now make Wonder shortest (55s)
  sim.strategy!.wonderVictory!.timeLeft = 55;
  const c3 = evaluateCrisisState(sim, 1, snap, isEnemy, 'brutal');
  assert.equal(c3.kind, 'wonder');
  assert.equal(c3.stage, 'desperation');
  assert.equal(c3.timeLeft, 55);
  assert.deepEqual(c3.targetPos, { x: 210, z: 210 });
  assert.equal(c3.targetBuildingId, null); // Unscouted wonder resolves via ping, no FoW buildingId leak
});

test('Difficulty gating: Easy stays none while Normal, Hard, Brutal, and Unfair trigger crisis', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;
  const sim = makeBaseSim({
    relics: { ascendance: { active: true, team: 0, timeLeft: 30, duration: 300, totalCores: 3 } },
  });
  const snap = makeBaseSnap();

  const easyStr = evaluateCrisisState(sim, 1, snap, isEnemy, 'easy');
  assert.equal(easyStr.stage, 'none');
  assert.equal(easyStr.kind, null);

  const easyObj = evaluateCrisisState(sim, 1, snap, isEnemy, { id: 'easy' });
  assert.equal(easyObj.stage, 'none');

  for (const diff of ['normal', 'hard', 'brutal', 'unfair']) {
    const res = evaluateCrisisState(sim, 1, snap, isEnemy, diff);
    assert.equal(res.stage, 'desperation', `Expected ${diff} to enter desperation at 30s`);
    assert.equal(res.kind, 'relic');
  }
});

test('AIPerception ingests global Wonder pings without leaking unscouted FoW buildings', () => {
  const fog = createFogStub((wx, wz) => wx < 80 && wz < 80); // enemy base at (220, 210) is completely unexplored
  const sim = makeBaseSim({
    time: 120,
    fog,
    buildings: [
      { id: 1, type: 'yard', team: 1, x: 40, z: 40, tx: 10, tz: 10, w: 3, h: 3, hp: 1500, maxHp: 1500 },
      {
        id: 99,
        type: 'wonder',
        team: 0,
        x: 220,
        z: 210,
        tx: 55,
        tz: 52,
        w: 4,
        h: 4,
        hp: 3000,
        maxHp: 3000,
        wonderStage: 3,
      },
    ],
    strategy: {
      wonderStages: { 99: 3 },
      wonderVictory: { active: true, team: 0, buildingId: 99, timeLeft: 150, duration: 240 },
    },
    alertPings: [],
  });

  const perception = new AIPerception(sim, 1);

  // Without a ping, unscouted Wonder must NOT appear in knownEnemyBuildings or wonderPingTarget
  const snapBefore = perception.perceive(true)!;
  assert.equal(snapBefore.knownEnemyBuildings.has(99), false);
  assert.equal(snapBefore.wonderPingTarget, null);

  // Emit global wonder_ascendance ping (matching strategySystem.ts:2533)
  sim.alertPings = [
    { id: 10, kind: 'wonder', x: 220, z: 210, label: 'STAGE-3 WONDER ASCENDANCE', cue: 'wonder_ascendance', time: 120 },
  ];
  const snapAfter = perception.perceive(true)!;
  assert.equal(snapAfter.knownEnemyBuildings.has(99), false, 'Wonder building itself must remain unseen in FoW');
  assert.deepEqual(snapAfter.wonderPingTarget, { x: 220, z: 210, team: 0, time: 120 });

  // Ping persists even after short 5.5s HUD ping expires from alertPings
  sim.time = 135;
  sim.alertPings = [];
  const snapLater = perception.perceive(true)!;
  assert.deepEqual(snapLater.wonderPingTarget, { x: 220, z: 210, team: 0, time: 120 });

  // Crisis evaluation resolves targetPos from wonderPingTarget without leaking buildingId
  const crisis = evaluateCrisisState(sim, 1, snapLater, (t) => t === 0, 'hard');
  assert.equal(crisis.stage, 'mobilize');
  assert.equal(crisis.kind, 'wonder');
  assert.deepEqual(crisis.targetPos, { x: 220, z: 210 });
  assert.equal(crisis.targetBuildingId, null);

  // Once wonderVictory deactivates, wonderPingTarget clears cleanly
  sim.strategy!.wonderVictory!.active = false;
  sim.time = 140;
  const snapEnded = perception.perceive(true)!;
  assert.equal(snapEnded.wonderPingTarget, null);
});

test('AIPerception exposes ionStormActive, acidSurgeActive, GeoVent eruptionTimer (FoW-safe), and pre-240s visibleRelics', () => {
  let ventVisible = true;
  const fog = createFogStub(
    (wx, wz) => (wx < 100 && wz < 100) || (ventVisible && Math.hypot(wx - 150, wz - 150) < 12),
    (wx, wz) => (wx < 100 && wz < 100) || Math.hypot(wx - 150, wz - 150) < 12
  );
  const sim = makeBaseSim({
    time: 50,
    fog,
    disasters: {
      ionStormActive: true,
      acidSurgeActive: false,
      activeDisaster: { type: 'ion_storm', phase: 'active', x: 100, z: 100, wx: 100, wz: 100, radius: 50 },
    },
    hazards: {
      geoVents: [
        { id: 'gv1', x: 150, z: 150, radius: 5, suppressed: false, tappedByTeam: -1, eruptionTimer: 12 },
        { id: 'gv2', x: 240, z: 240, radius: 5, suppressed: false, tappedByTeam: -1, eruptionTimer: 2 },
      ],
    },
    relics: {
      relics: [
        // Pre-240s unexposed relic inside live FoW
        { id: 101, x: 60, z: 60, exposed: false, carrierId: null, socketBuildingId: null },
        // Pre-240s unexposed relic in unexplored fog (must NOT leak)
        { id: 102, x: 230, z: 230, exposed: false, carrierId: null, socketBuildingId: null },
      ],
    },
  });

  const perception = new AIPerception(sim, 1);
  const s1 = perception.perceive(true)!;

  assert.equal(s1.ionStormActive, true);
  assert.equal(s1.acidSurgeActive, false);

  // Pre-240s visible relic exposed in visibleRelics & knownRelics, NOT exposedRelics; hidden relic excluded
  assert.deepEqual(
    s1.visibleRelics.map((r) => r.id),
    [101]
  );
  assert.deepEqual(
    s1.exposedRelics.map((r) => r.id),
    []
  );
  assert.deepEqual(
    s1.knownRelics.map((r) => r.id),
    [101]
  );

  // GeoVent gv1 visible -> live eruptionTimer=12; gv2 unexplored -> excluded
  assert.equal(s1.knownGeoVents.length, 1);
  assert.equal(s1.knownGeoVents[0].id, 'gv1');
  assert.equal(s1.knownGeoVents[0].eruptionTimer, 12);

  // Drop live vision on gv1, advance 5s, mutate live sim timer to 44 -> perception must decay 12-5=7, NOT leak 44!
  ventVisible = false;
  sim.time = 55;
  sim.hazards!.geoVents![0].eruptionTimer = 44;
  sim.disasters!.ionStormActive = false;
  sim.disasters!.acidSurgeActive = true;
  sim.disasters!.activeDisaster = { type: 'acid_surge', phase: 'active', x: 100, z: 100, wx: 100, wz: 100, radius: 50 };

  const s2 = perception.perceive(true)!;
  assert.equal(s2.ionStormActive, false);
  assert.equal(s2.acidSurgeActive, true);
  assert.equal(
    s2.knownGeoVents[0].eruptionTimer,
    7,
    'Explored-only GeoVent must decay estimated timer without FoW leak'
  );
});

test('AIPerception tracks nomadic stagnantCampSec, waveSurvivalIntel, and gauntletIntel', () => {
  // 1. Nomadic stagnantCampSec
  const nomadicSim = makeBaseSim({
    time: 10,
    gameMode: 'nomadic_mcv',
    nomadic: { active: true },
  });
  const nomPerc = new AIPerception(nomadicSim, 1);
  const n1 = nomPerc.perceive(true)!;
  assert.equal(n1.nomadicIntel?.stagnantCampSec, 0);

  nomadicSim.time = 85;
  const n2 = nomPerc.perceive(true)!;
  assert.equal(n2.nomadicIntel?.stagnantCampSec, 75);

  // Relocating yard > 16u resets stagnantCampSec
  nomadicSim.buildings![0].x = 110;
  nomadicSim.buildings![0].z = 110;
  nomadicSim.time = 90;
  const n3 = nomPerc.perceive(true)!;
  assert.equal(n3.nomadicIntel?.stagnantCampSec, 0);

  // 2. Siege Protocol waveSurvivalIntel
  const siegeSim = makeBaseSim({
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15' },
    waveSurvival: {
      active: true,
      getSnapshot: () => ({
        wave: 4,
        targetWaves: 15,
        phase: 'telegraph',
        threatClass: 'air_emp',
        isBossWave: false,
        activePortals: [{ id: 'p1', name: 'North Breach', tx: 30, tz: 4, x: 122, z: 18 }],
        compositionPreview: [{ unitType: 'gunship', count: 6 }],
        timeToNextWave: 14.5,
        remainingHostiles: 0,
        activeEvent: null,
      }),
    },
  });
  const wsSnap = new AIPerception(siegeSim, 1).perceive(true)!;
  assert.ok(wsSnap.waveSurvivalIntel);
  assert.equal(wsSnap.waveSurvivalIntel.active, true);
  assert.equal(wsSnap.waveSurvivalIntel.wave, 4);
  assert.equal(wsSnap.waveSurvivalIntel.phase, 'telegraph');
  assert.equal(wsSnap.waveSurvivalIntel.variant, 'holdout_15');
  assert.equal(wsSnap.waveSurvivalIntel.nextWaveSec, 14.5);
  assert.equal(wsSnap.waveSurvivalIntel.activePortals.length, 1);
  assert.equal(wsSnap.waveSurvivalIntel.compositionPreview?.[0].unitType, 'gunship');

  // 3. Tactical Gauntlet gauntletIntel
  const gauntletSim = makeBaseSim({
    gameMode: 'tactical_gauntlet',
    tacticalGauntlet: {
      active: true,
      getSnapshot: () => ({
        active: true,
        objectives: [
          { id: 'obj1', label: 'Destroy Relay', priority: 'primary', kind: 'destroy', completed: false, x: 140, z: 90 },
        ],
        checkpoints: [{ id: 'cp1', label: 'Med Bay', x: 80, z: 70, radius: 8, reached: false, grantNanoKit: true }],
        pendingSkydrops: [{ id: 1, team: 1, x: 82, z: 72, remainingSec: 4.5, squad: ['droid', 'rocket'] }],
        outcome: 'ongoing',
      }),
    },
  });
  const tgSnap = new AIPerception(gauntletSim, 1).perceive(true)!;
  assert.ok(tgSnap.gauntletIntel);
  assert.equal(tgSnap.gauntletIntel.active, true);
  assert.equal(tgSnap.gauntletIntel.objectives.length, 1);
  assert.equal(tgSnap.gauntletIntel.objectives[0].kind, 'destroy');
  assert.equal(tgSnap.gauntletIntel.checkpoints[0].grantNanoKit, true);
  assert.equal(tgSnap.gauntletIntel.pendingSkydrops.length, 1);
});

test('findCoreHeistTarget detects socketed Singularity Cores on both yard and tech buildings', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;
  const knownEnemyBuildings = new Map([
    [
      50,
      {
        id: 50,
        type: 'yard',
        team: 0,
        x: 200,
        z: 200,
        tx: 50,
        tz: 50,
        w: 3,
        h: 3,
        lastSeen: 100,
        isDefense: false,
        isProduction: false,
        isYard: true,
        hpEst: 1500,
        maxHp: 1500,
      },
    ],
    [
      51,
      {
        id: 51,
        type: 'tech',
        team: 0,
        x: 212,
        z: 196,
        tx: 53,
        tz: 49,
        w: 3,
        h: 3,
        lastSeen: 100,
        isDefense: false,
        isProduction: false,
        isYard: false,
        hpEst: 900,
        maxHp: 900,
      },
    ],
  ]);

  // 2 cores in tech, 1 core in yard -> prefers tech (higher coreCount=2)
  const techHeavy = findCoreHeistTarget(
    makeBaseSnap({
      knownEnemyBuildings,
      knownRelics: [
        makeSocketedRelic(1, 50, 200, 200),
        makeSocketedRelic(2, 51, 212, 196),
        makeSocketedRelic(3, 51, 212, 196),
      ],
    }),
    isEnemy
  );
  assert.ok(techHeavy);
  assert.equal(techHeavy.buildingId, 51);
  assert.equal(techHeavy.buildingType, 'tech');
  assert.equal(techHeavy.coreCount, 2);
  assert.equal(techHeavy.x, 212);
  assert.equal(techHeavy.z, 196);

  // 2 cores in yard only -> picks yard
  const yardHeavy = findCoreHeistTarget(
    makeBaseSnap({
      knownEnemyBuildings,
      knownRelics: [makeSocketedRelic(1, 50, 200, 200), makeSocketedRelic(2, 50, 200, 200)],
    }),
    isEnemy
  );
  assert.ok(yardHeavy);
  assert.equal(yardHeavy.buildingId, 50);
  assert.equal(yardHeavy.buildingType, 'yard');
  assert.equal(yardHeavy.coreCount, 2);

  // Unscouted tech/yard holding exposed cores still returns heist target via exposed relic coords
  const unscoutedHeist = findCoreHeistTarget(
    makeBaseSnap({
      exposedRelics: [makeSocketedRelic(1, 70, 230, 225, false)],
    }),
    isEnemy
  );
  assert.ok(unscoutedHeist);
  assert.equal(unscoutedHeist.buildingId, 70);
  assert.equal(unscoutedHeist.coreCount, 1);
  assert.equal(unscoutedHeist.x, 230);
  assert.equal(unscoutedHeist.z, 225);
});

test('getCrisisTargetPriorityBonus awards +110 to core-holding yard/tech, Stage-3 wonder, and defenders near sacred spire', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;
  const relicSnap = makeBaseSnap({
    knownRelics: [
      {
        id: 1,
        x: 212,
        z: 196,
        carrierId: null,
        carrierTeam: -1,
        socketBuildingId: 51,
        socketTeam: 0,
        exposed: true,
        visible: true,
        cooldown: 0,
        lastSeen: 100,
      },
    ],
  });
  const relicCrisis = evaluateCrisisState(
    makeBaseSim({ relics: { ascendance: { active: true, team: 0, timeLeft: 100, duration: 300, totalCores: 3 } } }),
    1,
    relicSnap,
    isEnemy,
    'hard'
  );
  assert.equal(
    getCrisisTargetPriorityBonus({ id: 51, type: 'tech', team: 0, x: 212, z: 196 }, relicCrisis, relicSnap),
    110
  );
  assert.equal(
    getCrisisTargetPriorityBonus({ id: 52, type: 'silo', team: 0, x: 208, z: 196 }, relicCrisis, relicSnap),
    0
  );

  // Stage-3 Wonder bonus
  const wonderCrisis = evaluateCrisisState(
    makeBaseSim({
      strategy: { wonderVictory: { active: true, team: 0, buildingId: 88, timeLeft: 120, duration: 240 } },
    }),
    1,
    makeBaseSnap({ wonderPingTarget: { x: 200, z: 200, team: 0, time: 100 } }),
    isEnemy,
    'hard'
  );
  assert.equal(
    getCrisisTargetPriorityBonus({ id: 88, type: 'wonder', team: 0, x: 200, z: 200, wonderStage: 3 }, wonderCrisis),
    110
  );
  assert.equal(getCrisisTargetPriorityBonus({ id: 89, type: 'turret', team: 0, x: 200, z: 200 }, wonderCrisis), 0);

  // Sacred spire defender bonus (within 16u = +110, outside 16u = 0)
  const sacredSnap = makeBaseSnap({
    knownSacredSites: [
      { id: 's1', tx: 30, tz: 30, x: 120, z: 120, owner: 0, captureTeam: -1, captureProgress: 0, lastSeen: 100 },
    ],
  });
  const sacredCrisis = evaluateCrisisState(
    makeBaseSim({ worldMechanics: { sacredVictory: { active: true, team: 0, timeLeft: 90, duration: 240 } } }),
    1,
    sacredSnap,
    isEnemy,
    'hard'
  );
  assert.equal(
    getCrisisTargetPriorityBonus({ id: 301, type: 'tank', team: 0, x: 130, z: 120 }, sacredCrisis, sacredSnap),
    110
  );
  assert.equal(
    getCrisisTargetPriorityBonus({ id: 302, type: 'tank', team: 0, x: 160, z: 120 }, sacredCrisis, sacredSnap),
    0
  );
});

test('computeCrisisWavePolicy prevents 4-unit trickles at 240s/120s and commits all-in at 45s', () => {
  const isEnemy = (t: number | null | undefined) => t === 0;
  const snap = makeBaseSnap();
  const makeRelicCrisis = (timeLeft: number) =>
    evaluateCrisisState(
      makeBaseSim({ relics: { ascendance: { active: true, team: 0, timeLeft, duration: 300, totalCores: 3 } } }),
      1,
      snap,
      isEnemy,
      'hard'
    );

  // At 240s (alert): cohesive wave floors (>=10 Hard, >=12 Brutal, >=8 Normal), never 4-unit trickle
  const alertCrisis = makeRelicCrisis(240);
  const hardAlert = computeCrisisWavePolicy(alertCrisis, 10, 4, 'hard');
  assert.equal(hardAlert.stage, 'alert');
  assert.ok(hardAlert.minWaveSize >= 10, `Hard alert minWaveSize=${hardAlert.minWaveSize} must prevent 4-unit trickle`);
  assert.equal(hardAlert.preserveStaging, true);
  assert.equal(hardAlert.launchImmediately, false);
  assert.ok(hardAlert.waveCooldownSec >= 26);

  const brutalAlert = computeCrisisWavePolicy(alertCrisis, 10, 4, 'brutal');
  assert.ok(brutalAlert.minWaveSize >= 12);

  const normalAlert = computeCrisisWavePolicy(alertCrisis, 6, 4, 'normal');
  assert.ok(normalAlert.minWaveSize >= 8);

  // At 120s (mobilize): prevents 4-unit trickle, gathers cohesive force, launches sooner at >=12 ready
  const mobCrisis = makeRelicCrisis(120);
  const mob4 = computeCrisisWavePolicy(mobCrisis, 16, 4, 'hard');
  assert.equal(mob4.stage, 'mobilize');
  assert.equal(mob4.minWaveSize, 8);
  assert.equal(mob4.waveCooldownSec, 20);
  assert.equal(mob4.preserveStaging, true);
  assert.equal(mob4.launchImmediately, false);

  const mob14 = computeCrisisWavePolicy(mobCrisis, 16, 14, 'hard');
  assert.equal(mob14.minWaveSize, 11); // min(round(16*0.85)=14, floor(14*0.85)=11)
  assert.equal(mob14.launchImmediately, true);

  // At 45s (desperation): all-in immediate commitment
  const despCrisis = makeRelicCrisis(45);
  const desp = computeCrisisWavePolicy(despCrisis, 16, 4, 'hard');
  assert.equal(desp.stage, 'desperation');
  assert.equal(desp.minWaveSize, 3);
  assert.equal(desp.waveCooldownSec, 8);
  assert.equal(desp.garrisonReserve, 0);
  assert.equal(desp.commitFraction, 1.0);
  assert.equal(desp.preserveStaging, false);
  assert.equal(desp.launchImmediately, true);
});
