import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { createCampaignEventBus, isValidCampaignEventEnvelope } from '../src/game/campaign/events.js';
import { CAMPAIGN_SIM_DT } from '../src/game/campaign/runtime/types.js';
import type { CampaignDifficultyId } from '../src/game/campaign/types.js';
import {
  CampaignPatrolDirector,
  ENCOUNTER_ARCHETYPES,
  createGlassbone04EncounterScenario,
  createRustborn02EncounterScenario,
  validateEncounterScenario,
  type EncounterDirectorEventEnvelope,
  type EncounterDirectorEventKind,
  type EncounterPlayerUnit,
  type EncounterScenarioDef,
  type EncounterStepInput,
} from '../src/game/campaign/encounters/index.js';

function findEvent<K extends EncounterDirectorEventKind>(
  director: CampaignPatrolDirector,
  kind: K,
  predicate?: (event: EncounterDirectorEventEnvelope<K>) => boolean
): EncounterDirectorEventEnvelope<K> | undefined {
  for (const ev of director.getEvents()) {
    if (ev.kind === kind) {
      const typed = ev as EncounterDirectorEventEnvelope<K>;
      if (!predicate || predicate(typed)) return typed;
    }
  }
  return undefined;
}

function player(
  id: number,
  x: number,
  z: number,
  opts: Partial<Omit<EncounterPlayerUnit, 'id' | 'x' | 'z'>> = {}
): EncounterPlayerUnit {
  return {
    id,
    type: opts.type ?? 'scout',
    team: opts.team ?? 0,
    x,
    z,
    hp: opts.hp ?? 100,
    sightRange: opts.sightRange ?? 16,
    concealed: opts.concealed ?? false,
    occluded: opts.occluded ?? false,
    moving: opts.moving ?? false,
  };
}

function stepMs(director: CampaignPatrolDirector, durationMs: number, input: EncounterStepInput): void {
  const ticks = Math.max(1, Math.round(durationMs / 50));
  director.stepTicks(ticks, input, CAMPAIGN_SIM_DT);
}

test('fixtures validate cleanly, cover all 6 archetypes, and validator rejects invalid contracts', () => {
  for (const scenario of [createGlassbone04EncounterScenario(), createRustborn02EncounterScenario()]) {
    const res = validateEncounterScenario(scenario);
    assert.equal(res.valid, true, `Expected ${scenario.id} valid, got: ${JSON.stringify(res.issues)}`);
    const present = new Set(scenario.groups.map((g) => g.archetype));
    for (const arch of ENCOUNTER_ARCHETYPES) {
      assert.ok(present.has(arch), `${scenario.id} must cover archetype "${arch}"`);
    }
  }

  const base = createGlassbone04EncounterScenario();
  const badOrigin: EncounterScenarioDef = {
    ...base,
    groups: [{ ...base.groups[0], originEntranceId: 'ent_thin_air' }],
  };
  assert.ok(validateEncounterScenario(badOrigin).issues.some((i) => i.code === 'MISSING_ORIGIN_ENTRANCE'));

  const badPerception: EncounterScenarioDef = {
    ...base,
    groups: [{ ...base.groups[0], perception: undefined }],
  };
  assert.ok(validateEncounterScenario(badPerception).issues.some((i) => i.code === 'MISSING_FINITE_PERCEPTION'));

  const badSurprise: EncounterScenarioDef = {
    ...base,
    groups: [
      {
        ...base.groups[2],
        surpriseTrigger: undefined,
        telegraph: { ...base.groups[2].telegraph!, leadTimeMs: 0 },
        clearedEntranceBranch: undefined,
      },
    ],
  };
  const badSurpriseCodes = new Set(validateEncounterScenario(badSurprise).issues.map((i) => i.code));
  assert.ok(badSurpriseCodes.has('SURPRISE_MISSING_TRIGGER'));
  assert.ok(badSurpriseCodes.has('INVALID_TELEGRAPH_LEAD'));
  assert.ok(badSurpriseCodes.has('SURPRISE_MISSING_REVERSIBLE_BRANCH'));

  const badChoice: EncounterScenarioDef = {
    ...base,
    storyChoices: [{ id: 'broken', label: 'Broken', options: ['only_one', ''] }],
  };
  assert.ok(validateEncounterScenario(badChoice).issues.some((i) => i.code === 'MISSING_TESTIMONY_PARITY'));
});

