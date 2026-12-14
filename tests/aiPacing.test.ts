import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT, AI_DIFFICULTIES, UNITS } from '../src/game/config.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import type { AIUnitState, KnownCache } from '../src/game/ai/perception.js';
import { Simulation } from '../src/game/simulation.js';

test('AI difficulty pacing: Easy is forgiving with zero early rushes while Hard/Brutal scale fairly into War Foundry', () => {
  type FairDifficulty = 'easy' | 'normal' | 'hard' | 'brutal';
  type PacingResult = {
    wavesBefore180: number;
    maxCombatSeen: number;
    buildingsBuilt: number;
    unitsBuilt: number;
    hasFactory: boolean;
  };
  const results = {} as Record<FairDifficulty, PacingResult>;
  for (const diff of ['easy', 'normal', 'hard', 'brutal'] as const) {
    const cfg = AI_DIFFICULTIES[diff];
    assert.equal(cfg.incomeMult, 1.0, `${diff} must have 1.0x income`);
    assert.equal(cfg.buildRateMult, 1.0, `${diff} must have 1.0x build speed`);

    const sim = new Simulation({
      mapId: 'quadrant_megaplex',
      difficulty: diff,
      enableAI: true,
      seed: 741287,
    });
    let wavesBefore180 = 0;
    const origMove = sim.issueMove.bind(sim);
    const sp1 = sim.map.tileToWorld(sim.map.spawns[1].tx, sim.map.spawns[1].tz);
    sim.issueMove = (ids, x, z, opts) => {
      const idList = Array.isArray(ids) ? ids : [ids];
      if (idList.length >= 2 && sim.units.find((u) => u.id === idList[0])?.team === 1 && opts?.attackMove) {
        if (Math.hypot(x - sp1.x, z - sp1.z) > 35 && sim.time < 180) {
          wavesBefore180++;
        }
      }
      return origMove(ids, x, z, opts);
    };

    let maxCombatSeen = 0;
    for (let t = 0; t < 7200; t++) {
      sim.step(SIM_DT);
      // Both worker types are unarmed. An active salvage route shouldn't
      // make the same eight fighters count as a nine-unit rush.
      const comb = sim.units.filter((u) => u.team === 1 && u.hp > 0 && u.weapon).length;
      if (comb > maxCombatSeen) maxCombatSeen = comb;
    }

    const bTypes = new Set(sim.buildings.filter((b) => b.team === 1 && b.hp > 0).map((b) => b.type));
    results[diff] = {
      wavesBefore180,
      maxCombatSeen,
      buildingsBuilt: sim.stats[1].buildingsBuilt,
      unitsBuilt: sim.stats[1].unitsBuilt,
      hasFactory: bTypes.has('factory'),
    };
  }

  assert.equal(results.easy.wavesBefore180, 0, 'Easy AI must never send early attack waves before 3 minutes');
  assert.ok(
    results.easy.maxCombatSeen <= 8,
    `Easy AI combat count (${results.easy.maxCombatSeen}) must stay capped <= 8`
  );
  assert.equal(
    results.normal.hasFactory && results.brutal.hasFactory,
    true,
    'Normal & Brutal AI must both save into a War Foundry'
  );
  assert.ok(
    results.brutal.unitsBuilt > results.easy.unitsBuilt,
    `Brutal (${results.brutal.unitsBuilt}) must out-produce Easy (${results.easy.unitsBuilt}) fairly`
  );
});

test('Easy considers queued units and the largest possible cache squad during its opening', () => {
  const units: AIUnitState[] = [1, 2].map((id) => ({
    id,
    team: 1,
    type: 'droid',
    state: 'IDLE',
    hp: 100,
    maxHp: 100,
    x: 12,
    z: 12,
    weapon: UNITS.droid.weapon,
  }));
  const pod: KnownCache = {
    id: 9,
    kind: 'droid_squad',
    x: 23,
    z: 23,
    armed: false,
    collected: false,
    unlocked: true,
    isDropPod: false,
    lastSeen: 150,
  };
  const supplies = { ...pod, id: 10, kind: 'nano_kit', x: 31 };
  function target(difficulty: 'easy' | 'normal', time: number, queued: string) {
    const commander = new AISquadCommander({ time }, 1, AI_DIFFICULTIES[difficulty]);
    const queues = { droid: [], building: [], research: [], vehicle: [{ type: queued, progress: 0, buildTime: 2 }] };
    commander._handleCachesAndVaults({ queues }, units, null, { knownCaches: [pod, supplies] });
    return commander.vaultRaidAssignments.get(1)?.cacheId;
  }
  assert.equal(target('easy', 150, 'tank'), supplies.id);
  assert.equal(target('easy', 150, 'harvester'), pod.id);
  assert.equal(target('easy', 400, 'tank'), pod.id);
  assert.equal(target('normal', 150, 'tank'), pod.id);
});
