import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT, AI_DIFFICULTIES } from '../src/game/config.js';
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
      const comb = sim.units.filter((u) => u.team === 1 && u.hp > 0 && u.type !== 'harvester').length;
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