test('zero omniscient pursuit: unseen player moves do not affect enemies, sight occluders block vision, and pursuit breaks off cleanly', () => {
  const scenario = createGlassbone04EncounterScenario();

  // 1. Fogged/concealed invariance: moving unseen/concealed units yields bit-identical enemy group states
  const runA = new CampaignPatrolDirector(scenario, { seed: 7701, difficulty: 'standard' });
  const runB = new CampaignPatrolDirector(scenario, { seed: 7701, difficulty: 'standard' });

  for (let i = 0; i < 60; i++) {
    runA.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 20, 20, { concealed: true, sightRange: 8 })] });
    runB.step(CAMPAIGN_SIM_DT, {
      playerUnits: [
        // Concealed right in front of C3 arcade sentry AND unconcealed far outside every enemy sight cone
        player(1, 92, 80, { concealed: true, sightRange: 4 }),
        player(2, 175, 138, { concealed: false, sightRange: 4 }),
      ],
    });
  }
  assert.deepEqual(
    runA.getStateSnapshot().groups,
    runB.getStateSnapshot().groups,
    'Unseen/concealed player movement must produce bit-identical enemy group positions, headings, and states'
  );
  assert.equal(
    runB.getEvents().filter((e) => e.kind === 'vision.target_spotted' || e.kind === 'pursuit.started').length,
    0,
    'Concealed or out-of-cone units must never be spotted'
  );

  // 2. Passing Maglev carriage physically occludes sight cone between collectors and player
  const occScenario: EncounterScenarioDef = {
    ...scenario,
    staticSightBlockers: [{ id: 'maglev_carriage_b4', x: 67, z: 110, radius: 3.5 }],
  };
  const occDir = new CampaignPatrolDirector(occScenario, { seed: 7702, difficulty: 'standard' });
  occDir.recordWitnessedEvidence('ev_fence_clamps_lifted', 'B4', 1);
  stepMs(occDir, 1300, { playerUnits: [] }); // collectors emerge at (60, 110) heading east toward C4 (100, 110)
  const collector = occDir.getGroupState('gb04_debt_collectors')!;
  assert.equal(collector.status, 'active');
  const targetAhead = { x: collector.x + 12, z: collector.z };
  // Without blocker (using base scenario), collector sees target straight ahead in cone
  const clearDir = new CampaignPatrolDirector(scenario, { seed: 7702, difficulty: 'standard' });
  clearDir.recordWitnessedEvidence('ev_fence_clamps_lifted', 'B4', 1);
  stepMs(clearDir, 1300, { playerUnits: [] });
  assert.equal(
    clearDir.canGroupSeePoint('gb04_debt_collectors', targetAhead, []),
    true,
    'Collector should see unobstructed target ahead in cone'
  );
  assert.equal(
    clearDir.canGroupSeePoint('gb04_debt_collectors', targetAhead, [
      { id: 'maglev', x: collector.x + 6, z: collector.z, radius: 4 },
    ]),
    false,
    'Maglev carriage between collector and player must occlude sight cone'
  );
  // Stepping with the occluding carriage between collector and player emits vision.sight_occluded with zero pursuit
  occDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(7, targetAhead.x, targetAhead.z, { sightRange: 8 })] });
  assert.ok(
    occDir.getEvents().some((e) => e.kind === 'vision.sight_occluded' && e.payload.occluderId === 'maglev_carriage_b4'),
    'Expected vision.sight_occluded event when carriage blocks sightline'
  );
  assert.equal(occDir.getGroupState('gb04_debt_collectors')?.hasDirectSight, false);

  // 3. Frozen lastSeenPos + searchTimeoutMs breakoff (no omniscient tracking after breaking sight)
  const searchDir = new CampaignPatrolDirector(scenario, { seed: 7703, difficulty: 'standard' });
  // gb04_arcade_sentry is stationed at (100, 80) facing west (PI), visionRange 14, searchTimeoutMs 2500
  searchDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(10, 90, 80, { sightRange: 8 })] });
  const spotted = searchDir.getGroupState('gb04_arcade_sentry')!;
  assert.equal(spotted.behavior, 'pursuing');
  assert.deepEqual(spotted.lastSeenPos, { x: 90, z: 80 });

  // Player immediately conceals and moves far east behind the sentry — sentry must NEVER turn toward (130, 80)
  stepMs(searchDir, 500, { playerUnits: [player(10, 130, 80, { concealed: true, sightRange: 8 })] });
  const searching = searchDir.getGroupState('gb04_arcade_sentry')!;
  assert.equal(searching.behavior, 'searching_last_seen');
  assert.deepEqual(searching.lastSeenPos, { x: 90, z: 80 }, 'lastSeenPos must stay frozen after sight breaks');
  assert.ok(searching.x < 100, 'Sentry must walk toward frozen western lastSeenPos, never hidden eastern position');

  // After searchTimeoutMs elapses, sentry breaks off cleanly and returns to C3 (100, 80)
  stepMs(searchDir, 2300, { playerUnits: [player(10, 130, 80, { concealed: true, sightRange: 8 })] });
  assert.ok(
    searchDir.getEvents().some((e) => e.kind === 'pursuit.broken_off' && e.payload.reason === 'search_timeout'),
    'Expected clean pursuit.broken_off on search_timeout'
  );
  stepMs(searchDir, 2500, { playerUnits: [] });
  const returned = searchDir.getGroupState('gb04_arcade_sentry')!;
  assert.equal(returned.behavior, 'stationed');
  assert.equal(returned.currentCoord, 'C3');
  assert.ok(searchDir.getEvents().some((e) => e.kind === 'pursuit.returned_to_goal'));

  // 4. Breakoff via maxPursuitDistance even if player kites continuously in plain sight
  const kiteDir = new CampaignPatrolDirector(scenario, { seed: 7704, difficulty: 'standard' });
  for (let step = 0; step < 80; step++) {
    const sentry = kiteDir.getGroupState('gb04_arcade_sentry')!;
    const kiteX = Math.max(20, sentry.x - 9);
    kiteDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(11, kiteX, 80, { sightRange: 6 })] });
  }
  const kiteBreak = findEvent(kiteDir, 'pursuit.broken_off', (e) => e.payload.groupId === 'gb04_arcade_sentry');
  assert.ok(kiteBreak, 'Kited sentry must break off pursuit at maxPursuitDistance or leashRadius');
  assert.ok(
    kiteBreak.payload.reason === 'max_pursuit_distance' || kiteBreak.payload.reason === 'leash_radius',
    `Expected distance breakoff, got ${kiteBreak.payload.reason}`
  );
});

