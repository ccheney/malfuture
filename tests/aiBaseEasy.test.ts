import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { resolveMapSeed } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';

// 51. Full AI RTS Behavior (Easy half): Base Expansion & Zero Trickle Attacks
// Runs on the played quadrant_megaplex map: no explicit seed, so resolveMapSeed gives the preset seed
// that players get. The seed used to be 741287, a map nobody plays, where the Brutal AI's research
// turned on small decoration changes far from its base. The Brutal and Easy halves of this test sit
// in aiBaseBrutal.test.js and aiBaseEasy.test.js so each file finishes in under 60 s when run alone.
test('Easy AI builds out its base and avoids tiny trickle waves', () => {
  // Check Easy AI over 8 minutes (9,600 ticks) on quadrant_megaplex
  const simEasy = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'easy',
    enableAI: true,
  });
  assert.equal(simEasy.seed, resolveMapSeed('quadrant_megaplex'), 'test must run on the played map seed');
  const sp0E = simEasy.map.tileToWorld(simEasy.map.spawns[0].tx, simEasy.map.spawns[0].tz);
  const tinyWavesEasy: Array<{ time: number; count: number }> = [];
  const origMoveE = simEasy.issueMove.bind(simEasy);
  simEasy.issueMove = (ids, x, z, opts) => {
    const idList = Array.isArray(ids) ? ids : [ids];
    if (opts?.attackMove && idList.length >= 1 && idList.length <= 3) {
      const first = simEasy.units.find((u) => u.id === idList[0]);
      if (first?.team === 1 && Math.hypot(x - sp0E.x, z - sp0E.z) < 28) {
        tinyWavesEasy.push({ time: simEasy.time, count: idList.length });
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