test('waiting through a patrol: player stays outside sight cone while brewery guards pass B3, then crosses safely', () => {
  const dir = new CampaignPatrolDirector(createGlassbone04EncounterScenario(), { seed: 34010, difficulty: 'standard' });

  // Player waits tucked south of B3 at (60, 96) — distance 16 > patrol visionRange 14
  let waitTicks = 0;
  while (waitTicks < 240) {
    dir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 60, 96, { sightRange: 10 })] });
    waitTicks += 1;
    const guards = dir.getGroupState('gb04_brewery_guards')!;
    if (guards.currentCoord === 'C3' && guards.behavior === 'dwelling') break;
  }

  const atC3 = dir.getGroupState('gb04_brewery_guards')!;
  assert.equal(atC3.currentCoord, 'C3', 'Brewery patrol should have passed B3 and reached C3 dwell');
  assert.equal(atC3.behavior, 'dwelling');

  // Now player walks northbound across B3 (60, 96 -> 60, 62) while guards dwell at C3
  for (let step = 0; step <= 17; step++) {
    const pz = 96 - step * 2;
    dir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 60, pz, { sightRange: 10, moving: true })] });
  }

  const guardSpots = dir
    .getEvents()
    .filter((e) => e.kind === 'vision.target_spotted' && e.payload.groupId === 'gb04_brewery_guards');
  assert.equal(guardSpots.length, 0, 'Waiting through patrol and crossing behind it must trigger zero detections');
  assert.equal(dir.getEntranceState('ent_broken_gate')?.clearedByPlayer, true, 'Crossing B3 clears Broken gate');
});

test('surprise triggers emit advance shutter/sign telegraphs and reverse deterministically when crossing in reverse', () => {
  const gbScenario = createGlassbone04EncounterScenario();

  // 1. Forward unscouted approach -> witnessed_evidence triggers shutter_latch_moving telegraph BEFORE emergence
  const forwardDir = new CampaignPatrolDirector(gbScenario, { seed: 34020, difficulty: 'standard' });
  forwardDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 44, 110, { sightRange: 14 })] });
  assert.equal(forwardDir.getGroupState('gb04_debt_collectors')?.status, 'telegraphing');
  assert.equal(forwardDir.getEntranceState('ent_west_gap_fence')?.state, 'shutter_latch_moving');
  const latchEvent = findEvent(
    forwardDir,
    'encounter.telegraph_shown',
    (e) => e.payload.groupId === 'gb04_debt_collectors'
  );
  assert.ok(latchEvent && latchEvent.payload.telegraphKind === 'shutter_latch_moving');
  assert.ok(latchEvent.payload.leadTimeMs > 0);

  // Still not emerged halfway through telegraph lead window
  stepMs(forwardDir, 600, { playerUnits: [player(1, 40, 110, { sightRange: 14 })] });
  assert.equal(forwardDir.getGroupState('gb04_debt_collectors')?.status, 'telegraphing');

  // Emerges at authored entrance (60, 110) once leadTimeMs elapses
  stepMs(forwardDir, 700, { playerUnits: [player(1, 40, 110, { sightRange: 14 })] });
  const emerged = forwardDir.getGroupState('gb04_debt_collectors')!;
  assert.equal(emerged.status, 'active');
  assert.equal(forwardDir.getEntranceState('ent_west_gap_fence')?.state, 'shutter_open');
  const emergedEv = findEvent(forwardDir, 'encounter.emerged', (e) => e.payload.groupId === 'gb04_debt_collectors');
  assert.ok(emergedEv && emergedEv.payload.entranceId === 'ent_west_gap_fence');
  assert.equal(emergedEv.payload.x, 60);
  assert.equal(emergedEv.payload.z, 110);

  // 2. Public event triggers shop_sign_flip telegraph on Night bank before armored car emerges
  forwardDir.emitPublicEvent('public:gb04_confirming_circuit_horn', 'Maglev confirming horn', 'Vibrating metal horn');
  forwardDir.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  assert.equal(forwardDir.getGroupState('gb04_night_bank_armored')?.status, 'telegraphing');
  assert.equal(forwardDir.getEntranceState('ent_night_bank_shutter')?.state, 'shop_sign_flipped');
  assert.equal(forwardDir.getEntranceState('ent_night_bank_shutter')?.signText, 'DISPATCH ACTIVE');

  // 3. Crossing in reverse on Glassbone 04: player enters from B3 Broken gate FIRST, then approaches B4
  const reverseDir = new CampaignPatrolDirector(gbScenario, { seed: 34020, difficulty: 'standard' });
  // Walk to B3 Broken gate (60, 80) first (away from brewery patrol which starts at A3 (20, 80))
  reverseDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 60, 80, { sightRange: 10 })] });
  assert.equal(reverseDir.getEntranceState('ent_broken_gate')?.clearedByPlayer, true);

  // Now move down to witness B4 West gap evidence
  reverseDir.step(CAMPAIGN_SIM_DT, { playerUnits: [player(1, 46, 110, { sightRange: 14 })] });
  const collectorsReversed = reverseDir.getGroupState('gb04_debt_collectors')!;
  assert.equal(collectorsReversed.status, 'surrendered', 'Cleared rear entrance must turn ambush into surrender');
  assert.equal(collectorsReversed.reversedOutcome, 'surrender');
  assert.ok(
    reverseDir
      .getEvents()
      .some(
        (e) =>
          e.kind === 'encounter.reversed' &&
          e.payload.groupId === 'gb04_debt_collectors' &&
          e.payload.outcome === 'surrender'
      )
  );

  // 4. Cleared Night bank reverses armored car to reroute_alternate_road; clearing both downgrades to quiet_stretch
  reverseDir.clearEntrance('ent_night_bank_shutter', 1);
  reverseDir.emitPublicEvent('public:gb04_confirming_circuit_horn');
  reverseDir.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  const reroutedArmored = reverseDir.getGroupState('gb04_night_bank_armored')!;
  assert.equal(reroutedArmored.reversedOutcome, 'reroute_alternate_road');
  assert.equal(reroutedArmored.activeStreetId, 'st_fountain_back_alley');
  assert.equal(reroutedArmored.originEntranceId, 'ent_fountain_arch');

  const bothClearedDir = new CampaignPatrolDirector(gbScenario, { seed: 34020, difficulty: 'standard' });
  bothClearedDir.clearEntrance('ent_night_bank_shutter', 1);
  bothClearedDir.clearEntrance('ent_fountain_arch', 1);
  bothClearedDir.emitPublicEvent('public:gb04_confirming_circuit_horn');
  bothClearedDir.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  assert.equal(bothClearedDir.getGroupState('gb04_night_bank_armored')?.status, 'quiet_stretch');
  assert.equal(bothClearedDir.getGroupState('gb04_night_bank_armored')?.reversedOutcome, 'quiet_stretch');

  // 5. Rustborn 02 reverse crossing + mid-telegraph clearing produces quiet_stretch & surrender
  const rbReverse = new CampaignPatrolDirector(createRustborn02EncounterScenario(), {
    seed: 34021,
    difficulty: 'standard',
  });
  rbReverse.emitPublicEvent('public:rb02_repo_whistle_2');
  rbReverse.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  assert.equal(rbReverse.getGroupState('rb02_tow_office_crane')?.status, 'telegraphing');
  assert.equal(rbReverse.getEntranceState('ent_tow_office')?.signText, 'REPO ACTIVE');
  // Player clears Tow office BEFORE shutter opens -> cancels emergence cleanly to quiet_stretch
  rbReverse.step(CAMPAIGN_SIM_DT, { playerUnits: [player(2, 140, 140, { sightRange: 10 })] });
  assert.equal(rbReverse.getGroupState('rb02_tow_office_crane')?.status, 'quiet_stretch');
  assert.equal(rbReverse.getGroupState('rb02_tow_office_crane')?.reversedOutcome, 'quiet_stretch');
  // And witnessing two-truck queue at A3 reverses recovery car to surrender because Tow office was cleared
  rbReverse.step(CAMPAIGN_SIM_DT, { playerUnits: [player(3, 20, 80, { sightRange: 12 })] });
  assert.equal(rbReverse.getGroupState('rb02_recovery_car')?.status, 'surrendered');
  assert.equal(rbReverse.getGroupState('rb02_recovery_car')?.reversedOutcome, 'surrender');
});

test('bounded retreat and neutral traffic combat avoidance operate without joining combat', () => {
  // 1. Retreat on strength drop (Glassbone 04) and morale drop (Rustborn 02)
  const gbDir = new CampaignPatrolDirector(createGlassbone04EncounterScenario(), {
    seed: 34030,
    difficulty: 'standard',
  });
  gbDir.applyGroupDamage('gb04_records_clerk_escort', 1, -20); // 1/2 = 0.5 -> triggers retreatPlan
  stepMs(gbDir, 9000, { playerUnits: [] });
  assert.ok(
    gbDir.getEvents().some((e) => e.kind === 'encounter.retreat_started' && e.payload.reason === 'low_strength')
  );
  assert.equal(gbDir.getGroupState('gb04_records_clerk_escort')?.status, 'withdrawn');
  assert.equal(gbDir.getGroupState('gb04_records_clerk_escort')?.currentCoord, 'E1');

  const rbRetreat = new CampaignPatrolDirector(createRustborn02EncounterScenario(), {
    seed: 34031,
    difficulty: 'standard',
  });
  rbRetreat.applyGroupDamage('rb02_sign_snatcher', 0, -65); // morale 35 <= 40 -> retreats to E2 Old exit
  stepMs(rbRetreat, 14000, { playerUnits: [] });
  assert.ok(
    rbRetreat.getEvents().some((e) => e.kind === 'encounter.retreat_started' && e.payload.reason === 'low_morale')
  );
  assert.equal(rbRetreat.getGroupState('rb02_sign_snatcher')?.status, 'withdrawn');
  assert.equal(rbRetreat.getGroupState('rb02_sign_snatcher')?.currentCoord, 'E2');

  // Retreat also triggers cleanly when the group's home entrance is cut off by the player
  const cutOffDir = new CampaignPatrolDirector(createGlassbone04EncounterScenario(), {
    seed: 34034,
    difficulty: 'standard',
  });
  cutOffDir.clearEntrance('ent_night_bank_shutter', 1);
  stepMs(cutOffDir, 9000, { playerUnits: [] });
  assert.ok(
    cutOffDir.getEvents().some((e) => e.kind === 'encounter.retreat_started' && e.payload.reason === 'entrance_cut_off')
  );
  assert.equal(cutOffDir.getGroupState('gb04_records_clerk_escort')?.status, 'withdrawn');

  // 2. Neutral traffic reroutes around fighting on primary street and pauses if detour is also contested
  const trafficDir = new CampaignPatrolDirector(createRustborn02EncounterScenario(), {
    seed: 34032,
    difficulty: 'standard',
  });
  trafficDir.step(CAMPAIGN_SIM_DT, {
    playerUnits: [],
    combatZones: [{ id: 'fight_upper', streetId: 'st_upper_bend', x: 100, z: 50, radius: 18 }],
  });
  const truckRerouted = trafficDir.getGroupState('rb02_paying_trucks')!;
  assert.equal(truckRerouted.behavior, 'traffic_rerouting');
  assert.equal(truckRerouted.hasDirectSight, false, 'Neutral traffic must never acquire combat targets');
  assert.ok(trafficDir.getEvents().some((e) => e.kind === 'traffic.rerouted'));

  // Fresh run where both lanes have active combat -> truck pauses cleanly and resumes once clear
  const pauseDir = new CampaignPatrolDirector(createRustborn02EncounterScenario(), {
    seed: 34033,
    difficulty: 'standard',
  });
  const bothLanesFighting = [
    { id: 'f1', streetId: 'st_upper_bend', x: 100, z: 50, radius: 22 },
    { id: 'f2', streetId: 'st_cold_bypass', x: 20, z: 110, radius: 22 },
  ];
  pauseDir.step(CAMPAIGN_SIM_DT, { playerUnits: [], combatZones: bothLanesFighting });
  assert.equal(pauseDir.getGroupState('rb02_paying_trucks')?.behavior, 'traffic_paused_for_combat');
  assert.equal(pauseDir.getGroupState('rb02_paying_trucks')?.waitingInQueue, true);

  pauseDir.step(CAMPAIGN_SIM_DT, { playerUnits: [], combatZones: [] });
  assert.equal(pauseDir.getGroupState('rb02_paying_trucks')?.behavior, 'traffic_moving');
  assert.ok(pauseDir.getEvents().some((e) => e.kind === 'traffic.resumed'));

  // Let all 3 scheduled trucks complete their trips
  stepMs(pauseDir, 60000, { playerUnits: [] });
  assert.equal(pauseDir.getGroupState('rb02_paying_trucks')?.departuresCompleted, 3);
  assert.equal(pauseDir.getGroupState('rb02_paying_trucks')?.behavior, 'traffic_completed');
});

test('same seed reproduces distinct gentle, standard, and hard branches while retaining all testimony and story choices', () => {
  const SHARED_SEED = 34099;
  const gbScenario = createGlassbone04EncounterScenario();
  const rbScenario = createRustborn02EncounterScenario();
  const diffs: readonly CampaignDifficultyId[] = ['gentle', 'standard', 'hard'];

  // 1. Testimony & both sides of every story choice stay 100% identical across all 3 difficulties
  for (const scenario of [gbScenario, rbScenario]) {
    const baseline = new CampaignPatrolDirector(scenario, {
      seed: SHARED_SEED,
      difficulty: 'standard',
    }).getAccessibleTestimonyAndChoices();
    for (const d of diffs) {
      const accessible = new CampaignPatrolDirector(scenario, {
        seed: SHARED_SEED,
        difficulty: d,
      }).getAccessibleTestimonyAndChoices();
      assert.deepEqual(accessible, baseline, `${scenario.id} (${d}) must retain all testimony and both choice sides`);
    }
  }

  // 2. Glassbone 04 same-seed comparison across gentle / standard / hard
  const gbGentle = new CampaignPatrolDirector(gbScenario, { seed: SHARED_SEED, difficulty: 'gentle' });
  const gbStandard = new CampaignPatrolDirector(gbScenario, { seed: SHARED_SEED, difficulty: 'standard' });
  const gbHard = new CampaignPatrolDirector(gbScenario, { seed: SHARED_SEED, difficulty: 'hard' });

  // Gentle holds first competing force at home until trial completes
  assert.equal(gbGentle.getGroupState('gb04_debt_collectors')?.status, 'holding_at_home');
  assert.equal(gbStandard.getGroupState('gb04_debt_collectors')?.status, 'dormant');
  assert.equal(gbHard.getGroupState('gb04_debt_collectors')?.status, 'dormant');

  // Even when evidence is witnessed, gentle keeps collectors home until trial completes!
  for (const dir of [gbGentle, gbStandard, gbHard]) {
    dir.recordWitnessedEvidence('ev_fence_clamps_lifted', 'B4', 1);
    dir.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  }
  assert.equal(gbGentle.getGroupState('gb04_debt_collectors')?.status, 'holding_at_home');
  assert.equal(gbStandard.getGroupState('gb04_debt_collectors')?.status, 'telegraphing');
  assert.equal(gbHard.getGroupState('gb04_debt_collectors')?.status, 'telegraphing');

  // Hard telegraph is tighter than standard, but still strictly positive
  const stdLead = gbStandard.getGroupState('gb04_debt_collectors')!.telegraphRemainingMs;
  const hardLead = gbHard.getGroupState('gb04_debt_collectors')!.telegraphRemainingMs;
  assert.ok(hardLead > 0 && hardLead < stdLead, `Expected 0 < hardLead (${hardLead}) < stdLead (${stdLead})`);

  // Completing the trial on gentle releases collectors so they begin telegraphing with softer cadence
  gbGentle.completeTrial('trial:gb04_first_rehearsal_scan');
  stepMs(gbGentle, 100, { playerUnits: [] });
  assert.ok(gbGentle.getEvents().some((e) => e.kind === 'encounter.released_after_trial'));
  assert.equal(gbGentle.getGroupState('gb04_debt_collectors')?.status, 'telegraphing');
  const gentleLead = gbGentle.getGroupState('gb04_debt_collectors')!.telegraphRemainingMs;
  assert.ok(gentleLead > stdLead, `Expected gentle telegraph lead (${gentleLead}) > standard (${stdLead})`);

  // Hard bounded alternate route is DEFERRED until player has had the chance to survey st_fountain_back_alley
  assert.equal(gbHard.getGroupState('gb04_roving_eye_flanker')?.status, 'dormant');
  assert.ok(gbHard.getEvents().some((e) => e.kind === 'encounter.alternate_route_deferred_unsurveyed'));

  // Player scouts E4 Fountain -> surveys st_fountain_back_alley -> hard flanker activates (while gentle & standard stay dormant!)
  const surveyScout = [player(5, 168, 110, { sightRange: 16 })];
  for (const dir of [gbGentle, gbStandard, gbHard]) {
    dir.step(CAMPAIGN_SIM_DT, { playerUnits: surveyScout });
  }
  assert.equal(gbGentle.getGroupState('gb04_roving_eye_flanker')?.status, 'dormant');
  assert.equal(gbStandard.getGroupState('gb04_roving_eye_flanker')?.status, 'dormant');
  assert.equal(gbHard.getGroupState('gb04_roving_eye_flanker')?.status, 'active');
  assert.ok(
    gbHard
      .getEvents()
      .some((e) => e.kind === 'encounter.alternate_route_activated' && e.payload.triggerReason === 'hard_after_survey')
  );

  // Patrol gap scaling: advance all three and compare brewery guard arrival at B3/C3
  stepMs(gbGentle, 4500, { playerUnits: [] });
  stepMs(gbStandard, 4500, { playerUnits: [] });
  stepMs(gbHard, 4500, { playerUnits: [] });
  const xGentle = gbGentle.getGroupState('gb04_brewery_guards')!.x;
  const xStd = gbStandard.getGroupState('gb04_brewery_guards')!.x;
  const xHard = gbHard.getGroupState('gb04_brewery_guards')!.x;
  assert.ok(
    xGentle < xStd && xStd < xHard,
    `Expected patrol progress gentle(${xGentle}) < std(${xStd}) < hard(${xHard})`
  );

  // 3. Rustborn 02 gentle disables third repo engine & holds outrider patrol until opening trial
  const rbGentle = new CampaignPatrolDirector(rbScenario, { seed: SHARED_SEED, difficulty: 'gentle' });
  const rbHard = new CampaignPatrolDirector(rbScenario, { seed: SHARED_SEED, difficulty: 'hard' });
  assert.equal(rbGentle.getGroupState('rb02_toll_third_engine')?.status, 'disabled');
  assert.equal(rbGentle.getGroupState('rb02_outrider_patrol')?.status, 'holding_at_home');
  assert.equal(rbHard.getGroupState('rb02_toll_third_engine')?.status, 'dormant');
  assert.equal(rbHard.getGroupState('rb02_outrider_patrol')?.status, 'active');

  // Hard furniture trailer waits for survey opportunity window on st_high_back_road
  rbHard.openSurveyOpportunity('st_high_back_road');
  stepMs(rbHard, 2000, { playerUnits: [] });
  assert.equal(rbHard.getGroupState('rb02_hard_trailer_flank')?.status, 'dormant');
  stepMs(rbHard, 600, { playerUnits: [] });
  assert.equal(rbHard.getStreetState('st_high_back_road')?.playerHadSurveyChance, true);
  assert.equal(rbHard.getGroupState('rb02_hard_trailer_flank')?.status, 'active');

  // Bounded alternate route configured as primary_blocked_or_hard activates on standard when primary street is blocked
  const blockedPrimaryScenario: EncounterScenarioDef = {
    ...gbScenario,
    groups: gbScenario.groups.map((g) =>
      g.id === 'gb04_roving_eye_flanker' ? { ...g, alternateActivationMode: 'primary_blocked_or_hard' as const } : g
    ),
  };
  const blockedDir = new CampaignPatrolDirector(blockedPrimaryScenario, { seed: SHARED_SEED, difficulty: 'standard' });
  blockedDir.setStreetStatus('st_night_bank_strip', 'blocked');
  blockedDir.markStreetSurveyed('st_fountain_back_alley');
  blockedDir.step(CAMPAIGN_SIM_DT, { playerUnits: [] });
  assert.equal(blockedDir.getGroupState('gb04_roving_eye_flanker')?.status, 'active');
  assert.ok(
    blockedDir
      .getEvents()
      .some((e) => e.kind === 'encounter.alternate_route_activated' && e.payload.triggerReason === 'primary_blocked')
  );
});

test('deterministic repeatability, snapshot round-trip, and CampaignEventBus mirror', () => {
  const scenario = createGlassbone04EncounterScenario();

  const runTrace = (seed: number, difficulty: CampaignDifficultyId) => {
    const bus = createCampaignEventBus({ scenarioId: scenario.id, commandId: scenario.commandId });
    const dir = new CampaignPatrolDirector(scenario, { seed, difficulty, bus });
    stepMs(dir, 1500, { playerUnits: [player(1, 46, 110, { sightRange: 14 })] });
    dir.emitPublicEvent('public:gb04_confirming_circuit_horn');
    dir.setStreetStatus('st_night_bank_strip', 'blocked');
    stepMs(dir, 2500, { playerUnits: [player(1, 168, 110, { sightRange: 16 })] });
    return { dir, bus };
  };

  const a = runTrace(90210, 'hard');
  const b = runTrace(90210, 'hard');
  assert.equal(a.dir.computeStateHash(), b.dir.computeStateHash());
  assert.equal(a.dir.computeTraceDigest(), b.dir.computeTraceDigest());
  assert.deepEqual(a.dir.getEvents(), b.dir.getEvents());
  assert.ok(a.bus.getHistory().length >= 2, 'Expected mirrored events on CampaignEventBus');
  for (const ev of a.bus.getHistory()) {
    assert.equal(isValidCampaignEventEnvelope(ev), true);
  }

  // Snapshot mid-run, restore into a fresh director, continue stepping -> exact same final state hash
  const continuous = new CampaignPatrolDirector(scenario, { seed: 55123, difficulty: 'standard' });
  stepMs(continuous, 2000, { playerUnits: [player(1, 46, 110, { sightRange: 14 })] });
  const midSnap = continuous.getStateSnapshot();

  const restored = new CampaignPatrolDirector(scenario, { seed: 99999, difficulty: 'standard' });
  restored.restoreStateSnapshot(midSnap);

  stepMs(continuous, 3000, { playerUnits: [player(1, 90, 80, { sightRange: 12 })] });
  stepMs(restored, 3000, { playerUnits: [player(1, 90, 80, { sightRange: 12 })] });
  assert.equal(
    restored.computeStateHash(),
    continuous.computeStateHash(),
    'Restored director must match uninterrupted run'
  );
});
